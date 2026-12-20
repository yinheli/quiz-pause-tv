CREATE TABLE "binding_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"installation_id" text NOT NULL,
	"device_name" text NOT NULL,
	"model" text,
	"android_version" text,
	"app_version" text,
	"pair_code" text NOT NULL,
	"qr_payload" text NOT NULL,
	"poll_token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	"device_id" text,
	"family_id" text,
	"device_token" text,
	"invalidated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "device_daily_ledgers" (
	"device_id" text NOT NULL,
	"day" date NOT NULL,
	"watched_seconds" integer DEFAULT 0 NOT NULL,
	"parent_seconds" integer DEFAULT 0 NOT NULL,
	"k" integer DEFAULT 0 NOT NULL,
	"continuous_seconds" integer DEFAULT 0 NOT NULL,
	"wrong_streak" integer DEFAULT 0 NOT NULL,
	"gate_open" boolean DEFAULT false NOT NULL,
	"gate_suspended" boolean DEFAULT false NOT NULL,
	"rest_active" boolean DEFAULT false NOT NULL,
	"rest_ends_at" timestamp with time zone,
	"locked" boolean DEFAULT false NOT NULL,
	"lock_reason" text,
	"gate_triggers" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"correct_answers" integer DEFAULT 0 NOT NULL,
	"first_try_correct" integer DEFAULT 0 NOT NULL,
	"reward_minutes" integer DEFAULT 0 NOT NULL,
	"reminder_count" integer DEFAULT 0 NOT NULL,
	"lock_events" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "device_daily_ledgers_device_id_day_pk" PRIMARY KEY("device_id","day"),
	CONSTRAINT "device_daily_ledgers_lock_reason_check" CHECK ("device_daily_ledgers"."lock_reason" in ('hardcap', 'bypass'))
);
--> statement-breakpoint
CREATE TABLE "device_events" (
	"device_id" text NOT NULL,
	"client_event_id" text NOT NULL,
	"day" date NOT NULL,
	"type" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"data" jsonb NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "device_events_device_id_client_event_id_pk" PRIMARY KEY("device_id","client_event_id")
);
--> statement-breakpoint
CREATE TABLE "device_usage" (
	"device_id" text NOT NULL,
	"usage_id" text NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"seconds" integer NOT NULL,
	"session_id" text,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "device_usage_device_id_usage_id_pk" PRIMARY KEY("device_id","usage_id"),
	CONSTRAINT "device_usage_kind_check" CHECK ("device_usage"."kind" in ('child', 'parent')),
	CONSTRAINT "device_usage_seconds_check" CHECK ("device_usage"."seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" text PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"installation_id" text NOT NULL,
	"name" text NOT NULL,
	"model" text,
	"android_version" text,
	"app_version" text,
	"bound_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone,
	"unbound_at" timestamp with time zone,
	"token_hash" text,
	"applied_epoch" integer,
	"bypass_revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"bound_seq" bigserial NOT NULL,
	CONSTRAINT "devices_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "families" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_id" text NOT NULL,
	"child_nickname" text,
	"age_tier" text NOT NULL,
	"membership_plan" text DEFAULT 'free' NOT NULL,
	"membership_active" boolean DEFAULT false NOT NULL,
	"membership_expires_at" timestamp with time zone,
	"membership_updated_at" timestamp with time zone NOT NULL,
	"mode" text DEFAULT 'challenge' NOT NULL,
	"stored_rules" jsonb NOT NULL,
	"epoch" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "families_parent_id_unique" UNIQUE("parent_id"),
	CONSTRAINT "families_age_tier_check" CHECK ("families"."age_tier" in ('3-5', '6-8', '9-10')),
	CONSTRAINT "families_membership_plan_check" CHECK ("families"."membership_plan" in ('free', 'member')),
	CONSTRAINT "families_mode_check" CHECK ("families"."mode" in ('challenge', 'gentle'))
);
--> statement-breakpoint
CREATE TABLE "family_managed_apps" (
	"family_id" text NOT NULL,
	"package_name" text NOT NULL,
	"display_name" text NOT NULL,
	"sort_order" integer NOT NULL,
	CONSTRAINT "family_managed_apps_family_id_package_name_pk" PRIMARY KEY("family_id","package_name")
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"identity" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_identity_method_path_key_pk" PRIMARY KEY("identity","method","path","key")
);
--> statement-breakpoint
CREATE TABLE "managed_apps_builtin" (
	"id" text PRIMARY KEY NOT NULL,
	"package_name" text NOT NULL,
	"display_name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "managed_apps_builtin_package_name_unique" UNIQUE("package_name")
);
--> statement-breakpoint
CREATE TABLE "parent_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"parent_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "parents" (
	"id" text PRIMARY KEY NOT NULL,
	"dev_user_id" text NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "parents_dev_user_id_unique" UNIQUE("dev_user_id")
);
--> statement-breakpoint
CREATE TABLE "quiz_attempts" (
	"seq" bigserial NOT NULL,
	"device_id" text NOT NULL,
	"attempt_id" text NOT NULL,
	"family_id" text NOT NULL,
	"day" date NOT NULL,
	"gate_id" text NOT NULL,
	"question_id" text NOT NULL,
	"option_index" integer NOT NULL,
	"correct" boolean NOT NULL,
	"wrong_streak_after" integer,
	"easy_next" boolean,
	"source" text NOT NULL,
	"reward_gain_minutes" integer,
	"reward_truncated" boolean,
	"reward_allowed_minutes" integer,
	"reward_remaining_seconds" integer,
	"reward_k_after" integer,
	"request_hash" text,
	"response_json" jsonb,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "quiz_attempts_device_id_attempt_id_pk" PRIMARY KEY("device_id","attempt_id"),
	CONSTRAINT "quiz_attempts_source_check" CHECK ("quiz_attempts"."source" in ('online', 'event'))
);
--> statement-breakpoint
CREATE TABLE "quiz_questions" (
	"id" text PRIMARY KEY NOT NULL,
	"tier" text NOT NULL,
	"level" text NOT NULL,
	"prompt" text NOT NULL,
	"option_style" text NOT NULL,
	"options" jsonb NOT NULL,
	"explain" text NOT NULL,
	"visual" jsonb,
	"audio" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "quiz_questions_tier_check" CHECK ("quiz_questions"."tier" in ('3-5', '6-8', '9-10')),
	CONSTRAINT "quiz_questions_level_check" CHECK ("quiz_questions"."level" in ('normal', 'easy')),
	CONSTRAINT "quiz_questions_option_style_check" CHECK ("quiz_questions"."option_style" in ('icons', 'numeric', 'text'))
);
--> statement-breakpoint
CREATE TABLE "unlocks" (
	"id" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"family_id" text NOT NULL,
	"status" text NOT NULL,
	"minutes" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_early" boolean DEFAULT false NOT NULL,
	"created_by_parent_id" text NOT NULL,
	"extension_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "unlocks_status_check" CHECK ("unlocks"."status" in ('active', 'expired', 'ended'))
);
--> statement-breakpoint
ALTER TABLE "binding_tickets" ADD CONSTRAINT "binding_tickets_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binding_tickets" ADD CONSTRAINT "binding_tickets_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_daily_ledgers" ADD CONSTRAINT "device_daily_ledgers_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_events" ADD CONSTRAINT "device_events_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_usage" ADD CONSTRAINT "device_usage_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "families" ADD CONSTRAINT "families_parent_id_parents_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."parents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_managed_apps" ADD CONSTRAINT "family_managed_apps_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_sessions" ADD CONSTRAINT "parent_sessions_parent_id_parents_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."parents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unlocks" ADD CONSTRAINT "unlocks_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unlocks" ADD CONSTRAINT "unlocks_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unlocks" ADD CONSTRAINT "unlocks_created_by_parent_id_parents_id_fk" FOREIGN KEY ("created_by_parent_id") REFERENCES "public"."parents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "binding_tickets_pair_code_idx" ON "binding_tickets" USING btree ("pair_code");--> statement-breakpoint
CREATE INDEX "binding_tickets_poll_hash_idx" ON "binding_tickets" USING btree ("poll_token_hash");--> statement-breakpoint
CREATE INDEX "device_events_device_day_idx" ON "device_events" USING btree ("device_id","day");--> statement-breakpoint
CREATE INDEX "device_usage_device_day_idx" ON "device_usage" USING btree ("device_id","day");--> statement-breakpoint
CREATE INDEX "devices_family_idx" ON "devices" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "devices_token_hash_idx" ON "devices" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "devices_bound_seq_idx" ON "devices" USING btree ("bound_seq");--> statement-breakpoint
CREATE INDEX "parent_sessions_parent_idx" ON "parent_sessions" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "quiz_attempts_device_day_idx" ON "quiz_attempts" USING btree ("device_id","day");--> statement-breakpoint
CREATE INDEX "quiz_questions_tier_level_idx" ON "quiz_questions" USING btree ("tier","level");--> statement-breakpoint
CREATE INDEX "unlocks_device_idx" ON "unlocks" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "unlocks_family_idx" ON "unlocks" USING btree ("family_id");