import type pg from "pg";

const TABLES = `
CREATE SCHEMA IF NOT EXISTS factory;
CREATE TABLE IF NOT EXISTS factory.items (
  id uuid PRIMARY KEY,
  owner text NOT NULL,
  request text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  work text NOT NULL DEFAULT 'pending' CHECK (work IN ('pending', 'idle', 'failed')),
  problem text
);
CREATE INDEX IF NOT EXISTS items_owner ON factory.items (owner, created_at DESC);
-- The key allows one decision for each version.
CREATE TABLE IF NOT EXISTS factory.decisions (
  item uuid NOT NULL REFERENCES factory.items (id),
  version integer NOT NULL,
  action text NOT NULL,
  actor text NOT NULL,
  comment text NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item, version)
);
-- Empty for items from before the names were recorded.
ALTER TABLE factory.items ADD COLUMN IF NOT EXISTS owner_name text;
ALTER TABLE factory.decisions ADD COLUMN IF NOT EXISTS actor_name text;`;

/** Creates the Factory tables. pg-boss and LangGraph manage their own schemas. */
export async function createItemTables(pool: pg.Pool): Promise<void> {
  await pool.query(TABLES);
}
