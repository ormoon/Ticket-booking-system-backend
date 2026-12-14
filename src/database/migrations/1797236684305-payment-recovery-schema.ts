import { MigrationInterface, QueryRunner } from 'typeorm';

export class PaymentRecoverySchema1797236684305
  implements MigrationInterface
{
  name = 'PaymentRecoverySchema1797236684305';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "idempotency_records"
      RENAME COLUMN "responseStatus" TO "response_status"
    `);
    await queryRunner.query(`
      ALTER TABLE "idempotency_records"
      RENAME COLUMN "responseBody" TO "response_body"
    `);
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
      ALTER TABLE "idempotency_records"
      ADD COLUMN "booking_id" uuid,
      ADD COLUMN "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD CONSTRAINT "fk_idempotency_booking"
        FOREIGN KEY ("booking_id") REFERENCES "bookings"("id")
        ON DELETE RESTRICT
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
    await queryRunner.query(`
      ALTER TABLE "idempotency_records"
      DROP CONSTRAINT "fk_idempotency_booking",
      DROP COLUMN "updated_at",
      DROP COLUMN "booking_id"
    `);
    await queryRunner.query('ALTER TABLE "bookings" DROP COLUMN "expires_at"');
    await queryRunner.query(`
      ALTER TABLE "idempotency_records"
      RENAME COLUMN "response_status" TO "responseStatus"
    `);
    await queryRunner.query(`
      ALTER TABLE "idempotency_records"
      RENAME COLUMN "response_body" TO "responseBody"
    `);
  }
}
