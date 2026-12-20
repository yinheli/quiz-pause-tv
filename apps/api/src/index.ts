import { createApp } from "./app";
import { createDatabase } from "./db";

const port = Number(process.env.PORT ?? 8787);
const database = createDatabase();
const app = createApp({ db: database.db });

const server = Bun.serve({
  port,
  fetch: app.fetch,
});

console.log(`quiz-pause api listening on http://localhost:${server.port}`);

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  server.stop(true);
  await database.end();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
