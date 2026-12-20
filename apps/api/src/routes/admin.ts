import { validateQuestion } from "@quiz-pause/quiz-bank";
import {
  AGE_TIERS,
  type AgeTier,
  type MembershipPlan,
  type OptionStyle,
  type QuestionLevel,
} from "@quiz-pause/shared";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import type { Hono } from "hono";

import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import {
  buildDeviceSummary,
  buildFamilyDto,
  buildManagedAppsDto,
  bumpAllFamiliesEpoch,
  type DeviceRow,
  deviceIsOnline,
  expireAllMemberships,
  expireAllUnlocks,
  type FamilyRow,
  loadActiveDevices,
  loadFamilyById,
  loadParent,
  membershipDto,
  parentDto,
  rulesDto,
} from "../family";
import {
  type AppEnv,
  getNow,
  headerJson,
  readIdempotencyKey,
  readJsonBody,
  requireAdmin,
  runWithIdempotency,
} from "../http";
import { questionAdminDto } from "../questions";
import { devices, families, managedAppsBuiltin, parents, quizQuestions } from "../schema";
import { toDate, toIso } from "../time";
import { isNonEmptyString, isRecord, randomId } from "../util";

const PACKAGE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

type ManagedAppRow = typeof managedAppsBuiltin.$inferSelect;

