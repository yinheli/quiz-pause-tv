import { readFileSync } from "node:fs";

const PORT = Number(process.env.PORT ?? 8789);
const questions = JSON.parse(
  readFileSync(new URL("../app/src/main/assets/questions.json", import.meta.url), "utf8"),
) as Array<{
  id: string;
  tier: string;
  level: string;
  prompt: string;
  optionStyle: string;
  options: Array<{ label: string; icon?: string; correct?: boolean }>;
  explain: string;
  visual?: unknown;
  audio?: unknown;
}>;

const FACTORY_RULES = { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 };
const deviceToken = "qpd_mock_device_token";
let bound = false;
let boundAt: string | null = null;
let deviceName = "客厅电视";
let offlineMode = false;
let config = {
  epoch: 1,
  mode: "challenge",
  rules: { ...FACTORY_RULES },
  ageTier: "3-5",
  childNickname: "果果",
  guarded: true,
  suspendReason: null as string | null,
};
let bypass = {
  revision: 0,
  active: false,
  unlockId: null as string | null,
  startedAt: null as string | null,
  endsAt: null as string | null,
  grantedMinutes: null as number | null,
};
const tickets = new Map<
  string,
  {
    ticketId: string;
    pairCode: string;
    qrPayload: string;
    pollToken: string;
    expiresAt: number;
    claimed: boolean;
  }
>();
let latestTicketId: string | null = null;
let ticketCounter = 0;
let unlockCounter = 0;
const usageIds = new Set<string>();
const eventIds = new Set<string>();
const attempts = new Map<string, { payload: string; response: unknown }>();
const acceptedUsage: unknown[] = [];
const acceptedEvents: unknown[] = [];
const quizStats = {
  k: 0,
  watchedSeconds: 0,
  parentSeconds: 0,
  attempts: 0,
  correctAnswers: 0,
  firstTryCorrect: 0,
  rewardMinutes: 0,
  gateTriggers: 0,
  lockEvents: 0,
};
const managedApps = [
  { packageName: "com.android.tv.settings", displayName: "示例视频", source: "builtin" },
  { packageName: "com.brouken.player", displayName: "模拟播放器", source: "builtin" },
  { packageName: "com.example.video", displayName: "示例视频应用", source: "builtin" },
];

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Server-Time": new Date().toISOString(),
      ...(init.headers ?? {}),
    },
  });
}

function apiError(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): Response {
  return json(
    {
      error: { code, message, ...(Object.keys(extra).length ? { details: extra } : {}) },
      ...extra,
    },
    { status },
  );
}

function localDay(): string {
  const offset = 480 * 60_000;
  return new Date(Date.now() + offset).toISOString().slice(0, 10);
}

function allowedMinutes(k: number): number {
  if (config.mode === "gentle") return config.rules.H;
  return Math.min(config.rules.D + k * config.rules.B, config.rules.H);
}

function todaySummary() {
  const allowed = allowedMinutes(quizStats.k);
  return {
    day: localDay(),
    watchedSeconds: quizStats.watchedSeconds,
    parentSeconds: quizStats.parentSeconds,
    allowedSeconds: allowed * 60,
    remainingSeconds: Math.max(0, allowed * 60 - quizStats.watchedSeconds),
    continuousSeconds: 0,
    k: quizStats.k,
    locked: false,
    lockReason: null,
    gateOpen: false,
    gateSuspended: false,
    restActive: false,
    restEndsAt: null,
    gateTriggers: quizStats.gateTriggers,
    attempts: quizStats.attempts,
    correctAnswers: quizStats.correctAnswers,
    firstTryCorrect: quizStats.firstTryCorrect,
    rewardMinutes: quizStats.rewardMinutes,
    reminderCount: 0,
    lockEvents: quizStats.lockEvents,
  };
}

function configSnapshot() {
  const now = Date.now();
  if (bypass.active && bypass.endsAt && Date.parse(bypass.endsAt) <= now) {
    bypass.active = false;
    bypass.unlockId = null;
    bypass.startedAt = null;
    bypass.endsAt = null;
    bypass.grantedMinutes = null;
  }
  const remainingSeconds =
    bypass.active && bypass.endsAt
      ? Math.max(0, Math.floor((Date.parse(bypass.endsAt) - now) / 1000))
      : 0;
  return {
    serverTime: new Date(now).toISOString(),
    epoch: config.epoch,
    device: {
      id: "dev_mock",
      name: deviceName,
      guarded: config.guarded,
      suspendReason: config.suspendReason,
      boundAt: boundAt ?? new Date(now).toISOString(),
    },
    family: {
      id: "fam_mock",
      childNickname: config.childNickname,
      ageTier: config.ageTier,
      membership: {
        plan: "free",
        active: false,
        expiresAt: null,
        updatedAt: new Date(now).toISOString(),
      },
    },
    mode: config.mode,
    rules: { ...config.rules },
    customRulesActive: false,
    managedApps,
    bypass: {
      revision: bypass.revision,
      active: bypass.active,
      unlockId: bypass.unlockId,
      startedAt: bypass.startedAt,
      endsAt: bypass.endsAt,
      remainingSeconds,
      grantedMinutes: bypass.grantedMinutes,
    },
    today: todaySummary(),
  };
}

