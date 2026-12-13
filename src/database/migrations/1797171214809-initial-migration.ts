import { MigrationInterface, QueryRunner } from "typeorm";

export class InitialMigration1797171214809 implements MigrationInterface {
    name = 'InitialMigration1797171214809'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "bookings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reference" character varying(32) NOT NULL, "status" character varying(30) NOT NULL, "currency" character(3) NOT NULL, "total_amount" numeric(12,2) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_d7eca65f0a4d442ec4491f2f804" UNIQUE ("reference"), CONSTRAINT "ck_booking_total_nonnegative" CHECK (total_amount >= 0), CONSTRAINT "PK_bee6805982cc1e248e94ce94957" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "idx_bookings_created_at" ON "bookings"  ("created_at") `);
        await queryRunner.query(`CREATE TABLE "events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(200) NOT NULL, "description" text, "starts_at" TIMESTAMP WITH TIME ZONE NOT NULL, "status" character varying(20) NOT NULL DEFAULT 'ACTIVE', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_40731c7151fe4be3116e45ddf73" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "ticket_tiers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "event_id" uuid NOT NULL, "name" character varying(50) NOT NULL, "price" numeric(12,2) NOT NULL, "currency" character(3) NOT NULL DEFAULT 'USD', "total_quantity" integer NOT NULL, "available_quantity" integer NOT NULL, CONSTRAINT "ck_ticket_tier_inventory" CHECK (total_quantity >= 0 AND available_quantity >= 0 AND available_quantity <= total_quantity), CONSTRAINT "ck_ticket_tier_price_nonnegative" CHECK (price >= 0), CONSTRAINT "PK_917cfec124fa5e8ce04d1e7b865" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_ticket_tier_event_name" ON "ticket_tiers"  ("event_id", "name") `);
        await queryRunner.query(`CREATE TABLE "booking_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "booking_id" uuid NOT NULL, "ticket_tier_id" uuid NOT NULL, "quantity" integer NOT NULL, "unit_price" numeric(12,2) NOT NULL, "subtotal" numeric(12,2) NOT NULL, CONSTRAINT "ck_booking_item_amounts_nonnegative" CHECK (unit_price >= 0 AND subtotal >= 0), CONSTRAINT "ck_booking_item_quantity_positive" CHECK (quantity > 0), CONSTRAINT "PK_53d863efb388346f9bee6ec6701" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "ticket_tiers" ADD CONSTRAINT "FK_73e479ba60b35caae8249e94c81" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "booking_items" ADD CONSTRAINT "FK_ef31cb9266b7deb19ad60847479" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "booking_items" ADD CONSTRAINT "FK_b33622db225be4404e876aac7b1" FOREIGN KEY ("ticket_tier_id") REFERENCES "ticket_tiers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "booking_items" DROP CONSTRAINT "FK_b33622db225be4404e876aac7b1"`);
        await queryRunner.query(`ALTER TABLE "booking_items" DROP CONSTRAINT "FK_ef31cb9266b7deb19ad60847479"`);
        await queryRunner.query(`ALTER TABLE "ticket_tiers" DROP CONSTRAINT "FK_73e479ba60b35caae8249e94c81"`);
        await queryRunner.query(`DROP TABLE "booking_items"`);
        await queryRunner.query(`DROP INDEX "public"."uq_ticket_tier_event_name"`);
        await queryRunner.query(`DROP TABLE "ticket_tiers"`);
        await queryRunner.query(`DROP TABLE "events"`);
        await queryRunner.query(`DROP INDEX "public"."idx_bookings_created_at"`);
        await queryRunner.query(`DROP TABLE "bookings"`);
    }

}
