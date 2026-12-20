import { validateQuestion } from "@quiz-pause/quiz-bank";
import {
  AGE_TIERS,
  type AgeTier,
  type MembershipPlan,
  type OptionStyle,
  type QuestionLevel,
} from "@quiz-pause/shared";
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
import { type QuestionRow, questionAdminDto } from "../questions";
import { toDate, toIso } from "../time";
import { isNonEmptyString, isRecord, randomId } from "../util";

const PACKAGE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

interface AdminFamilyRow extends FamilyRow {
  parent_display_name: string;
}

interface AdminDeviceRow extends DeviceRow {
  family_child_nickname: string | null;
}

interface ManagedAppRow {
  id: string;
  package_name: string;
  display_name: string;
  enabled: boolean;
  sort_order: number;
  created_at: Date | string;
  updated_at: Date | string;
}

function managedAppDto(row: ManagedAppRow) {
  return {
    id: row.id,
    packageName: row.package_name,
    displayName: row.display_name,
    enabled: row.enabled,
    sortOrder: row.sort_order,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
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

export function registerAdminRoutes(app: Hono<AppEnv>, sql: Db): void {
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
    const rows = await sql<QuestionRow[]>`
      SELECT * FROM quiz_questions ORDER BY id ASC
    `;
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
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body, required: true },
      async () => {
        const existing = await sql<QuestionRow[]>`SELECT id FROM quiz_questions WHERE id = ${id}`;
        if (existing.length > 0) fail(409, "CONFLICT", "题目 ID 已存在");
        const rows = await sql<QuestionRow[]>`
          INSERT INTO quiz_questions
            (id, tier, level, prompt, option_style, options, explain, visual, audio, created_at, updated_at)
          VALUES
            (${id}, ${normalized.tier}, ${normalized.level}, ${normalized.prompt},
             ${normalized.optionStyle}, ${JSON.stringify(normalized.options)}::jsonb,
             ${normalized.explain}, ${JSON.stringify(normalized.visual)}::jsonb,
             ${JSON.stringify(normalized.audio)}::jsonb, ${now}, ${now})
          RETURNING *
        `;
        const row = rows[0];
        if (!row) throw new Error("question insert failed");
        return {
          status: 201,
          body: { question: questionAdminDto(row), serverTime: now.toISOString() },
        };
      },
    );
  });

  app.get("/api/admin/questions/:id", async (c) => {
    const now = getNow(c);
    const rows = await sql<QuestionRow[]>`
      SELECT * FROM quiz_questions WHERE id = ${c.req.param("id")}
    `;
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
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body, required: true },
      async () => {
        const rows = await sql<QuestionRow[]>`
          UPDATE quiz_questions
          SET tier = ${normalized.tier},
              level = ${normalized.level},
              prompt = ${normalized.prompt},
              option_style = ${normalized.optionStyle},
              options = ${JSON.stringify(normalized.options)}::jsonb,
              explain = ${normalized.explain},
              visual = ${JSON.stringify(normalized.visual)}::jsonb,
              audio = ${JSON.stringify(normalized.audio)}::jsonb,
              updated_at = ${now}
          WHERE id = ${id}
          RETURNING *
        `;
        const row = rows[0];
        if (!row) fail(404, "NOT_FOUND", "题目不存在");
        return {
          status: 200,
          body: { question: questionAdminDto(row), serverTime: now.toISOString() },
        };
      },
    );
  });

  app.delete("/api/admin/questions/:id", async (c) => {
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body: {}, required: true },
      async () => {
        const rows = await sql<Array<{ id: string }>>`
          DELETE FROM quiz_questions WHERE id = ${c.req.param("id")} RETURNING id
        `;
        if (rows.length === 0) fail(404, "NOT_FOUND", "题目不存在");
        return { status: 204, body: null };
      },
    );
  });

  app.get("/api/admin/families", async (c) => {
    const now = getNow(c);
    const { page, pageSize } = parsePagination(c);
    const query = (c.req.query("query") ?? "").trim();
    await expireAllMemberships(sql, now);
    const allRows = await sql<AdminFamilyRow[]>`
      SELECT f.*, p.display_name AS parent_display_name
      FROM families f
      JOIN parents p ON p.id = f.parent_id
      ORDER BY f.created_at ASC, f.id ASC
    `;
    const filtered = query.length
      ? allRows.filter((row) => {
          const pattern = query.toLowerCase();
          return (
            (row.child_nickname ?? "").toLowerCase().includes(pattern) ||
            row.parent_display_name.toLowerCase().includes(pattern) ||
            row.id.toLowerCase().includes(pattern)
          );
        })
      : allRows;
    const start = (page - 1) * pageSize;
    const items = [];
    for (const row of filtered.slice(start, start + pageSize)) {
      const devices = await loadActiveDevices(sql, row.id);
      const onlineDeviceCount = devices.filter((device) => deviceIsOnline(device, now)).length;
      items.push({
        id: row.id,
        childNickname: row.child_nickname,
        ageTier: row.age_tier,
        membership: membershipDto(row),
        epoch: row.epoch,
        createdAt: toIso(row.created_at),
        deviceCount: devices.length,
        onlineDeviceCount,
        parentId: row.parent_id,
        parentDisplayName: row.parent_display_name,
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
    const family = await loadFamilyById(sql, c.req.param("familyId"), now);
    if (!family) fail(404, "NOT_FOUND", "家庭不存在");
    const parent = await loadParent(sql, family.parent_id);
    if (!parent) fail(404, "NOT_FOUND", "家庭不存在");
    await expireAllUnlocks(sql, now);
    return headerJson(c, {
      family: await buildFamilyDto(sql, family, now),
      rules: rulesDto(family),
      parent: parentDto(parent),
      managedApps: await buildManagedAppsDto(sql, family),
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
    await expireAllMemberships(sql, now);
    await expireAllUnlocks(sql, now);
    const allRows = await sql<AdminDeviceRow[]>`
      SELECT d.*, f.child_nickname AS family_child_nickname
      FROM devices d
      JOIN families f ON f.id = d.family_id
      WHERE d.unbound_at IS NULL
      ORDER BY d.bound_at ASC, d.bound_seq ASC
    `;
    const filtered = allRows.filter((row) => {
      if (familyId && row.family_id !== familyId) return false;
      if (onlineParam === "true" && !deviceIsOnline(row, now)) return false;
      if (onlineParam === "false" && deviceIsOnline(row, now)) return false;
      return true;
    });
    const start = (page - 1) * pageSize;
    const familyCache = new Map<string, FamilyRow>();
    const devicesCache = new Map<string, DeviceRow[]>();
    const items = [];
    for (const row of filtered.slice(start, start + pageSize)) {
      let family: FamilyRow | null = familyCache.get(row.family_id) ?? null;
      if (!family) {
        family = await loadFamilyById(sql, row.family_id, now);
        if (!family) continue;
        familyCache.set(row.family_id, family);
      }
      let siblings = devicesCache.get(row.family_id);
      if (!siblings) {
        siblings = await loadActiveDevices(sql, row.family_id);
        devicesCache.set(row.family_id, siblings);
      }
      const summary = await buildDeviceSummary(sql, row, family, siblings, now);
      items.push({
        ...summary,
        familyId: row.family_id,
        familyChildNickname: row.family_child_nickname,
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
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body, required: true },
      async () => {
        const updated = await sql.begin(async (tx) => {
          const rows = await tx<FamilyRow[]>`
            SELECT * FROM families WHERE id = ${familyId} FOR UPDATE
          `;
          const family = rows[0];
          if (!family) fail(404, "NOT_FOUND", "家庭不存在");
          const oldEffectiveActive =
            family.membership_plan === "member" &&
            family.membership_active &&
            (family.membership_expires_at === null ||
              toDate(family.membership_expires_at).getTime() > now.getTime());
          const newActive =
            plan === "member" && (expiresAt === null || expiresAt.getTime() > now.getTime());
          const changed =
            oldEffectiveActive !== newActive || family.membership_active !== newActive;
          const updateRows = await tx<FamilyRow[]>`
            UPDATE families
            SET membership_plan = ${plan as MembershipPlan},
                membership_active = ${newActive},
                membership_expires_at = ${expiresAt},
                membership_updated_at = ${now},
                epoch = epoch + ${changed ? 1 : 0},
                updated_at = ${now}
            WHERE id = ${familyId}
            RETURNING *
          `;
          const result = updateRows[0];
          if (!result) fail(404, "NOT_FOUND", "家庭不存在");
          return result;
        });
        return {
          status: 200,
          body: {
            family: await buildFamilyDto(sql, updated, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.get("/api/admin/managed-apps", async (c) => {
    const rows = await sql<ManagedAppRow[]>`
      SELECT * FROM managed_apps_builtin
      ORDER BY sort_order ASC, id ASC
    `;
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
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body, required: true },
      async () => {
        const id = randomId("app");
        const inserted = await sql.begin(async (tx) => {
          const existing = await tx<Array<{ id: string }>>`
            SELECT id FROM managed_apps_builtin WHERE package_name = ${packageName}
          `;
          if (existing.length > 0) fail(409, "CONFLICT", "该受管应用包名已存在");
          const rows = await tx<ManagedAppRow[]>`
            INSERT INTO managed_apps_builtin
              (id, package_name, display_name, enabled, sort_order, created_at, updated_at)
            VALUES
              (${id}, ${packageName}, ${displayName}, ${enabled}, ${sortOrder}, ${now}, ${now})
            RETURNING *
          `;
          await bumpAllFamiliesEpoch(tx, now);
          const row = rows[0];
          if (!row) throw new Error("managed app insert failed");
          return row;
        });
        return { status: 201, body: managedAppDto(inserted) };
      },
    );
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
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body, required: true },
      async () => {
        const updated = await sql.begin(async (tx) => {
          const rows = await tx<ManagedAppRow[]>`
            SELECT * FROM managed_apps_builtin WHERE id = ${appId} FOR UPDATE
          `;
          const current = rows[0];
          if (!current) fail(404, "NOT_FOUND", "受管应用不存在");
          if (fields.packageName !== undefined && fields.packageName !== current.package_name) {
            const existing = await tx<Array<{ id: string }>>`
              SELECT id FROM managed_apps_builtin
              WHERE package_name = ${fields.packageName} AND id <> ${appId}
            `;
            if (existing.length > 0) fail(409, "CONFLICT", "该受管应用包名已存在");
          }
          const updateRows = await tx<ManagedAppRow[]>`
            UPDATE managed_apps_builtin
            SET package_name = ${fields.packageName ?? current.package_name},
                display_name = ${fields.displayName ?? current.display_name},
                enabled = ${fields.enabled ?? current.enabled},
                sort_order = ${fields.sortOrder ?? current.sort_order},
                updated_at = ${now}
            WHERE id = ${appId}
            RETURNING *
          `;
          await bumpAllFamiliesEpoch(tx, now);
          const row = updateRows[0];
          if (!row) fail(404, "NOT_FOUND", "受管应用不存在");
          return row;
        });
        return { status: 200, body: managedAppDto(updated) };
      },
    );
  });

  app.delete("/api/admin/managed-apps/:appId", async (c) => {
    const now = getNow(c);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: "admin", key, body: {}, required: true },
      async () => {
        await sql.begin(async (tx) => {
          const rows = await tx<Array<{ id: string }>>`
            DELETE FROM managed_apps_builtin WHERE id = ${c.req.param("appId")} RETURNING id
          `;
          if (rows.length === 0) fail(404, "NOT_FOUND", "受管应用不存在");
          await bumpAllFamiliesEpoch(tx, now);
        });
        return { status: 204, body: null };
      },
    );
  });
}
