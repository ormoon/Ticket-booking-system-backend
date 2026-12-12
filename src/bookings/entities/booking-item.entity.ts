import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Booking } from './booking.entity';
import { TicketTier } from '../../ticket-tiers/entities/ticket-tier.entity';

@Entity({ name: 'booking_items' })
@Check('ck_booking_item_quantity_positive', 'quantity > 0')
@Check(
  'ck_booking_item_amounts_nonnegative',
  'unit_price >= 0 AND subtotal >= 0',
)
export class BookingItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'booking_id', type: 'uuid' }) bookingId: string;
  @ManyToOne(() => Booking, (booking) => booking.items, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'booking_id' })
  booking: Booking;
  @Column({ name: 'ticket_tier_id', type: 'uuid' }) ticketTierId: string;
  @ManyToOne(() => TicketTier, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ticket_tier_id' })
  ticketTier: TicketTier;
  @Column({ type: 'integer' }) quantity: number;
  @Column({ name: 'unit_price', type: 'numeric', precision: 12, scale: 2 })
  unitPrice: string;
  @Column({ type: 'numeric', precision: 12, scale: 2 }) subtotal: string;
}