function publicQuestion(q: (typeof questions)[number]) {
  return {
    id: q.id,
    tier: q.tier,
    level: q.level,
    prompt: q.prompt,
    optionStyle: q.optionStyle,
    options: q.options.map((o) => ({ label: o.label, ...(o.icon ? { icon: o.icon } : {}) })),
    ...(q.visual ? { visual: q.visual } : {}),
  };
}

function createTicket() {
  ticketCounter += 1;
  const ticketId = `tkt_${ticketCounter}_${Math.random().toString(36).slice(2, 8)}`;
  const pairCode = String(100000 + Math.floor(Math.random() * 900000));
  const pollToken = `qpb_${Math.random().toString(36).slice(2, 14)}`;
  const ticket = {
    ticketId,
    pairCode,
    qrPayload: `quizpause://bind?ticketId=${ticketId}&pairCode=${pairCode}`,
    pollToken,
    expiresAt: Date.now() + 600_000,
    claimed: false,
  };
  tickets.set(ticketId, ticket);
  latestTicketId = ticketId;
  return ticket;
}

function ticketDto(t: ReturnType<typeof createTicket>) {
  return {
    ticketId: t.ticketId,
    pairCode: t.pairCode,
    qrPayload: t.qrPayload,
    pollToken: t.pollToken,
    expiresAt: new Date(t.expiresAt).toISOString(),
    ttlSeconds: 600,
  };
}

