CREATE TABLE "pms_role_cutovers" (
	"org_id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_role_imports" (
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pms_role_imports_pkey" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "pms_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"preset_key" text,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"permissions" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "pms_roles_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_staff" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"role_id" text,
	"property_id" text,
	CONSTRAINT "pms_staff_org_user_property_key" UNIQUE NULLS NOT DISTINCT("org_id","user_id","property_id")
);
--> statement-breakpoint
CREATE TABLE "pms_staff_outlets" (
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"outlet_id" text NOT NULL,
	CONSTRAINT "pms_staff_outlets_pkey" PRIMARY KEY("org_id","user_id","outlet_id")
);
--> statement-breakpoint
ALTER TABLE "pms_staff" ADD CONSTRAINT "pms_staff_role_fk" FOREIGN KEY ("org_id","role_id") REFERENCES "public"."pms_roles"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_staff" ADD CONSTRAINT "pms_staff_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_staff_outlets" ADD CONSTRAINT "pms_staff_outlets_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_roles_org_preset_key" ON "pms_roles" USING btree ("org_id","preset_key");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_roles');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_staff');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_staff_outlets');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_role_cutovers');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_role_imports');--> statement-breakpoint
ALTER TABLE "pms_staff" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_role_cutovers" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_member_properties" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A member's property moves to their staff row. Its role is built from their token's pms.*
-- permissions on their first signed-in request (api/src/modules/access/services/legacy.ts).
INSERT INTO "pms_staff" ("id", "org_id", "user_id", "property_id")
SELECT gen_random_uuid()::text, "org_id", "user_id", "property_id" FROM "pms_member_properties";--> statement-breakpoint
-- Organisations already using PMS: members core made before now keep the rights their core role gave.
INSERT INTO "pms_role_cutovers" ("org_id")
SELECT DISTINCT "org_id" FROM "pms_properties";--> statement-breakpoint
ALTER TABLE "pms_staff" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_role_cutovers" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "pms_member_properties" CASCADE;
