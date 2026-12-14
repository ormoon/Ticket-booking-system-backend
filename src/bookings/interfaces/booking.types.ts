import type { BookingStatus } from '../entities/booking.entity.js';
import type { TicketTier } from '../../ticket-tiers/entities/ticket-tier.entity.js';

export interface BookingResponse {
  statusCode: number;
  body: {
    bookingId: string;
    reference: string;
    status: BookingStatus;
    currency: string;
    totalAmount: string;
    payment: {
      success: boolean | null;
      transactionId: string | null;
    };
  };
}

export interface NormalizedBookingItem {
  ticketTierId: string;
  quantity: number;
}

export interface BookingSnapshot {
  tier: TicketTier;
  quantity: number;
  unitPrice: string;
  subtotal: string;
}

export interface PendingBooking {
  bookingId: string;
  shouldProcessPayment: boolean;
  existingResponse?: BookingResponse;
}

export interface ClaimedPaymentAttempt {
  amount: string;
  currency: string;
  providerIdempotencyKey: string;
  leaseToken: string;
  retryCount: number;
}

export type PaymentFinalizationResult =
  | {
      outcome: 'AUTHORIZED';
      transactionId: string;
    }
  | {
      outcome: 'DECLINED';
      transactionId: string;
      failureCode: string;
    };

export interface PaymentRecoveryCandidate {
  booking_id: string;
}
