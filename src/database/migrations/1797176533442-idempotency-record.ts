import { MigrationInterface, QueryRunner } from 'typeorm';

export class IdempotencyRecord1797176533442 implements MigrationInterface {
  name = 'IdempotencyRecord1797176533442';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "bookings"
      ADD COLUMN "expires_at" TIMESTAMPTZ NOT NULL
      DEFAULT now() + INTERVAL '10 minutes'
    `);
    await queryRunner.query(`
      ALTER TABLE "bookings"
      ALTER COLUMN "expires_at" DROP DEFAULT
    `);

    await queryRunner.query(`
      CREATE TABLE "idempotency_records" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "scope" character varying(80) NOT NULL,
        "key" character varying(255) NOT NULL,
        "request_hash" character varying(64) NOT NULL,
        "booking_id" uuid,
        "status" character varying(20) NOT NULL,
        "response_status" integer,
        "response_body" jsonb,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pk_idempotency_records" PRIMARY KEY ("id"),
        CONSTRAINT "fk_idempotency_booking"
          FOREIGN KEY ("booking_id") REFERENCES "bookings"("id")
          ON DELETE RESTRICT,
        CONSTRAINT "ck_idempotency_status"
          CHECK ("status" IN ('PROCESSING', 'COMPLETED'))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_idempotency_scope_key"
      ON "idempotency_records" ("scope", "key")
    `);

    await queryRunner.query(`
      CREATE TABLE "payment_attempts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "booking_id" uuid NOT NULL,
        "amount" numeric(12, 2) NOT NULL,
        "currency" character(3) NOT NULL,
        "provider_idempotency_key" character varying(255) NOT NULL,
        "status" character varying(20) NOT NULL,
        "provider_transaction_id" character varying(128),
        "failure_code" character varying(100),
        "lease_until" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pk_payment_attempts" PRIMARY KEY ("id"),
        CONSTRAINT "fk_payment_attempt_booking"
          FOREIGN KEY ("booking_id") REFERENCES "bookings"("id")
          ON DELETE RESTRICT,
        CONSTRAINT "ck_payment_attempt_amount_nonnegative"
          CHECK ("amount" >= 0),
        CONSTRAINT "ck_payment_attempt_status"
          CHECK ("status" IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'AUTHORIZED', 'DECLINED')),
        CONSTRAINT "uq_payment_attempt_provider_key"
          UNIQUE ("provider_idempotency_key")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_payment_attempt_booking_id"
      ON "payment_attempts" ("booking_id")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_payment_attempt_status_lease"
      ON "payment_attempts" ("status", "lease_until")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "public"."idx_payment_attempt_status_lease"',
    );
    await queryRunner.query(
      'DROP INDEX "public"."uq_payment_attempt_booking_id"',
    );
    await queryRunner.query('DROP TABLE "payment_attempts"');
    await queryRunner.query('DROP INDEX "public"."uq_idempotency_scope_key"');
    await queryRunner.query('DROP TABLE "idempotency_records"');
    await queryRunner.query('ALTER TABLE "bookings" DROP COLUMN "expires_at"');
  }
}
