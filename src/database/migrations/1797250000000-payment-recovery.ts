import { MigrationInterface, QueryRunner } from 'typeorm';

export class PaymentRecovery1797250000000 implements MigrationInterface {
  name = 'PaymentRecovery1797250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payment_attempts"
      ADD COLUMN "lease_token" uuid,
      ADD COLUMN "retry_count" integer NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payment_attempts"
      DROP CONSTRAINT "ck_payment_attempt_status",
      ADD CONSTRAINT "ck_payment_attempt_status"
        CHECK ("status" IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'AUTHORIZED', 'DECLINED', 'CANCELLED')),
      ADD CONSTRAINT "ck_payment_attempt_retry_count"
        CHECK ("retry_count" >= 0)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_bookings_status_expires_at"
      ON "bookings" ("status", "expires_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "public"."idx_bookings_status_expires_at"',
    );
    await queryRunner.query(`
      UPDATE "payment_attempts"
      SET "status" = 'DECLINED'
      WHERE "status" = 'CANCELLED'
    `);
    await queryRunner.query(`
      ALTER TABLE "payment_attempts"
      DROP CONSTRAINT "ck_payment_attempt_retry_count",
      DROP CONSTRAINT "ck_payment_attempt_status",
      ADD CONSTRAINT "ck_payment_attempt_status"
        CHECK ("status" IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'AUTHORIZED', 'DECLINED')),
      DROP COLUMN "retry_count",
      DROP COLUMN "lease_token"
    `);
  }
}
