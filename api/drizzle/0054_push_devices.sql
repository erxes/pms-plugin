CREATE TABLE "pms_push_devices" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"platform" text NOT NULL,
	"locale" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pms_push_devices_org_token_key" ON "pms_push_devices" USING btree ("org_id","token");--> statement-breakpoint
CREATE INDEX "pms_push_devices_org_user_idx" ON "pms_push_devices" USING btree ("org_id","user_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_push_devices');
