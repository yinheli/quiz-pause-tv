import { sql } from "drizzle-orm";
import { Hono } from "hono";

import type { Db } from "./db";
import { ApiError } from "./errors";
import { createEventHub, type TvEventHub } from "./events";
import { type AppEnv, errorResponse, getNow, getRequestId, headerJson } from "./http";
import { registerAdminRoutes } from "./routes/admin";
import { registerAuthRoutes } from "./routes/auth";
import { registerBindingRoutes } from "./routes/binding";
import { registerFamilyRoutes } from "./routes/family";
import { registerQuizRoutes } from "./routes/quiz";
import { registerReportRoutes } from "./routes/report";
import { registerTvRoutes } from "./routes/tv";
import { registerUnlockRoutes } from "./routes/unlocks";
import { randomId } from "./util";
import { createWxGateway, type WxGateway } from "./wx";

export interface CreateAppOptions {
  db: Db;
  clock?: () => number;
  wx?: WxGateway;
  allowDevLogin?: boolean;
  events?: TvEventHub;
}

export function createApp(options: CreateAppOptions): Hono<AppEnv> {
  const { db } = options;
  const app = new Hono<AppEnv>();
  const events = options.events ?? createEventHub();

  app.use("*", async (c, next) => {
    c.set("nowMs", options.clock ? options.clock() : Date.now());
    c.set("requestId", randomId("req"));
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return errorResponse(c, error);
    }
    const requestId = getRequestId(c);
    console.error(`[${requestId}]`, error instanceof Error ? error.message : String(error));
    return errorResponse(c, new ApiError(500, "INTERNAL_ERROR", "服务器内部错误"));
  });

  app.notFound((c) => {
    return errorResponse(c, new ApiError(404, "NOT_FOUND", "接口不存在"));
  });

  app.get("/health", async (c) => {
    const now = getNow(c);
    try {
      await db.execute(sql`SELECT 1`);
      return headerJson(c, { ok: true, db: true, serverTime: now.toISOString() });
    } catch {
      return headerJson(
        c,
        {
          ok: false,
          db: false,
          serverTime: now.toISOString(),
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "数据库不可用",
            requestId: getRequestId(c),
          },
        },
        503,
      );
    }
  });

  registerAuthRoutes(app, db, {
    wx: options.wx ?? createWxGateway(),
    allowDevLogin:
      options.allowDevLogin ?? (process.env.NODE_ENV ?? "development") !== "production",
  });
  registerFamilyRoutes(app, db, events);
  registerBindingRoutes(app, db);
  registerTvRoutes(app, db, events);
  registerQuizRoutes(app, db);
  registerUnlockRoutes(app, db, events);
  registerReportRoutes(app, db);
  registerAdminRoutes(app, db);

  return app;
}
