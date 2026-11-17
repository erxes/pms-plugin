DROP INDEX "pms_holds_org_type_idx";--> statement-breakpoint
DROP INDEX "pms_customers_org_created_idx";--> statement-breakpoint
DROP INDEX "pms_folios_org_property_idx";--> statement-breakpoint
DROP INDEX "pms_housekeeping_tasks_org_property_idx";--> statement-breakpoint
DROP INDEX "pms_maintenance_orders_org_property_idx";--> statement-breakpoint
DROP INDEX "pms_properties_org_created_idx";--> statement-breakpoint
DROP INDEX "pms_reservations_org_created_idx";--> statement-breakpoint
CREATE INDEX "pms_folios_org_created_idx" ON "pms_folios" USING btree ("org_id","created_at","id");--> statement-breakpoint
CREATE INDEX "pms_housekeeping_tasks_org_created_idx" ON "pms_housekeeping_tasks" USING btree ("org_id","created_at","id");--> statement-breakpoint
CREATE INDEX "pms_maintenance_orders_org_created_idx" ON "pms_maintenance_orders" USING btree ("org_id","created_at","id");--> statement-breakpoint
CREATE INDEX "pms_holds_org_property_live_idx" ON "pms_holds" USING btree ("org_id","property_id","expires_at") WHERE "pms_holds"."status" = 'active';--> statement-breakpoint
CREATE INDEX "pms_reservations_org_property_keeps_idx" ON "pms_reservations" USING btree ("org_id","property_id","check_out") WHERE "pms_reservations"."status" in ('pending', 'confirmed', 'checked_in');--> statement-breakpoint
CREATE INDEX "pms_reservations_org_property_status_idx" ON "pms_reservations" USING btree ("org_id","property_id","status","check_in");--> statement-breakpoint
CREATE INDEX "pms_customers_org_created_idx" ON "pms_customers" USING btree ("org_id","created_at","customer_id");--> statement-breakpoint
CREATE INDEX "pms_folios_org_property_idx" ON "pms_folios" USING btree ("org_id","property_id","status","created_at");--> statement-breakpoint
CREATE INDEX "pms_housekeeping_tasks_org_property_idx" ON "pms_housekeeping_tasks" USING btree ("org_id","property_id","status","created_at");--> statement-breakpoint
CREATE INDEX "pms_maintenance_orders_org_property_idx" ON "pms_maintenance_orders" USING btree ("org_id","property_id","status","created_at");--> statement-breakpoint
CREATE INDEX "pms_properties_org_created_idx" ON "pms_properties" USING btree ("org_id","created_at","id");--> statement-breakpoint
CREATE INDEX "pms_reservations_org_created_idx" ON "pms_reservations" USING btree ("org_id","created_at","id");