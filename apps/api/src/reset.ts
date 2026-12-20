import { createDatabase, getDatabaseUrl, type Database } from "./db";
import { runMigrations } from "./migrate";
import { runSeed, type SeedOptions } from "./seed";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function assertLocalDatabaseUrl(url: string): void {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    throw new Error("Invalid DATABASE_URL");
  }
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error(
      `Refusing to reset non-local database host "${hostname}"; db:reset only targets local development`,
    );
  }
}

export async function resetDatabase(database: Database, options: SeedOptions = {}): Promise<void> {
  await database.client.unsafe("DROP SCHEMA IF EXISTS public CASCADE");
  await database.client.unsafe("CREATE SCHEMA public");
  await runMigrations(database.db);
  await runSeed(database.db, options);
}

if (import.meta.main) {
  const url = getDatabaseUrl();
  assertLocalDatabaseUrl(url);
  const demo = process.argv.includes("--demo") || process.env.SEED_DEMO === "1";
  const database = createDatabase(url);
  try {
    await resetDatabase(database, { demo });
    console.log(
      `database reset complete: schema recreated, migrations applied, seed${demo ? " + demo family" : ""} done`,
    );
  } finally {
    await database.end();
  }
}
