CREATE TABLE "pms_bank_credits" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bank_code" text NOT NULL,
	"account_number" text NOT NULL,
	"transaction_id" text NOT NULL,
	"folio_id" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pms_bank_credits_org_credit_key" ON "pms_bank_credits" USING btree ("org_id","bank_code","account_number","transaction_id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_bank_credits');
