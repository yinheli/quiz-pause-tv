import type {
  AgeTier,
  LockReason,
  MembershipPlan,
  Mode,
  OptionStyle,
  QuestionLevel,
  QuizAnswerResponse,
} from "@quiz-pause/shared";
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const parents = pgTable(
  "parents",
  {
    id: text("id").primaryKey(),
    devUserId: text("dev_user_id").unique(),
    wxOpenid: text("wx_openid").unique(),
    displayName: text("display_name").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    check(
      "parents_identity_check",
      sql`${table.devUserId} is not null or ${table.wxOpenid} is not null`,
    ),
  ],
);

export const parentSessions = pgTable(
  "parent_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    parentId: text("parent_id")
      .notNull()
      .references(() => parents.id, { onDelete: "cascade" }),
    createdAt: timestamptz("created_at").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    revokedAt: timestamptz("revoked_at"),
  },
  (table) => [index("parent_sessions_parent_idx").on(table.parentId)],
);

export const families = pgTable(
  "families",
  {
    id: text("id").primaryKey(),
    parentId: text("parent_id")
      .notNull()
      .unique()
      .references(() => parents.id, { onDelete: "cascade" }),
    childNickname: text("child_nickname"),
    ageTier: text("age_tier").$type<AgeTier>().notNull(),
    membershipPlan: text("membership_plan").$type<MembershipPlan>().notNull().default("free"),
    membershipActive: boolean("membership_active").notNull().default(false),
    membershipExpiresAt: timestamptz("membership_expires_at"),
    membershipUpdatedAt: timestamptz("membership_updated_at").notNull(),
    mode: text("mode").$type<Mode>().notNull().default("challenge"),
    storedRules: jsonb("stored_rules").notNull(),
    epoch: integer("epoch").notNull().default(1),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    check("families_age_tier_check", sql`${table.ageTier} in ('3-5', '6-8', '9-10')`),
    check("families_membership_plan_check", sql`${table.membershipPlan} in ('free', 'member')`),
    check("families_mode_check", sql`${table.mode} in ('challenge', 'gentle')`),
  ],
);

export const devices = pgTable(
  "devices",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "cascade" }),
    installationId: text("installation_id").notNull(),
    name: text("name").notNull(),
    model: text("model"),
    androidVersion: text("android_version"),
    appVersion: text("app_version"),
    boundAt: timestamptz("bound_at").notNull(),
    lastSeenAt: timestamptz("last_seen_at"),
    guardStatus: text("guard_status").$type<
      "watching" | "not_watching" | "screen_off" | "screensaver"
    >(),
    unboundAt: timestamptz("unbound_at"),
    tokenHash: text("token_hash").unique(),
    appliedEpoch: integer("applied_epoch"),
    bypassRevision: integer("bypass_revision").notNull().default(0),
    strictLockEnabled: boolean("strict_lock_enabled").notNull().default(false),
    forceLockActive: boolean("force_lock_active").notNull().default(false),
    forceLockId: text("force_lock_id"),
    forceLockStartedAt: timestamptz("force_lock_started_at"),
    forceLockRevision: integer("force_lock_revision").notNull().default(0),
    createdAt: timestamptz("created_at").notNull(),
    boundSeq: bigserial("bound_seq", { mode: "number" }).notNull(),
  },
  (table) => [
    index("devices_family_idx").on(table.familyId),
    index("devices_token_hash_idx").on(table.tokenHash),
    index("devices_bound_seq_idx").on(table.boundSeq),
    check(
      "devices_guard_status_check",
      sql`${table.guardStatus} is null or ${table.guardStatus} in ('watching', 'not_watching', 'screen_off', 'screensaver')`,
    ),
  ],
);

export const bindingTickets = pgTable(
  "binding_tickets",
  {
    id: text("id").primaryKey(),
    installationId: text("installation_id").notNull(),
    deviceName: text("device_name").notNull(),
    model: text("model"),
    androidVersion: text("android_version"),
    appVersion: text("app_version"),
    pairCode: text("pair_code").notNull(),
    qrPayload: text("qr_payload").notNull(),
    pollTokenHash: text("poll_token_hash").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    claimedAt: timestamptz("claimed_at"),
    deviceId: text("device_id").references(() => devices.id),
    familyId: text("family_id").references(() => families.id),
    deviceToken: text("device_token"),
    invalidatedAt: timestamptz("invalidated_at"),
  },
  (table) => [
    index("binding_tickets_pair_code_idx").on(table.pairCode),
    index("binding_tickets_poll_hash_idx").on(table.pollTokenHash),
  ],
);

export const managedAppsBuiltin = pgTable("managed_apps_builtin", {
  id: text("id").primaryKey(),
  packageName: text("package_name").notNull().unique(),
  displayName: text("display_name").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamptz("created_at").notNull(),
  updatedAt: timestamptz("updated_at").notNull(),
});

