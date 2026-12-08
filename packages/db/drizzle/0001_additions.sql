ALTER TABLE "bets" ADD COLUMN "tick_usd" numeric;--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "canary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "attest_message" text;--> statement-breakpoint
CREATE INDEX "bet_events_bet_id_idx" ON "bet_events" USING btree ("bet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bet_events_bet_type_sig_uq" ON "bet_events" USING btree ("bet_id","type","sig") WHERE "bet_events"."sig" is not null;--> statement-breakpoint
CREATE INDEX "bets_wallet_idx" ON "bets" USING btree ("wallet");--> statement-breakpoint
CREATE INDEX "bets_status_idx" ON "bets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "bets_opened_at_idx" ON "bets" USING btree ("opened_at");--> statement-breakpoint
CREATE INDEX "events_name_at_idx" ON "events" USING btree ("name","at");--> statement-breakpoint
CREATE INDEX "quotes_expires_at_idx" ON "quotes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "shares_bet_id_uq" ON "shares" USING btree ("bet_id");