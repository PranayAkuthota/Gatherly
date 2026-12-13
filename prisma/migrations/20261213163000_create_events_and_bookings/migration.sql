-- CreateEnum
CREATE TYPE "booking_status" AS ENUM ('CONFIRMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(64) NOT NULL,
    "code_key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "venue" VARCHAR(200) NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "description" TEXT,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "price_paise" BIGINT NOT NULL,
    "seats_total" INTEGER NOT NULL,
    "seats_available" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_paise" BIGINT NOT NULL,
    "total_price_paise" BIGINT NOT NULL,
    "event_name" VARCHAR(150) NOT NULL,
    "event_venue" VARCHAR(200) NOT NULL,
    "event_starts_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "booking_status" NOT NULL DEFAULT 'CONFIRMED',
    "booked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(6),

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "events_code_key_key" ON "events"("code_key");

-- CreateIndex
CREATE INDEX "events_starts_at_idx" ON "events"("starts_at");

-- CreateIndex
CREATE INDEX "events_category_starts_at_idx" ON "events"("category", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_user_id_booked_at_idx" ON "bookings"("user_id", "booked_at");

-- CreateIndex
CREATE INDEX "bookings_event_id_status_idx" ON "bookings"("event_id", "status");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Database-level CHECK constraints for events and bookings.
ALTER TABLE "events" ADD CONSTRAINT "events_code_key_normalized_check" CHECK ("code_key" = lower("code_key") AND char_length("code_key") BETWEEN 1 AND 64);
ALTER TABLE "events" ADD CONSTRAINT "events_code_nonempty_check" CHECK (char_length(btrim("code")) BETWEEN 1 AND 64);
ALTER TABLE "events" ADD CONSTRAINT "events_name_nonempty_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 150);
ALTER TABLE "events" ADD CONSTRAINT "events_venue_nonempty_check" CHECK (char_length(btrim("venue")) BETWEEN 1 AND 200);
ALTER TABLE "events" ADD CONSTRAINT "events_category_nonempty_check" CHECK (char_length(btrim("category")) BETWEEN 1 AND 64);
ALTER TABLE "events" ADD CONSTRAINT "events_price_paise_range_check" CHECK ("price_paise" >= 0 AND "price_paise" <= 100000000);
ALTER TABLE "events" ADD CONSTRAINT "events_seats_total_positive_check" CHECK ("seats_total" >= 1);
ALTER TABLE "events" ADD CONSTRAINT "events_seats_available_bounds_check" CHECK ("seats_available" >= 0 AND "seats_available" <= "seats_total");

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_quantity_positive_check" CHECK ("quantity" >= 1);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_unit_price_nonnegative_check" CHECK ("unit_price_paise" >= 0);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_total_price_consistency_check" CHECK ("total_price_paise" = "unit_price_paise" * "quantity");
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancelled_at_consistency_check" CHECK (("status" = 'CONFIRMED' AND "cancelled_at" IS NULL) OR ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL));
