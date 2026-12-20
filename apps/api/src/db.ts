import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export const DEFAULT_DATABASE_URL = "postgres://quizpause:quizpause_local@127.0.0.1:5439/quizpause";

export type Db = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Queryable = Db | Tx;

export interface Database {
  db: Db;
  client: postgres.Sql;
  end: () => Promise<void>;
}

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL && process.env.DATABASE_URL.length > 0
    ? process.env.DATABASE_URL
    : DEFAULT_DATABASE_URL;
}

export function createClient(url: string = getDatabaseUrl()): postgres.Sql {
  return postgres(url, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
  });
}

export function createDatabase(url: string = getDatabaseUrl()): Database {
  const client = createClient(url);
  const db = drizzle(client, { schema });
  return {
    db,
    client,
    end: () => client.end(),
  };
}