export const familyManagedApps = pgTable(
  "family_managed_apps",
  {
    familyId: text("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "cascade" }),
    packageName: text("package_name").notNull(),
    displayName: text("display_name").notNull(),
    sortOrder: integer("sort_order").notNull(),
  },
  (table) => [primaryKey({ columns: [table.familyId, table.packageName] })],
);

export const quizQuestions = pgTable(
  "quiz_questions",
  {
    id: text("id").primaryKey(),
    tier: text("tier").$type<AgeTier>().notNull(),
    level: text("level").$type<QuestionLevel>().notNull(),
    prompt: text("prompt").notNull(),
    optionStyle: text("option_style").$type<OptionStyle>().notNull(),
    options: jsonb("options").notNull(),
    explain: text("explain").notNull(),
    visual: jsonb("visual"),
    audio: jsonb("audio"),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    index("quiz_questions_tier_level_idx").on(table.tier, table.level),
    check("quiz_questions_tier_check", sql`${table.tier} in ('3-5', '6-8', '9-10')`),
    check("quiz_questions_level_check", sql`${table.level} in ('normal', 'easy')`),
    check(
      "quiz_questions_option_style_check",
      sql`${table.optionStyle} in ('icons', 'numeric', 'text')`,
    ),
  ],
);

export const deviceDailyLedgers = pgTable(
  "device_daily_ledgers",
  {
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    watchedSeconds: integer("watched_seconds").notNull().default(0),
    parentSeconds: integer("parent_seconds").notNull().default(0),
    k: integer("k").notNull().default(0),
    continuousSeconds: integer("continuous_seconds").notNull().default(0),
    wrongStreak: integer("wrong_streak").notNull().default(0),
    gateOpen: boolean("gate_open").notNull().default(false),
    gateSuspended: boolean("gate_suspended").notNull().default(false),
    restActive: boolean("rest_active").notNull().default(false),
    restEndsAt: timestamptz("rest_ends_at"),
    locked: boolean("locked").notNull().default(false),
    lockReason: text("lock_reason").$type<LockReason>(),
    gateTriggers: integer("gate_triggers").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    correctAnswers: integer("correct_answers").notNull().default(0),
    firstTryCorrect: integer("first_try_correct").notNull().default(0),
    rewardMinutes: integer("reward_minutes").notNull().default(0),
    reminderCount: integer("reminder_count").notNull().default(0),
    lockEvents: integer("lock_events").notNull().default(0),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.day] }),
    check(
      "device_daily_ledgers_lock_reason_check",
      sql`${table.lockReason} in ('hardcap', 'bypass')`,
    ),
  ],
);

export const deviceUsage = pgTable(
  "device_usage",
  {
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    usageId: text("usage_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    kind: text("kind").$type<"child" | "parent">().notNull(),
    seconds: integer("seconds").notNull(),
    sessionId: text("session_id"),
    receivedAt: timestamptz("received_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.usageId] }),
    index("device_usage_device_day_idx").on(table.deviceId, table.day),
    check("device_usage_kind_check", sql`${table.kind} in ('child', 'parent')`),
    check("device_usage_seconds_check", sql`${table.seconds} >= 0`),
  ],
);

export const deviceEvents = pgTable(
  "device_events",
  {
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    clientEventId: text("client_event_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    type: text("type").notNull(),
    occurredAt: timestamptz("occurred_at").notNull(),
    data: jsonb("data").notNull(),
    receivedAt: timestamptz("received_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.clientEventId] }),
    index("device_events_device_day_idx").on(table.deviceId, table.day),
  ],
);

export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    seq: bigserial("seq", { mode: "number" }).notNull(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    attemptId: text("attempt_id").notNull(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    gateId: text("gate_id").notNull(),
    questionId: text("question_id").notNull(),
    optionIndex: integer("option_index").notNull(),
    correct: boolean("correct").notNull(),
    wrongStreakAfter: integer("wrong_streak_after"),
    easyNext: boolean("easy_next"),
    source: text("source").$type<"online" | "event">().notNull(),
    rewardGainMinutes: integer("reward_gain_minutes"),
    rewardTruncated: boolean("reward_truncated"),
    rewardAllowedMinutes: integer("reward_allowed_minutes"),
    rewardRemainingSeconds: integer("reward_remaining_seconds"),
    rewardKAfter: integer("reward_k_after"),
    requestHash: text("request_hash"),
    responseJson: jsonb("response_json").$type<QuizAnswerResponse>(),
    occurredAt: timestamptz("occurred_at").notNull(),
    receivedAt: timestamptz("received_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.attemptId] }),
    index("quiz_attempts_device_day_idx").on(table.deviceId, table.day),
    check("quiz_attempts_source_check", sql`${table.source} in ('online', 'event')`),
  ],
);

export const unlocks = pgTable(
  "unlocks",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "cascade" }),
    status: text("status").$type<"active" | "expired" | "ended">().notNull(),
    minutes: integer("minutes").notNull(),
    startedAt: timestamptz("started_at").notNull(),
    endsAt: timestamptz("ends_at").notNull(),
    endedAt: timestamptz("ended_at"),
    endedEarly: boolean("ended_early").notNull().default(false),
    createdByParentId: text("created_by_parent_id")
      .notNull()
      .references(() => parents.id),
    extensionCount: integer("extension_count").notNull().default(0),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    index("unlocks_device_idx").on(table.deviceId),
    index("unlocks_family_idx").on(table.familyId),
    check("unlocks_status_check", sql`${table.status} in ('active', 'expired', 'ended')`),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    identity: text("identity").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code"),
    responseBody: jsonb("response_body"),
    createdAt: timestamptz("created_at").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.identity, table.method, table.path, table.key] })],
);
