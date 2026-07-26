CREATE TABLE "cached_payloads" (
	"id" serial PRIMARY KEY NOT NULL,
	"symbol" varchar(32) NOT NULL,
	"source" varchar(32) NOT NULL,
	"payload_type" varchar(32) NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "uq_symbol_payload_type" UNIQUE("symbol","payload_type")
);
