CREATE TABLE "pms_reservation_tags" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reservation_id" text NOT NULL,
	"tag_id" text NOT NULL,
	CONSTRAINT "pms_reservation_tags_org_link_key" UNIQUE("org_id","reservation_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "pms_tags" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "pms_tags_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
ALTER TABLE "pms_reservation_tags" ADD CONSTRAINT "pms_reservation_tags_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservation_tags" ADD CONSTRAINT "pms_reservation_tags_tag_fk" FOREIGN KEY ("org_id","tag_id") REFERENCES "public"."pms_tags"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_tags_org_name_key" ON "pms_tags" USING btree ("org_id",lower("name"));
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_tags');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_reservation_tags');
