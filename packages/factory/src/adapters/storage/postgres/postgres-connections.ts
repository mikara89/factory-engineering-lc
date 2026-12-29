import pg from "pg";

/** A request must fail in the end when the database does not answer. */
const TIMEOUTS = { connectionTimeoutMillis: 10_000, statement_timeout: 30_000, query_timeout: 35_000 };

const reportLoss = (error: Error): void => console.error("database connection lost:", error.message);

function openPool(url: string, max: number): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max, ...TIMEOUTS });
  pool.on("error", reportLoss);
  // The pool only watches unused connections. Without this, a loss during a query stops the process.
  pool.on("connect", (client) => client.on("error", reportLoss));
  return pool;
}

/** Connections of one process to the Factory database. */
export class PostgresConnections {
  readonly shared: pg.Pool;
  /** A transaction also reads through the shared pool. With one pool, transactions could wait for each other forever. */
  readonly #transactions: pg.Pool;

  constructor(url: string) {
    this.shared = openPool(url, 10);
    this.#transactions = openPool(url, 5);
  }

  async transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.#transactions.connect();
    let broken: Error | undefined;
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch((rollbackError: Error) => {
        broken = rollbackError;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async close(): Promise<void> {
    await Promise.all([this.shared.end(), this.#transactions.end()]);
  }
}
