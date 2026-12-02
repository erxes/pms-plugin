ALTER TABLE "pms_reservations" ADD COLUMN "company_id" text;--> statement-breakpoint
CREATE INDEX "pms_reservations_org_company_idx" ON "pms_reservations" USING btree ("org_id","company_id");