function managedAppDto(row: ManagedAppRow) {
  return {
    id: row.id,
    packageName: row.packageName,
    displayName: row.displayName,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function parsePagination(c: { req: { query: (name: string) => string | undefined } }): {
  page: number;
  pageSize: number;
} {
  const errors: string[] = [];
  const pageRaw = c.req.query("page");
  const pageSizeRaw = c.req.query("pageSize");
  let page = 1;
  let pageSize = 20;
  if (pageRaw !== undefined && pageRaw.length > 0) {
    if (!/^\d+$/.test(pageRaw) || Number(pageRaw) < 1) {
      errors.push("page 必须是正整数");
    } else {
      page = Number(pageRaw);
    }
  }
  if (pageSizeRaw !== undefined && pageSizeRaw.length > 0) {
    if (!/^\d+$/.test(pageSizeRaw) || Number(pageSizeRaw) < 1) {
      errors.push("pageSize 必须是正整数");
    } else {
      pageSize = Math.min(100, Number(pageSizeRaw));
    }
  }
  if (errors.length > 0) validationFailed("请求参数校验失败", errors);
  return { page, pageSize };
}

function validateQuestionInput(
  input: Record<string, unknown>,
  id: string,
): {
  id: string;
  tier: AgeTier;
  level: QuestionLevel;
  prompt: string;
  optionStyle: OptionStyle;
  options: Array<{ label: string; icon?: string; correct: boolean }>;
  explain: string;
  visual: unknown;
  audio: unknown;
} {
  const candidate: Record<string, unknown> = { ...input, id };
  const validation = validateQuestion(candidate);
  if (!validation.ok) {
    fail(422, "QUESTION_INVALID", "题目校验失败", { errors: validation.errors });
  }
  const errors: string[] = [];
  if (typeof candidate.prompt !== "string") errors.push("prompt must be a string");
  if (typeof candidate.explain !== "string") errors.push("explain must be a string");
  if (!Array.isArray(candidate.options)) errors.push("options must be an array");
  if (errors.length > 0) fail(422, "QUESTION_INVALID", "题目校验失败", { errors });
  const options = (candidate.options as Array<Record<string, unknown>>).map((option) => ({
    label: option.label as string,
    ...(typeof option.icon === "string" ? { icon: option.icon } : {}),
    correct: option.correct === true,
  }));
  return {
    id,
    tier: candidate.tier as AgeTier,
    level: candidate.level as QuestionLevel,
    prompt: candidate.prompt as string,
    optionStyle: candidate.optionStyle as OptionStyle,
    options,
    explain: candidate.explain as string,
    visual: isRecord(candidate.visual) ? candidate.visual : null,
    audio: isRecord(candidate.audio) ? candidate.audio : null,
  };
}

function validateManagedAppFields(
  body: Record<string, unknown>,
  mode: "create" | "update",
  errors: string[],
): {
  packageName?: string;
  displayName?: string;
  enabled?: boolean;
  sortOrder?: number;
} {
  const result: {
    packageName?: string;
    displayName?: string;
    enabled?: boolean;
    sortOrder?: number;
  } = {};
  if (mode === "create" || body.packageName !== undefined) {
    if (typeof body.packageName !== "string" || !PACKAGE_PATTERN.test(body.packageName)) {
      errors.push("packageName 不是有效的 Android 包名");
    } else {
      result.packageName = body.packageName;
    }
  }
  if (mode === "create" || body.displayName !== undefined) {
    if (!isNonEmptyString(body.displayName)) {
      errors.push("displayName 不能为空");
    } else {
      result.displayName = body.displayName.trim();
    }
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") errors.push("enabled 必须是布尔值");
    else result.enabled = body.enabled;
  }
  if (body.sortOrder !== undefined) {
    if (typeof body.sortOrder !== "number" || !Number.isInteger(body.sortOrder)) {
      errors.push("sortOrder 必须是整数");
    } else {
      result.sortOrder = body.sortOrder;
    }
  }
  return result;
}

export function registerAdminRoutes(app: Hono<AppEnv>, db: Db): void {
  app.use("/api/admin/*", async (c, next) => {
    requireAdmin(c);
    await next();
  });

  app.get("/api/admin/session", async (c) => {
    const now = getNow(c);
    return headerJson(c, { ok: true, serverTime: now.toISOString() });
  });

  app.get("/api/admin/questions", async (c) => {
    const errors: string[] = [];
    const tier = c.req.query("tier");
    const level = c.req.query("level");
    if (tier !== undefined && tier.length > 0 && !(AGE_TIERS as readonly string[]).includes(tier)) {
      errors.push("tier 必须是 3-5、6-8 或 9-10");
    }
    if (level !== undefined && level.length > 0 && level !== "normal" && level !== "easy") {
      errors.push("level 必须是 normal 或 easy");
    }
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const { page, pageSize } = parsePagination(c);
    const rows = await db.select().from(quizQuestions).orderBy(asc(quizQuestions.id));
    const filtered = rows.filter((row) => {
      if (tier && row.tier !== tier) return false;
      if (level && row.level !== level) return false;
      return true;
    });
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map(questionAdminDto);
    return headerJson(c, {
      items,
      total: filtered.length,
      page,
      pageSize,
    });
  });

  app.post("/api/admin/questions", async (c) => {
    const now = getNow(c);
    const body = await readJsonBody(c);
    const id = typeof body.id === "string" ? body.id : "";
    const normalized = validateQuestionInput(body, id);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(c, db, { identity: "admin", key, body, required: true }, async () => {
      const existing = await db
        .select({ id: quizQuestions.id })
        .from(quizQuestions)
        .where(eq(quizQuestions.id, id))
        .limit(1);
      if (existing.length > 0) fail(409, "CONFLICT", "题目 ID 已存在");
      const rows = await db
        .insert(quizQuestions)
        .values({
          id,
          tier: normalized.tier,
          level: normalized.level,
          prompt: normalized.prompt,
          optionStyle: normalized.optionStyle,
          options: normalized.options,
          explain: normalized.explain,
          visual: normalized.visual,
          audio: normalized.audio,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const row = rows[0];
      if (!row) throw new Error("question insert failed");
      return {
        status: 201,
        body: { question: questionAdminDto(row), serverTime: now.toISOString() },
      };
    });
  });

  app.get("/api/admin/questions/:id", async (c) => {
    const now = getNow(c);
    const rows = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.id, c.req.param("id")))
      .limit(1);
    const row = rows[0];
    if (!row) fail(404, "NOT_FOUND", "题目不存在");
    return headerJson(c, { question: questionAdminDto(row), serverTime: now.toISOString() });
  });

  app.put("/api/admin/questions/:id", async (c) => {
    const now = getNow(c);
    const id = c.req.param("id");
    const body = await readJsonBody(c);
    const normalized = validateQuestionInput(body, id);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(c, db, { identity: "admin", key, body, required: true }, async () => {
      const rows = await db
        .update(quizQuestions)
        .set({
          tier: normalized.tier,
          level: normalized.level,
          prompt: normalized.prompt,
          optionStyle: normalized.optionStyle,
          options: normalized.options,
          explain: normalized.explain,
          visual: normalized.visual,
          audio: normalized.audio,
          updatedAt: now,
        })
        .where(eq(quizQuestions.id, id))
        .returning();
      const row = rows[0];
      if (!row) fail(404, "NOT_FOUND", "题目不存在");
      return {
        status: 200,
        body: { question: questionAdminDto(row), serverTime: now.toISOString() },
      };
    });
  });

  app.delete("/api/admin/questions/:id", async (c) => {
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: "admin", key, body: {}, required: true },
      async () => {
        const rows = await db
          .delete(quizQuestions)
          .where(eq(quizQuestions.id, c.req.param("id")))
          .returning({ id: quizQuestions.id });
        if (rows.length === 0) fail(404, "NOT_FOUND", "题目不存在");
        return { status: 204, body: null };
      },
    );
  });

  app.get("/api/admin/families", async (c) => {
    const now = getNow(c);
    const { page, pageSize } = parsePagination(c);
    const query = (c.req.query("query") ?? "").trim();
    await expireAllMemberships(db, now);
    const allRows = await db
      .select({ family: families, parentDisplayName: parents.displayName })
      .from(families)
      .innerJoin(parents, eq(parents.id, families.parentId))
      .orderBy(asc(families.createdAt), asc(families.id));
    const filtered = query.length
      ? allRows.filter((row) => {
          const pattern = query.toLowerCase();
          return (
            (row.family.childNickname ?? "").toLowerCase().includes(pattern) ||
            row.parentDisplayName.toLowerCase().includes(pattern) ||
            row.family.id.toLowerCase().includes(pattern)
          );
        })
      : allRows;
    const start = (page - 1) * pageSize;
    const items = [];
    for (const row of filtered.slice(start, start + pageSize)) {
      const deviceRows = await loadActiveDevices(db, row.family.id);
      const onlineDeviceCount = deviceRows.filter((device) => deviceIsOnline(device, now)).length;
      items.push({
        id: row.family.id,
        childNickname: row.family.childNickname,
        ageTier: row.family.ageTier,
        membership: membershipDto(row.family),
        epoch: row.family.epoch,
        createdAt: toIso(row.family.createdAt),
        deviceCount: deviceRows.length,
        onlineDeviceCount,
        parentId: row.family.parentId,
        parentDisplayName: row.parentDisplayName,
      });
    }
    return headerJson(c, {
      items,
      total: filtered.length,
      page,
      pageSize,
    });
  });

  app.get("/api/admin/families/:familyId", async (c) => {
    const now = getNow(c);
    const family = await loadFamilyById(db, c.req.param("familyId"), now);
    if (!family) fail(404, "NOT_FOUND", "家庭不存在");
    const parent = await loadParent(db, family.parentId);
    if (!parent) fail(404, "NOT_FOUND", "家庭不存在");
    await expireAllUnlocks(db, now);
    return headerJson(c, {
      family: await buildFamilyDto(db, family, now),
      rules: rulesDto(family),
      parent: parentDto(parent),
      managedApps: await buildManagedAppsDto(db, family),
    });
  });

  app.get("/api/admin/devices", async (c) => {
    const now = getNow(c);
    const { page, pageSize } = parsePagination(c);
    const familyId = c.req.query("familyId");
    const onlineParam = c.req.query("online");
    if (
      onlineParam !== undefined &&
      onlineParam.length > 0 &&
      onlineParam !== "true" &&
      onlineParam !== "false"
    ) {
      validationFailed("请求参数校验失败", ["online 必须是 true 或 false"]);
    }
    await expireAllMemberships(db, now);
    await expireAllUnlocks(db, now);
    const allRows = await db
      .select({ device: devices, familyChildNickname: families.childNickname })
      .from(devices)
      .innerJoin(families, eq(families.id, devices.familyId))
      .where(isNull(devices.unboundAt))
      .orderBy(asc(devices.boundAt), asc(devices.boundSeq));
    const filtered = allRows.filter((row) => {
      if (familyId && row.device.familyId !== familyId) return false;
      if (onlineParam === "true" && !deviceIsOnline(row.device, now)) return false;
      if (onlineParam === "false" && deviceIsOnline(row.device, now)) return false;
      return true;
    });
    const start = (page - 1) * pageSize;
    const familyCache = new Map<string, FamilyRow>();
    const devicesCache = new Map<string, DeviceRow[]>();
    const items = [];
    for (const row of filtered.slice(start, start + pageSize)) {
      let family: FamilyRow | null = familyCache.get(row.device.familyId) ?? null;
      if (!family) {
        family = await loadFamilyById(db, row.device.familyId, now);
        if (!family) continue;
        familyCache.set(row.device.familyId, family);
      }
      let siblings = devicesCache.get(row.device.familyId);
      if (!siblings) {
        siblings = await loadActiveDevices(db, row.device.familyId);
        devicesCache.set(row.device.familyId, siblings);
      }
      const summary = await buildDeviceSummary(db, row.device, family, siblings, now);
      items.push({
        ...summary,
        familyId: row.device.familyId,
        familyChildNickname: row.familyChildNickname,
      });
    }
    return headerJson(c, {
      items,
      total: filtered.length,
      page,
      pageSize,
    });
  });

  app.patch("/api/admin/families/:familyId/membership", async (c) => {
    const now = getNow(c);
    const familyId = c.req.param("familyId");
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const plan = body.plan;
    if (plan !== "free" && plan !== "member") {
      errors.push("plan 必须是 free 或 member");
    }
    let expiresAt: Date | null = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null) {
      if (typeof body.expiresAt !== "string") {
        errors.push("expiresAt 必须是 ISO 时间或 null");
      } else {
        const parsed = new Date(body.expiresAt);
        if (Number.isNaN(parsed.getTime())) errors.push("expiresAt 必须是 ISO 时间或 null");
        else expiresAt = parsed;
      }
    }
    if (plan === "free" && expiresAt !== null) {
      errors.push("free 方案不能设置 expiresAt");
    }
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(c, db, { identity: "admin", key, body, required: true }, async () => {
      const updated = await db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(families)
          .where(eq(families.id, familyId))
          .for("update");
        const family = rows[0];
        if (!family) fail(404, "NOT_FOUND", "家庭不存在");
        const oldEffectiveActive =
          family.membershipPlan === "member" &&
          family.membershipActive &&
          (family.membershipExpiresAt === null ||
            toDate(family.membershipExpiresAt).getTime() > now.getTime());
        const newActive =
          plan === "member" && (expiresAt === null || expiresAt.getTime() > now.getTime());
        const changed = oldEffectiveActive !== newActive || family.membershipActive !== newActive;
        const updateRows = await tx
          .update(families)
          .set({
            membershipPlan: plan as MembershipPlan,
            membershipActive: newActive,
            membershipExpiresAt: expiresAt,
            membershipUpdatedAt: now,
            epoch: sql`${families.epoch} + ${changed ? 1 : 0}`,
            updatedAt: now,
          })
          .where(eq(families.id, familyId))
          .returning();
        const result = updateRows[0];
        if (!result) fail(404, "NOT_FOUND", "家庭不存在");
        return result;
      });
      return {
        status: 200,
        body: {
          family: await buildFamilyDto(db, updated, now),
          serverTime: now.toISOString(),
        },
      };
    });
  });

  app.get("/api/admin/managed-apps", async (c) => {
    const rows = await db
      .select()
      .from(managedAppsBuiltin)
      .orderBy(asc(managedAppsBuiltin.sortOrder), asc(managedAppsBuiltin.id));
    return headerJson(c, { items: rows.map(managedAppDto) });
  });

  app.post("/api/admin/managed-apps", async (c) => {
    const now = getNow(c);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const fields = validateManagedAppFields(body, "create", errors);
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const packageName = fields.packageName as string;
    const displayName = fields.displayName as string;
    const enabled = fields.enabled ?? true;
    const sortOrder = fields.sortOrder ?? 0;
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(c, db, { identity: "admin", key, body, required: true }, async () => {
      const id = randomId("app");
      const inserted = await db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: managedAppsBuiltin.id })
          .from(managedAppsBuiltin)
          .where(eq(managedAppsBuiltin.packageName, packageName))
          .limit(1);
        if (existing.length > 0) fail(409, "CONFLICT", "该受管应用包名已存在");
        const rows = await tx
          .insert(managedAppsBuiltin)
          .values({
            id,
            packageName,
            displayName,
            enabled,
            sortOrder,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await bumpAllFamiliesEpoch(tx, now);
        const row = rows[0];
        if (!row) throw new Error("managed app insert failed");
        return row;
      });
      return { status: 201, body: managedAppDto(inserted) };
    });
  });

  app.patch("/api/admin/managed-apps/:appId", async (c) => {
    const now = getNow(c);
    const appId = c.req.param("appId");
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const fields = validateManagedAppFields(body, "update", errors);
    if (
      fields.packageName === undefined &&
      fields.displayName === undefined &&
      fields.enabled === undefined &&
      fields.sortOrder === undefined
    ) {
      errors.push("至少需要修改一个字段");
    }
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(c, db, { identity: "admin", key, body, required: true }, async () => {
      const updated = await db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(managedAppsBuiltin)
          .where(eq(managedAppsBuiltin.id, appId))
          .for("update");
        const current = rows[0];
        if (!current) fail(404, "NOT_FOUND", "受管应用不存在");
        if (fields.packageName !== undefined && fields.packageName !== current.packageName) {
          const existing = await tx
            .select({ id: managedAppsBuiltin.id })
            .from(managedAppsBuiltin)
            .where(
              and(
                eq(managedAppsBuiltin.packageName, fields.packageName),
                ne(managedAppsBuiltin.id, appId),
              ),
            )
            .limit(1);
          if (existing.length > 0) fail(409, "CONFLICT", "该受管应用包名已存在");
        }
        const updateRows = await tx
          .update(managedAppsBuiltin)
          .set({
            packageName: fields.packageName ?? current.packageName,
            displayName: fields.displayName ?? current.displayName,
            enabled: fields.enabled ?? current.enabled,
            sortOrder: fields.sortOrder ?? current.sortOrder,
            updatedAt: now,
          })
          .where(eq(managedAppsBuiltin.id, appId))
          .returning();
        await bumpAllFamiliesEpoch(tx, now);
        const row = updateRows[0];
        if (!row) fail(404, "NOT_FOUND", "受管应用不存在");
        return row;
      });
      return { status: 200, body: managedAppDto(updated) };
    });
  });

  app.delete("/api/admin/managed-apps/:appId", async (c) => {
    const now = getNow(c);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: "admin", key, body: {}, required: true },
      async () => {
        await db.transaction(async (tx) => {
          const rows = await tx
            .delete(managedAppsBuiltin)
            .where(eq(managedAppsBuiltin.id, c.req.param("appId")))
            .returning({ id: managedAppsBuiltin.id });
          if (rows.length === 0) fail(404, "NOT_FOUND", "受管应用不存在");
          await bumpAllFamiliesEpoch(tx, now);
        });
        return { status: 204, body: null };
      },
    );
  });
}
