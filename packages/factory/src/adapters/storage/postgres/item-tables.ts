import type pg from "pg";

/** Each statement runs on its own, so that none waits for a lock while it holds another. */
const STATEMENTS = [
  "CREATE SCHEMA IF NOT EXISTS factory",
  `CREATE TABLE IF NOT EXISTS factory.items (
    id uuid PRIMARY KEY,
    owner text NOT NULL,
    request text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    cancelled_at timestamptz,
    work text NOT NULL DEFAULT 'pending' CHECK (work IN ('pending', 'idle', 'failed')),
    problem text
  )`,
  "CREATE INDEX IF NOT EXISTS items_owner ON factory.items (owner, created_at DESC)",
  // The key allows one decision for each version.
  `CREATE TABLE IF NOT EXISTS factory.decisions (
    item uuid NOT NULL REFERENCES factory.items (id),
    version integer NOT NULL,
    action text NOT NULL,
    actor text NOT NULL,
    comment text NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (item, version)
  )`,
  // Empty for items from before the names were recorded.
  "ALTER TABLE factory.items ADD COLUMN IF NOT EXISTS owner_name text",
  "ALTER TABLE factory.decisions ADD COLUMN IF NOT EXISTS actor_name text",
];

/** Must be false when one of the statements above still has work to do. */
const IS_COMPLETE = `
SELECT to_regclass('factory.items_owner') IS NOT NULL AND (
  SELECT count(*) = 2 FROM information_schema.columns
  WHERE table_schema = 'factory'
    AND (table_name, column_name) IN (('items', 'owner_name'), ('decisions', 'actor_name'))
) AS complete`;

/**
 * Creates the Factory tables. pg-boss and LangGraph manage their own schemas.
 *
 * The statements lock the tables even when they change nothing. Then a new process would stop the work of the others,
 * so complete tables are left alone.
 */
export async function createItemTables(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ complete: boolean }>(IS_COMPLETE);
  if (rows[0]?.complete) {
    return;
  }
  for (const statement of STATEMENTS) {
    await pool.query(statement);
  }
}
