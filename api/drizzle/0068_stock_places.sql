ALTER TABLE "pms_check_lines" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "pms_check_lines" ADD COLUMN "department_id" text;--> statement-breakpoint
ALTER TABLE "pms_folio_items" ADD COLUMN "stock_branch_id" text;--> statement-breakpoint
ALTER TABLE "pms_folio_items" ADD COLUMN "stock_department_id" text;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD COLUMN "department_id" text;--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD COLUMN "department_id" text;