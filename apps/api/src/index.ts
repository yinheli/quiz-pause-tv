import { networkInterfaces } from "node:os";

import { createApp } from "./app";
import { createDatabase } from "./db";
import { createEventHub } from "./events";

const port = Number(process.env.PORT ?? 8789);
const host = process.env.HOST?.trim() || "0.0.0.0";
const database = createDatabase();
const events = createEventHub();
const app = createApp({ db: database.db, events });

const server = Bun.serve({
  hostname: host,
  port,
  fetch: app.fetch,
  idleTimeout: 60,
});

console.log(`quiz-pause api listening on http://localhost:${server.port} (bind ${host})`);
if (host === "0.0.0.0" || host === "::") {
  for (const info of Object.values(networkInterfaces()).flatMap((items) => items ?? [])) {
    if (info.family === "IPv4" && !info.internal) {
      console.log(`quiz-pause api on LAN: http://${info.address}:${server.port}`);
    }
  }
}

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  server.stop(true);
  events.close();
  await database.end();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
