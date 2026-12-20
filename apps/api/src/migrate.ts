import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSql, type Db } from "./db";

const MIGRATIONS_DIR = resolve(import.meta.dir, "../migrations");

export async function runMigrations(
  sql: Db,
  migrationsDir: string = MIGRATIONS_DIR,
): Promise<string[]> {
  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL
    )
  `;
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const appliedRows = await sql<Array<{ id: string }>>`SELECT id FROM schema_migrations`;
  const applied = new Set(appliedRows.map((row) => row.id));
  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const statements = readFileSync(resolve(migrationsDir, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(statements);
      await tx`
        INSERT INTO schema_migrations (id, applied_at)
        VALUES (${file}, now())
      `;
    });
    newlyApplied.push(file);
  }
  return newlyApplied;
}

if (import.meta.main) {
  const sql = createSql();
  try {
    const applied = await runMigrations(sql);
    console.log(
      applied.length > 0 ? `migrations applied: ${applied.join(", ")}` : "migrations up to date",
    );
  } finally {
    await sql.end();
  }
}
