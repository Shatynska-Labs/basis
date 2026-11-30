CREATE TABLE "metrics"."metric_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"start" timestamp with time zone NOT NULL,
	"end" timestamp with time zone,
	"start_offset_seconds" integer,
	"end_offset_seconds" integer,
	"value" double precision,
	"payload" jsonb,
	"source" text NOT NULL,
	"source_record_id" text NOT NULL,
	"source_modified_at" timestamp with time zone,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "metric_records_user_id_source_source_record_id_unique" UNIQUE("user_id","source","source_record_id")
);
--> statement-breakpoint
CREATE INDEX "metric_records_user_id_metric_start_index" ON "metrics"."metric_records" USING btree ("user_id","metric","start");