CREATE TABLE "pms_approvals" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"kind" text NOT NULL,
	"record_id" text NOT NULL,
	"label" text NOT NULL,
	"amount" bigint NOT NULL,
	"currency" text NOT NULL,
	"action" jsonb NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" text NOT NULL,
	"request_id" text NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "pms_approvals_amount_check" CHECK ("pms_approvals"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "pms_property_settings" ADD COLUMN "approval_limit" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_approvals" ADD CONSTRAINT "pms_approvals_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_approvals_request_key" ON "pms_approvals" USING btree ("org_id","requested_by","request_id");--> statement-breakpoint
CREATE INDEX "pms_approvals_org_property_idx" ON "pms_approvals" USING btree ("org_id","property_id","status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_approvals');
