import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Event } from '../../events/entities/event.entity';

@Entity({ name: 'ticket_tiers' })
@Index('uq_ticket_tier_event_name', ['eventId', 'name'], { unique: true })
@Check('ck_ticket_tier_price_nonnegative', 'price >= 0')
@Check(
  'ck_ticket_tier_inventory',
  'total_quantity >= 0 AND available_quantity >= 0 AND available_quantity <= total_quantity',
)
export class TicketTier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId: string;
  @ManyToOne(() => Event, (event: Event) => event.ticketTiers, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'event_id' })
  event: Event;

  @Column({ length: 50 })
  name: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  price: string;

  @Column({ type: 'char', length: 3, default: 'USD' })
  currency: string;

  @Column({ name: 'total_quantity', type: 'integer' })
  totalQuantity: number;

  @Column({ name: 'available_quantity', type: 'integer' })
  availableQuantity: number;
}
