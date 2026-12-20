import postgres from "postgres";

export const DEFAULT_DATABASE_URL = "postgres://quizpause:quizpause_local@127.0.0.1:5439/quizpause";

export type Db = postgres.Sql;
export type Tx = postgres.TransactionSql;
export type Queryable = Db | Tx;

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL && process.env.DATABASE_URL.length > 0
    ? process.env.DATABASE_URL
    : DEFAULT_DATABASE_URL;
}

export function createSql(url: string = getDatabaseUrl()): Db {
  return postgres(url, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
    transform: {
      value: {
        from: (value, column) => {
          if ((column.type === 114 || column.type === 3802) && typeof value === "string") {
            try {
              return JSON.parse(value);
            } catch {
              return value;
            }
          }
          return value;
        },
      },
    },
  });
}
