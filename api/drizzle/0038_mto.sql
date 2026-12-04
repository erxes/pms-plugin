CREATE TABLE "pms_mto_links" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"secret_id" text NOT NULL,
	"member_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"last_pushed_at" timestamp with time zone,
	"last_hash" text,
	"last_error" text,
	"connected_by" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pms_mto_links_org_key" ON "pms_mto_links" USING btree ("org_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_mto_links');
