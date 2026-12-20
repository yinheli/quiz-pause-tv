import { resolve } from "node:path";

import { migrate } from "drizzle-orm/postgres-js/migrator";

import { createDatabase, type Db } from "./db";

export const MIGRATIONS_DIR = resolve(import.meta.dir, "../drizzle");
export const MIGRATIONS_SCHEMA = "public";
export const MIGRATIONS_TABLE = "__drizzle_migrations";

export async function runMigrations(
  db: Db,
  migrationsFolder: string = MIGRATIONS_DIR,
): Promise<void> {
  await migrate(db, {
    migrationsFolder,
    migrationsSchema: MIGRATIONS_SCHEMA,
    migrationsTable: MIGRATIONS_TABLE,
  });
}

if (import.meta.main) {
  const database = createDatabase();
  try {
    await runMigrations(database.db);
    console.log("migrations applied");
  } finally {
    await database.end();
  }
}
