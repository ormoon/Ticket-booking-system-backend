import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { BookingItem } from './booking-item.entity';

export enum BookingStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  CONFIRMED = 'CONFIRMED',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  EXPIRED = 'EXPIRED',
}

@Entity({ name: 'bookings' })
@Index('idx_bookings_created_at', ['createdAt'])
@Index('idx_bookings_status_expires_at', ['status', 'expiresAt'])
@Check('ck_booking_total_nonnegative', 'total_amount >= 0')
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 32 })
  reference: string;

  @Column({ type: 'varchar', length: 30 })
  status: BookingStatus;

  @Column({ type: 'char', length: 3 })
  currency: string;

  @Column({ name: 'total_amount', type: 'numeric', precision: 12, scale: 2 })
  totalAmount: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @OneToMany(() => BookingItem, (item) => item.booking)
  items: BookingItem[];
}
