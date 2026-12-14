import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type PaymentAttemptStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'UNKNOWN'
  | 'AUTHORIZED'
  | 'DECLINED'
  | 'CANCELLED';

@Entity({ name: 'payment_attempts' })
@Index('uq_payment_attempt_booking_id', ['bookingId'], { unique: true })
@Index('idx_payment_attempt_status_lease', ['status', 'leaseUntil'])
@Check('ck_payment_attempt_amount_nonnegative', 'amount >= 0')
@Check('ck_payment_attempt_retry_count', 'retry_count >= 0')
@Check(
  'ck_payment_attempt_status',
  "status IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'AUTHORIZED', 'DECLINED', 'CANCELLED')",
)
export class PaymentAttempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount: string;

  @Column({ type: 'char', length: 3 })
  currency: string;

  @Column({ name: 'provider_idempotency_key', length: 255, unique: true })
  providerIdempotencyKey: string;

  @Column({ type: 'varchar', length: 20 })
  status: PaymentAttemptStatus;

  @Column({
    name: 'provider_transaction_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  providerTransactionId: string | null;

  @Column({
    name: 'failure_code',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  failureCode: string | null;

  @Column({ name: 'lease_until', type: 'timestamptz', nullable: true })
  leaseUntil: Date | null;

  @Column({ name: 'lease_token', type: 'uuid', nullable: true })
  leaseToken: string | null;

  @Column({ name: 'retry_count', type: 'integer', default: 0 })
  retryCount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