function hasDeviceToken(req: Request): boolean {
  return req.headers.get("authorization") === `Bearer ${deviceToken}`;
}

Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;

    if (path === "/api/mock/offline" && method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { on?: boolean };
      offlineMode = body.on !== false;
      return json({ ok: true, offline: offlineMode });
    }

    if (offlineMode && (path.startsWith("/api/tv/") || path.startsWith("/api/quiz/"))) {
      return apiError(503, "SERVICE_UNAVAILABLE", "mock offline");
    }

    if (path === "/health") {
      return json({ ok: true, db: true, serverTime: new Date().toISOString() });
    }

    if (path === "/api/tv/binding-tickets" && method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { deviceName?: string };
      if (body.deviceName) deviceName = body.deviceName;
      if (!body.deviceName) {
        return apiError(422, "VALIDATION_FAILED", "缺少 deviceName");
      }
      return json(ticketDto(createTicket()), { status: 201 });
    }

    const ticketMatch = path.match(/^\/api\/tv\/binding-tickets\/([^/]+)$/);
    if (ticketMatch && method === "GET") {
      const ticket = tickets.get(ticketMatch[1]);
      const auth = req.headers.get("authorization") ?? "";
      if (!ticket || auth !== `Bearer ${ticket.pollToken}`) {
        return apiError(404, "NOT_FOUND", "绑定票据不存在");
      }
      const serverTime = new Date().toISOString();
      if (ticket.claimed) {
        return json({
          status: "bound",
          deviceId: "dev_mock",
          deviceToken,
          familyId: "fam_mock",
          boundAt: boundAt ?? serverTime,
          serverTime,
          config: configSnapshot(),
        });
      }
      if (Date.now() > ticket.expiresAt) {
        return apiError(410, "BINDING_TICKET_EXPIRED", "绑定码已过期");
      }
      return json({
        status: "pending",
        expiresAt: new Date(ticket.expiresAt).toISOString(),
        serverTime,
      });
    }

    const refreshMatch = path.match(/^\/api\/tv\/binding-tickets\/([^/]+)\/refresh$/);
    if (refreshMatch && method === "POST") {
      const ticket = tickets.get(refreshMatch[1]);
      const auth = req.headers.get("authorization") ?? "";
      if (!ticket || auth !== `Bearer ${ticket.pollToken}`) {
        return apiError(404, "NOT_FOUND", "绑定票据不存在");
      }
      if (ticket.claimed) {
        return apiError(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定码已被使用");
      }
      ticket.expiresAt = 0;
      return json(ticketDto(createTicket()));
    }

    if (path === "/api/tv/config" && method === "GET") {
      if (!bound || !hasDeviceToken(req)) {
        return apiError(401, "DEVICE_UNBOUND", "电视尚未绑定");
      }
      return json(configSnapshot());
    }

    if (path === "/api/tv/sync" && method === "POST") {
      if (!bound || !hasDeviceToken(req)) {
        return apiError(401, "DEVICE_UNBOUND", "电视尚未绑定");
      }
      const body = (await req.json().catch(() => ({}))) as {
        day?: string;
        utcOffsetMinutes?: number;
        usage?: Array<{ usageId: string; kind: string; seconds: number; sessionId?: string }>;
        events?: Array<{
          clientEventId: string;
          type: string;
          occurredAt?: string;
          data?: unknown;
        }>;
      };
      const today = localDay();
      if (body.day && body.day > today) {
        return apiError(409, "DAY_OUT_OF_RANGE", "day 超出范围", {
          serverTime: new Date().toISOString(),
        });
      }
      const accepted = { usageIds: [] as string[], eventIds: [] as string[] };
      const duplicates = { usageIds: [] as string[], eventIds: [] as string[] };
      for (const usage of body.usage ?? []) {
        if (usageIds.has(usage.usageId)) {
          duplicates.usageIds.push(usage.usageId);
          continue;
        }
        usageIds.add(usage.usageId);
        accepted.usageIds.push(usage.usageId);
        acceptedUsage.push(usage);
        if (usage.kind === "parent") quizStats.parentSeconds += usage.seconds;
        else quizStats.watchedSeconds += usage.seconds;
      }
      for (const event of body.events ?? []) {
        if (eventIds.has(event.clientEventId)) {
          duplicates.eventIds.push(event.clientEventId);
          continue;
        }
        eventIds.add(event.clientEventId);
        accepted.eventIds.push(event.clientEventId);
        acceptedEvents.push(event);
        if (event.type === "gate_open") quizStats.gateTriggers += 1;
        if (event.type === "lock") quizStats.lockEvents += 1;
      }
      return json({
        serverTime: new Date().toISOString(),
        day: body.day ?? today,
        accepted,
        duplicates,
        config: configSnapshot(),
      });
    }

    if (path === "/api/quiz/next" && method === "POST") {
      if (!bound || !hasDeviceToken(req)) {
        return apiError(401, "DEVICE_UNBOUND", "电视尚未绑定");
      }
      const body = (await req.json().catch(() => ({}))) as {
        level?: string;
        excludeQuestionIds?: string[];
      };
      const level = body.level === "easy" ? "easy" : "normal";
      const exclude = new Set(body.excludeQuestionIds ?? []);
      const tierQuestions = questions.filter((q) => q.tier === config.ageTier);
      const pick =
        tierQuestions.find((q) => q.level === level && !exclude.has(q.id)) ??
        tierQuestions.find((q) => !exclude.has(q.id)) ??
        tierQuestions[0];
      if (!pick) return apiError(404, "QUIZ_QUESTION_NOT_FOUND", "题库为空");
      return json({
        question: publicQuestion(pick),
        day: localDay(),
        serverTime: new Date().toISOString(),
      });
    }

    if (path === "/api/quiz/answer" && method === "POST") {
      if (!bound || !hasDeviceToken(req)) {
        return apiError(401, "DEVICE_UNBOUND", "电视尚未绑定");
      }
      const body = (await req.json().catch(() => ({}))) as {
        attemptId: string;
        questionId: string;
        optionIndex: number;
        gateId?: string;
      };
      const payload = JSON.stringify(body);
      const existing = attempts.get(body.attemptId);
      if (existing) {
        if (existing.payload === payload) return json(existing.response);
        return apiError(409, "IDEMPOTENCY_CONFLICT", "attemptId 冲突");
      }
      const question = questions.find((q) => q.id === body.questionId);
      if (!question) return apiError(404, "QUIZ_QUESTION_NOT_FOUND", "题目不存在");
      if (
        !Number.isInteger(body.optionIndex) ||
        body.optionIndex < 0 ||
        body.optionIndex >= question.options.length
      ) {
        return apiError(422, "VALIDATION_FAILED", "optionIndex 无效");
      }
      const correctIndex = question.options.findIndex((o) => o.correct === true);
      const correct = body.optionIndex === correctIndex;
      quizStats.attempts += 1;
      let reward: Record<string, unknown> | null = null;
      if (correct) {
        quizStats.correctAnswers += 1;
        if (config.mode === "challenge") {
          const rules = config.rules;
          const kBefore = quizStats.k;
          const allowedBefore = Math.min(rules.D + kBefore * rules.B, rules.H);
          const kAfter = kBefore + 1;
          const allowedAfter = Math.min(rules.D + kAfter * rules.B, rules.H);
          const gainMinutes = Math.max(0, allowedAfter - allowedBefore);
          const truncated = gainMinutes < rules.B;
          quizStats.k = kAfter;
          quizStats.rewardMinutes += gainMinutes;
          reward = {
            kBefore,
            kAfter,
            allowedBeforeSeconds: allowedBefore * 60,
            allowedAfterSeconds: allowedAfter * 60,
            gainMinutes,
            gainSeconds: gainMinutes * 60,
            truncated,
            hardCapMinutes: rules.H,
            remainingSeconds: Math.max(0, allowedAfter * 60 - quizStats.watchedSeconds),
          };
        }
      }
      const response = {
        attemptId: body.attemptId,
        questionId: body.questionId,
        correct,
        correctIndex,
        explain: question.explain,
        reward,
        day: localDay(),
        serverTime: new Date().toISOString(),
      };
      attempts.set(body.attemptId, { payload, response });
      return json(response);
    }

    if (path === "/api/mock/claim" && method === "POST") {
      const id = latestTicketId;
      const ticket = id ? tickets.get(id) : null;
      if (!ticket) return apiError(400, "NO_TICKET", "还没有绑定票据");
      ticket.claimed = true;
      bound = true;
      boundAt = new Date().toISOString();
      return json({ ok: true, ticketId: ticket.ticketId, pairCode: ticket.pairCode });
    }

    if (path === "/api/mock/config" && method === "POST") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.mode === "string") config.mode = body.mode;
      if (body.rules && typeof body.rules === "object") {
        config.rules = { ...config.rules, ...(body.rules as Record<string, number>) };
      }
      if (typeof body.ageTier === "string") config.ageTier = body.ageTier;
      if (typeof body.guarded === "boolean") config.guarded = body.guarded;
      if (body.suspendReason === null || typeof body.suspendReason === "string") {
        config.suspendReason = body.suspendReason as string | null;
      }
      config.epoch += 1;
      return json({ ok: true, config, snapshot: configSnapshot() });
    }

    if (path === "/api/mock/bypass" && method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { minutes?: number; active?: boolean };
      unlockCounter += 1;
      bypass.revision += 1;
      if (body.active === false) {
        bypass.active = false;
        bypass.unlockId = null;
        bypass.startedAt = null;
        bypass.endsAt = null;
        bypass.grantedMinutes = null;
      } else {
        const minutes = body.minutes ?? 30;
        const now = Date.now();
        bypass.active = true;
        bypass.unlockId = `unl_mock_${unlockCounter}`;
        bypass.startedAt = new Date(now).toISOString();
        bypass.endsAt = new Date(now + minutes * 60_000).toISOString();
        bypass.grantedMinutes = minutes;
      }
      return json({ ok: true, bypass });
    }

    if (path === "/api/mock/unbind" && method === "POST") {
      bound = false;
      bypass.active = false;
      bypass.revision += 1;
      return json({ ok: true });
    }

    if (path === "/api/mock/reset" && method === "POST") {
      bound = false;
      boundAt = null;
      tickets.clear();
      latestTicketId = null;
      bypass = {
        revision: 0,
        active: false,
        unlockId: null,
        startedAt: null,
        endsAt: null,
        grantedMinutes: null,
      };
      config = {
        epoch: 1,
        mode: "challenge",
        rules: { ...FACTORY_RULES },
        ageTier: "3-5",
        childNickname: "果果",
        guarded: true,
        suspendReason: null,
      };
      usageIds.clear();
      eventIds.clear();
      attempts.clear();
      acceptedUsage.length = 0;
      acceptedEvents.length = 0;
      Object.assign(quizStats, {
        k: 0,
        watchedSeconds: 0,
        parentSeconds: 0,
        attempts: 0,
        correctAnswers: 0,
        firstTryCorrect: 0,
        rewardMinutes: 0,
        gateTriggers: 0,
        lockEvents: 0,
      });
      return json({ ok: true });
    }

    if (path === "/api/mock/state" && method === "GET") {
      return json({
        bound,
        boundAt,
        deviceToken,
        config,
        bypass,
        quizStats,
        tickets: Array.from(tickets.values()).map((t) => ({ ...t, pollToken: "hidden" })),
        latestTicketId,
        usageCount: acceptedUsage.length,
        eventCount: acceptedEvents.length,
        usageIds: Array.from(usageIds),
        events: acceptedEvents,
        usages: acceptedUsage,
      });
    }

    return apiError(404, "NOT_FOUND", `未知路径 ${method} ${path}`);
  },
});

console.log(`mock api listening on http://0.0.0.0:${PORT}`);
