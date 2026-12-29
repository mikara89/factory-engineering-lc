// Sessions in PostgreSQL. express-openid-connect has no lock for a token refresh, and it writes the complete session
// back after each request. So this store refreshes the tokens itself, and ignores what a request writes back.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { refreshTokenGrant, ResponseBodyError } from "openid-client";

// Several processes can start together. The lock ends with the transaction.
const TABLE = `SELECT pg_advisory_xact_lock(38); CREATE TABLE IF NOT EXISTS sessions (
  id_hash bytea PRIMARY KEY, content bytea NOT NULL, expires_at timestamptz NOT NULL)`;
/** Refresh a little before the end, so that Factory does not get an expired token. */
const EARLY_SECONDS = 2;

export class SessionStore {
  #pool;
  #provider;
  #key;
  #loaded = new WeakSet();

  constructor({ pool, provider, secret }) {
    this.#pool = pool;
    this.#provider = provider;
    this.#key = Buffer.from(hkdfSync("sha256", secret, "", "session-content", 32));
  }

  async setup() {
    await this.#pool.query(TABLE);
  }

  /** Fails when the session cannot be read or refreshed now. */
  async check(id) {
    await this.#load(id);
  }

  get(id, done) {
    this.#load(id).then((session) => done(null, session), done);
  }

  set(id, session, done) {
    // A session that was read before is already saved. Writing it again could restore old tokens or undo a logout.
    const saved = this.#loaded.has(session.data) ? Promise.resolve() : this.#insert(id, session);
    saved.then(() => done(null), done);
  }

  destroy(id, done) {
    this.#pool.query("DELETE FROM sessions WHERE id_hash = $1", [hashOf(id)]).then(() => done(null), done);
  }

  async #insert(id, session) {
    await this.#pool.query("DELETE FROM sessions WHERE expires_at < now()");
    await this.#pool.query("INSERT INTO sessions VALUES ($1, $2, to_timestamp($3))", [
      hashOf(id),
      this.#encrypt(session),
      session.header.exp,
    ]);
  }

  async #load(id) {
    const { rows } = await this.#pool.query(READ, [hashOf(id)]);
    let session = rows[0] && this.#decrypt(rows[0].content);
    if (session && isOld(session.data)) {
      session = await this.#refresh(id);
    }
    if (session) {
      this.#loaded.add(session.data);
    }
    return session;
  }

  /** The row lock lets one request refresh. The others wait and then read the new tokens. Works for several processes. */
  async #refresh(id) {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(`${READ} FOR UPDATE`, [hashOf(id)]);
      const session = rows[0] && this.#decrypt(rows[0].content);
      if (session && isOld(session.data)) {
        const tokens = await this.#newTokens(session.data);
        if (!tokens) {
          await client.query("DELETE FROM sessions WHERE id_hash = $1", [hashOf(id)]);
          await client.query("COMMIT");
          return undefined;
        }
        Object.assign(session.data, tokens);
        await client.query("UPDATE sessions SET content = $2 WHERE id_hash = $1", [hashOf(id), this.#encrypt(session)]);
      }
      await client.query("COMMIT");
      return session;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  /** Undefined when the provider ended the session. */
  async #newTokens(data) {
    try {
      const answer = await refreshTokenGrant(this.#provider, data.refresh_token);
      return {
        access_token: answer.access_token,
        refresh_token: answer.refresh_token ?? data.refresh_token,
        id_token: answer.id_token ?? data.id_token,
        expires_at: now() + answer.expires_in,
      };
    } catch (error) {
      if (error instanceof ResponseBodyError && error.error === "invalid_grant") {
        return undefined;
      }
      throw error;
    }
  }

  #encrypt(session) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key, iv);
    const text = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), text]);
  }

  #decrypt(content) {
    const decipher = createDecipheriv("aes-256-gcm", this.#key, content.subarray(0, 12));
    decipher.setAuthTag(content.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(content.subarray(28)), decipher.final()]));
  }
}

const READ = "SELECT content FROM sessions WHERE id_hash = $1 AND expires_at > now()";
/** The database does not contain the value of the cookie. */
const hashOf = (id) => createHash("sha256").update(id).digest();
const now = () => Math.floor(Date.now() / 1000);
const isOld = (data) => data.expires_at - EARLY_SECONDS <= now();
