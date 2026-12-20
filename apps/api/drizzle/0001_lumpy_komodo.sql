ALTER TABLE "parents" ALTER COLUMN "dev_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "parents" ADD COLUMN "wx_openid" text;--> statement-breakpoint
ALTER TABLE "parents" ADD CONSTRAINT "parents_wx_openid_unique" UNIQUE("wx_openid");--> statement-breakpoint
ALTER TABLE "parents" ADD CONSTRAINT "parents_identity_check" CHECK ("parents"."dev_user_id" is not null or "parents"."wx_openid" is not null);