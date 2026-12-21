ALTER TABLE "devices" ADD COLUMN "strict_lock_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "force_lock_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "force_lock_id" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "force_lock_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "force_lock_revision" integer DEFAULT 0 NOT NULL;