import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from './entities/booking.entity';
import { BookingItem } from './entities/booking-item.entity';
import { TicketTier } from '../ticket-tiers/entities/ticket-tier.entity';
import { IdempotencyRecord } from '../idempotency/entities/idempotency-record.entity';
import { PaymentAttempt } from '../payments/entities/payment-attempt.entity';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { PaymentsModule } from '../payments/payments.module';
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Booking,
      BookingItem,
      TicketTier,
      IdempotencyRecord,
      PaymentAttempt,
    ]),
    PaymentsModule,
  ],
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
