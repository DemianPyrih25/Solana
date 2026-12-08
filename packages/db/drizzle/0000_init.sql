CREATE TYPE "public"."bet_direction" AS ENUM('up_first', 'down_first');--> statement-breakpoint
CREATE TYPE "public"."bet_status" AS ENUM('QUOTED', 'PENDING', 'PENDING_UNKNOWN', 'FAILED_OPEN', 'OPEN', 'NEAR_TARGET', 'NEAR_STOP', 'TRIGGER_STUCK', 'LIQ_RISK', 'LONG_OPEN', 'WON', 'LOST_STOP', 'LOST_LIQUIDATED', 'CASHED_OUT', 'CLOSED_EXTERNALLY', 'CLOSED_BY_EXCHANGE', 'MARKET_HALTED', 'ERROR_REVERSED');--> statement-breakpoint
CREATE TYPE "public"."registered_via" AS ENUM('flight', 'api', 'preexisting');--> statement-breakpoint
CREATE TYPE "public"."submit_mode" AS ENUM('server', 'wallet');--> statement-breakpoint
CREATE TABLE "alerts_sent" (
	"bet_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alerts_sent_bet_id_kind_pk" PRIMARY KEY("bet_id","kind")
);
--> statement-breakpoint
CREATE TABLE "bet_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"bet_id" uuid NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb,
	"sig" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"wallet" text NOT NULL,
	"symbol" text NOT NULL,
	"direction" "bet_direction" NOT NULL,
	"upper_ticks" bigint NOT NULL,
	"lower_ticks" bigint NOT NULL,
	"stake_native" bigint NOT NULL,
	"lots" bigint NOT NULL,
	"entry_price" numeric,
	"notional" double precision,
	"p_entry" double precision,
	"quote_id" text,
	"open_sig" text,
	"submit_mode" "submit_mode",
	"subaccount_index" integer,
	"phoenix_position_id" text,
	"status" "bet_status" DEFAULT 'QUOTED' NOT NULL,
	"close_reason" text,
	"close_sig" text,
	"returned_native" bigint,
	"net_pnl" numeric,
	"fees" numeric,
	"funding" numeric,
	"builder_fee_est" numeric,
	"setup_rent_lamports" bigint,
	"is_canary" boolean DEFAULT false NOT NULL,
	"opened_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	CONSTRAINT "bets_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "builder_fees" (
	"day" date PRIMARY KEY NOT NULL,
	"direct_usdc" numeric,
	"pending_usdc" numeric,
	"claimed_sig" text
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wallet" text,
	"session" text,
	"name" text NOT NULL,
	"props" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "markets" (
	"symbol" text PRIMARY KEY NOT NULL,
	"tick_usd" numeric NOT NULL,
	"lot_size" numeric NOT NULL,
	"max_lev" double precision NOT NULL,
	"maint_factor" double precision NOT NULL,
	"taker_fee" double precision NOT NULL,
	"tier1_max_lots" bigint NOT NULL,
	"oi_cap_lots" bigint NOT NULL,
	"isolated_only" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"sigma_day" double precision,
	"funding_day" double precision,
	"funding_7d_max" double precision,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops_incidents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"bet_id" uuid,
	"detail" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" text PRIMARY KEY NOT NULL,
	"wallet" text,
	"symbol" text NOT NULL,
	"direction" "bet_direction" NOT NULL,
	"upper_ticks" bigint NOT NULL,
	"lower_ticks" bigint NOT NULL,
	"stake_native" bigint NOT NULL,
	"mark" double precision NOT NULL,
	"p" double precision NOT NULL,
	"lots" bigint NOT NULL,
	"notional" double precision NOT NULL,
	"r_win" double precision NOT NULL,
	"r_win_min" double precision NOT NULL,
	"r_lose" double precision NOT NULL,
	"cost" double precision NOT NULL,
	"liq_est" double precision NOT NULL,
	"liq_stress" double precision NOT NULL,
	"sl_exec_ticks" bigint NOT NULL,
	"params" jsonb,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shares" (
	"code" text PRIMARY KEY NOT NULL,
	"bet_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opens" integer DEFAULT 0 NOT NULL,
	"takes" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trader_accounts" (
	"wallet" text PRIMARY KEY NOT NULL,
	"registered_via" "registered_via" NOT NULL,
	"onboard_sig" text,
	"rent_paid_lamports" bigint,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"wallet" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attested_at" timestamp with time zone,
	"attest_version" text,
	"attest_sig" text,
	"ip_country" text,
	"hide_from_feed" boolean DEFAULT false NOT NULL,
	"world_id_nullifier" text,
	"rg_limits" jsonb,
	"self_excluded_until" timestamp with time zone,
	"sanctions_checked_at" timestamp with time zone,
	CONSTRAINT "users_world_id_nullifier_unique" UNIQUE("world_id_nullifier")
);
--> statement-breakpoint
ALTER TABLE "alerts_sent" ADD CONSTRAINT "alerts_sent_bet_id_bets_id_fk" FOREIGN KEY ("bet_id") REFERENCES "public"."bets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bet_events" ADD CONSTRAINT "bet_events_bet_id_bets_id_fk" FOREIGN KEY ("bet_id") REFERENCES "public"."bets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_incidents" ADD CONSTRAINT "ops_incidents_bet_id_bets_id_fk" FOREIGN KEY ("bet_id") REFERENCES "public"."bets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_bet_id_bets_id_fk" FOREIGN KEY ("bet_id") REFERENCES "public"."bets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trader_accounts" ADD CONSTRAINT "trader_accounts_wallet_users_wallet_fk" FOREIGN KEY ("wallet") REFERENCES "public"."users"("wallet") ON DELETE no action ON UPDATE no action;