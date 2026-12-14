import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { createHash, randomUUID } from 'node:crypto';
import { Money, toMoney } from '../utils/money';
import { CreateBookingDto } from './dto/create-booking.dto';
import { Booking, BookingStatus } from './entities/booking.entity';
import { BookingItem } from './entities/booking-item.entity';
import { TicketTier } from '../ticket-tiers/entities/ticket-tier.entity';
import { PaymentSimulatorService } from '../payments/payment-simulator.service';
import { PaymentAttempt } from '../payments/entities/payment-attempt.entity';
import type { PaymentSimulationResult } from '../payments/interfaces/payment-simulation-result.js';
import type {
  BookingResponse,
  BookingSnapshot,
  ClaimedPaymentAttempt,
  NormalizedBookingItem,
  PaymentFinalizationResult,
  PaymentRecoveryCandidate,
  PendingBooking,
} from './interfaces/booking.types.js';

const IDEMPOTENCY_SCOPE = 'POST:/api/v1/bookings';
const RESERVATION_MINUTES = 10;
const PAYMENT_PROCESSING_LEASE_SECONDS = 30;
const PAYMENT_RECOVERY_INTERVAL_MS = 30_000;
const PAYMENT_RECOVERY_BATCH_SIZE = 100;
const PAYMENT_RETRY_BASE_SECONDS = 15;
const PAYMENT_RETRY_MAX_SECONDS = 3_600;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);
  private recoveryCycleRunning = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly paymentSimulator: PaymentSimulatorService,
  ) {}

  async create(
    dto: CreateBookingDto,
    idempotencyKey: string,
  ): Promise<BookingResponse> {
    this.validateIdempotencyKey(idempotencyKey);
    const items = this.normalizeItems(dto);
    const requestHash = this.createRequestHash(items);

    try {
      const pending = await this.createPendingBooking(
        items,
        requestHash,
        idempotencyKey,
      );

      if (pending.existingResponse) {
        return pending.existingResponse;
      }

      if (!pending.shouldProcessPayment) {
        return this.getBookingResponse(pending.bookingId);
      }

      // Payment is intentionally outside the transaction.currently we are directly invoking payment processing. In future, we can use a queue system like BullMQ or an outbox pattern to handle payment processing asynchronously. This will help in scaling the application and handling retries more effectively.
      await this.processPayment(pending.bookingId);

      return this.getBookingResponse(pending.bookingId);
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  private async createPendingBooking(
    items: NormalizedBookingItem[],
    requestHash: string,
    idempotencyKey: string,
  ): Promise<PendingBooking> {
    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await this.configureTransaction(manager);

      const existing = await this.acquireIdempotency(
        manager,
        idempotencyKey,
        requestHash,
      );

      if (existing) {
        return existing;
      }

      const tiers = await this.lockTicketTiers(manager, items);
      const snapshots = this.createSnapshots(items, tiers);
      const currency = snapshots[0].tier.currency;
      const total = this.calculateTotal(snapshots);
      const totalAmount = toMoney(total);

      await this.reserveInventory(manager, snapshots);

      const booking = manager.create(Booking, {
        reference: this.generateReference(),
        status: BookingStatus.PENDING_PAYMENT,
        currency,
        totalAmount,
        expiresAt: new Date(Date.now() + RESERVATION_MINUTES * 60_000),
      });

      const savedBooking = await manager.save(Booking, booking);

      const bookingItems = snapshots.map((line) =>
        manager.create(BookingItem, {
          bookingId: savedBooking.id,
          ticketTierId: line.tier.id,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          subtotal: line.subtotal,
        }),
      );

      await manager.save(BookingItem, bookingItems);

      const paymentIdempotencyKey = `booking:${savedBooking.id}:authorize:v1`;
      const paymentAttempt = manager.create(PaymentAttempt, {
        bookingId: savedBooking.id,
        amount: totalAmount,
        currency,
        providerIdempotencyKey: paymentIdempotencyKey,
        status: 'PENDING',
        providerTransactionId: null,
        failureCode: null,
        leaseUntil: null,
      });

      await manager.save(PaymentAttempt, paymentAttempt);

      await manager.query(
        `
          UPDATE idempotency_records
          SET
            booking_id = $3,
            updated_at = NOW()
          WHERE scope = $1
            AND key = $2
            AND status = 'PROCESSING'
          `,
        [IDEMPOTENCY_SCOPE, idempotencyKey, savedBooking.id],
      );

      // future bullmq integration. Insert an outbox event here in the SAME transaction. This guarantees that a committed booking has a durable payment-processing event.

      return {
        bookingId: savedBooking.id,
        shouldProcessPayment: true,
      };
    });
  }

  private async acquireIdempotency(
    manager: EntityManager,
    key: string,
    requestHash: string,
  ): Promise<PendingBooking | null> {
    const inserted = await manager.query(
      `
      INSERT INTO idempotency_records (
        scope,
        key,
        request_hash,
        status
      )
      VALUES ($1, $2, $3, 'PROCESSING')
      ON CONFLICT (scope, key) DO NOTHING
      RETURNING key
      `,
      [IDEMPOTENCY_SCOPE, key, requestHash],
    );

    if (inserted.length === 1) {
      return null;
    }

    const records = await manager.query(
      `
      SELECT
        request_hash,
        booking_id,
        status,
        response_status,
        response_body
      FROM idempotency_records
      WHERE scope = $1
        AND key = $2
      FOR UPDATE
      `,
      [IDEMPOTENCY_SCOPE, key],
    );

    const record = records[0];

    if (!record) {
      throw new ServiceUnavailableException(
        'Unable to retrieve idempotency record',
      );
    }

    if (record.request_hash !== requestHash) {
      throw new ConflictException(
        'Idempotency-Key was used with a different request',
      );
    }

    if (record.status === 'COMPLETED') {
      if (record.response_status == null || record.response_body == null) {
        throw new ServiceUnavailableException(
          'Idempotency response is incomplete',
        );
      }

      return {
        bookingId: record.booking_id,
        shouldProcessPayment: false,
        existingResponse: {
          statusCode: record.response_status,
          body: record.response_body,
        },
      };
    }

    if (!record.booking_id) {
      throw new ServiceUnavailableException(
        'Idempotency record has no associated booking',
      );
    }

    // Existing booking is still pending. Never create a second booking for this key.
    return {
      bookingId: record.booking_id,
      shouldProcessPayment: false,
    };
  }

  private async completeIdempotency(
    manager: EntityManager,
    bookingId: string,
    result: BookingResponse,
  ): Promise<void> {
    const updated = await this.queryReturningRows<{ key: string }>(
      manager,
      `
      UPDATE idempotency_records
      SET
        status = 'COMPLETED',
        response_status = $2,
        response_body = $3::jsonb,
        updated_at = NOW()
      WHERE booking_id = $1
        AND status = 'PROCESSING'
      RETURNING key
      `,
      [bookingId, result.statusCode, JSON.stringify(result.body)],
    );

    if (updated.length !== 1) {
      throw new ServiceUnavailableException(
        'Unable to complete idempotency record',
      );
    }
  }

  private async lockTicketTiers(
    manager: EntityManager,
    items: NormalizedBookingItem[],
  ): Promise<TicketTier[]> {
    const ids = items.map((item) => item.ticketTierId);

    const tiers = await manager
      .getRepository(TicketTier)
      .createQueryBuilder('tier')
      .where('tier.id IN (:...ids)', { ids })
      .orderBy('tier.id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();

    if (tiers.length !== ids.length) {
      throw new NotFoundException('One or more ticket tiers do not exist');
    }

    return tiers;
  }

  private createSnapshots(
    items: NormalizedBookingItem[],
    tiers: TicketTier[],
  ): BookingSnapshot[] {
    const tierMap = new Map(tiers.map((tier) => [tier.id, tier]));
    const currency = tiers[0].currency;

    return items.map((item) => {
      const tier = tierMap.get(item.ticketTierId);

      if (!tier) {
        throw new NotFoundException('Ticket tier not found');
      }

      if (tier.currency !== currency) {
        throw new BadRequestException(
          'A booking cannot contain multiple currencies',
        );
      }

      if (tier.availableQuantity < item.quantity) {
        throw new ConflictException(`Insufficient inventory for ${tier.name}`);
      }

      let unitPrice: InstanceType<typeof Money>;

      try {
        unitPrice = new Money(tier.price);
      } catch {
        throw new BadRequestException(
          `Invalid price configured for ${tier.name}`,
        );
      }

      if (
        !unitPrice.isFinite() ||
        unitPrice.isNegative() ||
        unitPrice.decimalPlaces() > 2
      ) {
        throw new BadRequestException(
          `Invalid price configured for ${tier.name}`,
        );
      }

      const subtotal = unitPrice.mul(item.quantity);

      return {
        tier,
        quantity: item.quantity,
        unitPrice: toMoney(unitPrice),
        subtotal: toMoney(subtotal),
      };
    });
  }

  private calculateTotal(
    snapshots: BookingSnapshot[],
  ): InstanceType<typeof Money> {
    return snapshots.reduce(
      (total, line) => total.plus(line.subtotal),
      new Money(0),
    );
  }

  private async reserveInventory(
    manager: EntityManager,
    snapshots: BookingSnapshot[],
  ): Promise<void> {
    for (const line of snapshots) {
      const updated = await this.queryReturningRows<{ id: string }>(
        manager,
        `
        UPDATE ticket_tiers
        SET available_quantity = available_quantity - $1
        WHERE id = $2
          AND available_quantity >= $1
        RETURNING id
        `,
        [line.quantity, line.tier.id],
      );

      if (updated.length !== 1) {
        throw new ConflictException('Inventory changed. Please retry.');
      }
    }
  }

  private async releaseInventory(
    manager: EntityManager,
    bookingId: string,
  ): Promise<void> {
    const items = await manager
      .getRepository(BookingItem)
      .createQueryBuilder('item')
      .where('item.bookingId = :bookingId', {
        bookingId,
      })
      .orderBy('item.ticketTierId', 'ASC')
      .getMany();

    for (const item of items) {
      const updated = await this.queryReturningRows<{ id: string }>(
        manager,
        `
        UPDATE ticket_tiers
        SET available_quantity = available_quantity + $1
        WHERE id = $2
        RETURNING id
        `,
        [item.quantity, item.ticketTierId],
      );

      if (updated.length !== 1) {
        throw new ServiceUnavailableException(
          'Unable to release reserved inventory',
        );
      }
    }
  }

  private async processPayment(bookingId: string): Promise<void> {
    const attempt = await this.claimPaymentAttempt(bookingId);

    if (!attempt) {
      return;
    }

    let result: PaymentSimulationResult;

    try {
      result = await this.paymentSimulator.authorize(
        attempt.amount,
        attempt.currency,
        attempt.providerIdempotencyKey,
      );
    } catch (error) {
      const retryDelaySeconds = Math.min(
        PAYMENT_RETRY_BASE_SECONDS * 2 ** (attempt.retryCount - 1),
        PAYMENT_RETRY_MAX_SECONDS,
      );
      await this.markPaymentUnknown(
        bookingId,
        attempt.leaseToken,
        retryDelaySeconds,
      );

      this.logger.error(
        `Payment simulation outcome is unknown for booking ${bookingId}`,
        error instanceof Error ? error.stack : String(error),
      );

      return;
    }

    const finalization: PaymentFinalizationResult = result.success
      ? {
          outcome: 'AUTHORIZED',
          transactionId: result.transactionId,
        }
      : {
          outcome: 'DECLINED',
          transactionId: result.transactionId,
          failureCode: 'SIMULATED_DECLINE',
        };

    await this.finalizePayment(bookingId, finalization);
  }

  private async claimPaymentAttempt(
    bookingId: string,
  ): Promise<ClaimedPaymentAttempt | null> {
    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await this.configureTransaction(manager);

      const bookings = await manager.query(
        `
        SELECT status, expires_at > NOW() AS reservation_active
        FROM bookings
        WHERE id = $1
        FOR UPDATE
        `,
        [bookingId],
      );
      const booking = bookings[0];

      if (!booking || booking.status !== BookingStatus.PENDING_PAYMENT) {
        return null;
      }

      const leaseToken = randomUUID();
      const attempts = await this.queryReturningRows<{
        amount: string;
        currency: string;
        provider_idempotency_key: string;
        lease_token: string;
        retry_count: number;
      }>(
        manager,
        `
        UPDATE payment_attempts
        SET
          status = 'PROCESSING',
          lease_until = NOW() + ($3 * INTERVAL '1 second'),
          lease_token = $2,
          retry_count = retry_count + 1,
          updated_at = NOW()
        WHERE booking_id = $1
          AND (
            (status = 'PENDING' AND $4::boolean)
            OR (
              status = 'UNKNOWN'
              AND (lease_until IS NULL OR lease_until <= NOW())
            )
            OR (status = 'PROCESSING' AND lease_until <= NOW())
          )
        RETURNING amount, currency, provider_idempotency_key, lease_token, retry_count
        `,
        [
          bookingId,
          leaseToken,
          PAYMENT_PROCESSING_LEASE_SECONDS,
          booking.reservation_active,
        ],
      );

      const attempt = attempts[0];
      if (!attempt) {
        return null;
      }

      return {
        amount: attempt.amount,
        currency: attempt.currency,
        providerIdempotencyKey: attempt.provider_idempotency_key,
        leaseToken: attempt.lease_token,
        retryCount: attempt.retry_count,
      };
    });
  }

  private async queryReturningRows<T extends object>(
    manager: EntityManager,
    query: string,
    parameters: Array<string | number | boolean | null>,
  ): Promise<T[]> {
    const queryRunner = manager.queryRunner;
    if (!queryRunner) {
      throw new Error('A transaction query runner is required');
    }

    const result = await queryRunner.query(query, parameters, true);
    return result.records;
  }

  private async markPaymentUnknown(
    bookingId: string,
    leaseToken: string,
    retryDelaySeconds: number,
  ): Promise<void> {
    await this.dataSource.query(
      `
      UPDATE payment_attempts
      SET
        status = 'UNKNOWN',
        lease_until = NOW() + ($3 * INTERVAL '1 second'),
        lease_token = NULL,
        updated_at = NOW()
      WHERE booking_id = $1
        AND status = 'PROCESSING'
        AND lease_token = $2
      `,
      [bookingId, leaseToken, retryDelaySeconds],
    );
  }

  @Interval(PAYMENT_RECOVERY_INTERVAL_MS)
  async recoverPendingPayments(): Promise<void> {
    if (this.recoveryCycleRunning) {
      return;
    }

    this.recoveryCycleRunning = true;

    try {
      // First expire bookings whose payment was never submitted.
      await this.expireUnstartedBookings();

      // Then recover submitted or uncertain payments.
      await this.recoverEligiblePayments();
    } catch (error) {
      this.logger.error(
        'Payment recovery cycle failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.recoveryCycleRunning = false;
    }
  }

  private async recoverEligiblePayments(): Promise<void> {
    const candidates = await this.dataSource.query<PaymentRecoveryCandidate[]>(
      `
    SELECT
      booking.id AS booking_id
    FROM bookings booking

    JOIN LATERAL (
      SELECT attempt.updated_at
      FROM payment_attempts attempt
      WHERE attempt.booking_id = booking.id
        AND (
          (
            attempt.status = 'PENDING'
            AND booking.expires_at > NOW()
          )
          OR (
            attempt.status = 'UNKNOWN'
            AND (
              attempt.lease_until IS NULL
              OR attempt.lease_until <= NOW()
            )
          )
          OR (
            attempt.status = 'PROCESSING'
            AND (
              attempt.lease_until IS NULL
              OR attempt.lease_until <= NOW()
            )
          )
        )
      ORDER BY attempt.updated_at ASC
      LIMIT 1
    ) eligible_attempt ON TRUE

    WHERE booking.status = $1

    ORDER BY
      eligible_attempt.updated_at ASC,
      booking.id ASC

    LIMIT $2
    `,
      [BookingStatus.PENDING_PAYMENT, PAYMENT_RECOVERY_BATCH_SIZE],
    );

    for (const candidate of candidates) {
      try {
        await this.processPayment(candidate.booking_id);
      } catch (error) {
        this.logger.error(
          `Payment recovery failed for booking ${candidate.booking_id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async expireUnstartedBookings(): Promise<void> {
    const candidates = await this.dataSource.query<Array<{ id: string }>>(
      `
    SELECT booking.id
    FROM bookings booking
    WHERE booking.status = $1
      AND booking.expires_at <= NOW()
      AND EXISTS (
        SELECT 1
        FROM payment_attempts attempt
        WHERE attempt.booking_id = booking.id
          AND attempt.status = 'PENDING'
      )
    ORDER BY
      booking.expires_at ASC,
      booking.id ASC
    LIMIT $2
    `,
      [BookingStatus.PENDING_PAYMENT, PAYMENT_RECOVERY_BATCH_SIZE],
    );

    for (const candidate of candidates) {
      try {
        await this.expireUnstartedBooking(candidate.id);
      } catch (error) {
        this.logger.error(
          `Unable to expire booking ${candidate.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async expireUnstartedBooking(bookingId: string): Promise<void> {
    await this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await this.configureTransaction(manager);

      const booking = await manager
        .getRepository(Booking)
        .createQueryBuilder('booking')
        .where('booking.id = :bookingId', { bookingId })
        .andWhere('booking.status = :status', {
          status: BookingStatus.PENDING_PAYMENT,
        })
        .andWhere('booking.expiresAt <= NOW()')
        .setLock('pessimistic_write')
        .getOne();

      if (!booking) {
        return;
      }

      const attempt = await manager
        .getRepository(PaymentAttempt)
        .createQueryBuilder('attempt')
        .where('attempt.bookingId = :bookingId', {
          bookingId,
        })
        .setLock('pessimistic_write')
        .getOne();

      if (!attempt) {
        throw new ServiceUnavailableException(
          'Payment attempt is missing for pending booking',
        );
      }

      // we should not expire an attempt that might have reached the payment provider.
      if (attempt.status !== 'PENDING') {
        return;
      }

      await this.releaseInventory(manager, bookingId);

      await manager.update(
        Booking,
        { id: bookingId },
        {
          status: BookingStatus.EXPIRED,
        },
      );

      await manager.update(
        PaymentAttempt,
        { id: attempt.id },
        {
          status: 'CANCELLED',
          failureCode: 'RESERVATION_EXPIRED',
          leaseUntil: null,
          leaseToken: null,
        },
      );

      await this.completeIdempotency(manager, bookingId, {
        statusCode: 410,
        body: {
          bookingId: booking.id,
          reference: booking.reference,
          status: BookingStatus.EXPIRED,
          currency: booking.currency,
          totalAmount: booking.totalAmount,
          payment: {
            success: false,
            transactionId: null,
          },
        },
      });
    });
  }

  private async finalizePayment(
    bookingId: string,
    result: PaymentFinalizationResult,
  ): Promise<void> {
    await this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await this.configureTransaction(manager);

      const booking = await manager
        .getRepository(Booking)
        .createQueryBuilder('booking')
        .where('booking.id = :bookingId', { bookingId })
        .setLock('pessimistic_write')
        .getOne();

      if (!booking) {
        throw new NotFoundException('Booking not found');
      }

      // Another request may already have finalized this booking.
      if (booking.status !== BookingStatus.PENDING_PAYMENT) {
        return;
      }

      if (result.outcome === 'AUTHORIZED') {
        await manager.update(
          Booking,
          { id: bookingId },
          { status: BookingStatus.CONFIRMED },
        );

        await manager.update(
          PaymentAttempt,
          { bookingId },
          {
            status: 'AUTHORIZED',
            providerTransactionId: result.transactionId,
            failureCode: null,
            leaseUntil: null,
            leaseToken: null,
          },
        );
        booking.status = BookingStatus.CONFIRMED;
      } else {
        // Release inventory only after a definitive decline.
        await this.releaseInventory(manager, bookingId);

        await manager.update(
          Booking,
          { id: bookingId },
          { status: BookingStatus.PAYMENT_FAILED },
        );

        await manager.update(
          PaymentAttempt,
          { bookingId },
          {
            status: 'DECLINED',
            providerTransactionId: result.transactionId,
            failureCode: result.failureCode,
            leaseUntil: null,
            leaseToken: null,
          },
        );
        booking.status = BookingStatus.PAYMENT_FAILED;
      }

      await this.completeIdempotency(manager, bookingId, {
        statusCode: booking.status === BookingStatus.CONFIRMED ? 201 : 402,
        body: {
          bookingId: booking.id,
          reference: booking.reference,
          status: booking.status,
          currency: booking.currency,
          totalAmount: booking.totalAmount,
          payment: {
            success: booking.status === BookingStatus.CONFIRMED,
            transactionId: result.transactionId,
          },
        },
      });
    });
  }

  private async getBookingResponse(
    bookingId: string,
  ): Promise<BookingResponse> {
    const booking = await this.dataSource.getRepository(Booking).findOne({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const attempt = await this.dataSource
      .getRepository(PaymentAttempt)
      .findOne({
        where: { bookingId },
      });

    const completed =
      booking.status === BookingStatus.CONFIRMED ||
      booking.status === BookingStatus.PAYMENT_FAILED ||
      booking.status === BookingStatus.EXPIRED;

    return {
      statusCode: completed
        ? booking.status === BookingStatus.CONFIRMED
          ? 201
          : booking.status === BookingStatus.PAYMENT_FAILED
            ? 402
            : 410
        : 202,

      body: {
        bookingId: booking.id,
        reference: booking.reference,
        status: booking.status,
        currency: booking.currency,
        totalAmount: booking.totalAmount,
        payment: {
          success: completed
            ? booking.status === BookingStatus.CONFIRMED
            : null,

          transactionId: attempt?.providerTransactionId ?? null,
        },
      },
    };
  }

  private validateIdempotencyKey(key: unknown): asserts key is string {
    if (
      typeof key !== 'string' ||
      key.length < 16 ||
      key.length > 255 ||
      !/^[\x21-\x7E]+$/.test(key)
    ) {
      throw new BadRequestException(
        'Idempotency-Key must be 16-255 printable ASCII characters without spaces',
      );
    }
  }

  private normalizeItems(dto: CreateBookingDto): NormalizedBookingItem[] {
    if (!dto.items?.length) {
      throw new BadRequestException('At least one booking item is required');
    }

    const items = dto.items.map((item) => ({
      ticketTierId: item.ticketTierId,
      quantity: item.quantity,
    }));

    for (const item of items) {
      if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
        throw new BadRequestException(
          'Quantity must be a positive safe integer',
        );
      }
    }

    items.sort((a, b) => a.ticketTierId.localeCompare(b.ticketTierId));

    if (new Set(items.map((item) => item.ticketTierId)).size !== items.length) {
      throw new BadRequestException('Each ticket tier may appear only once');
    }

    return items;
  }

  private createRequestHash(items: NormalizedBookingItem[]): string {
    return createHash('sha256').update(JSON.stringify(items)).digest('hex');
  }

  private generateReference(): string {
    return `TKT-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  }

  private async configureTransaction(manager: EntityManager): Promise<void> {
    const lockTimeout = this.config.get<number>('DB_LOCK_TIMEOUT_MS', 2000);

    const statementTimeout = this.config.get<number>(
      'DB_STATEMENT_TIMEOUT_MS',
      5000,
    );

    if (
      !Number.isSafeInteger(lockTimeout) ||
      lockTimeout <= 0 ||
      !Number.isSafeInteger(statementTimeout) ||
      statementTimeout <= 0
    ) {
      throw new Error('Invalid database timeout configuration');
    }

    await manager.query(`SELECT set_config('lock_timeout', $1, true)`, [
      `${lockTimeout}ms`,
    ]);

    await manager.query(`SELECT set_config('statement_timeout', $1, true)`, [
      `${statementTimeout}ms`,
    ]);
  }

  private handleDatabaseError(error: unknown): never {
    if (error instanceof QueryFailedError) {
      const code = (
        error as QueryFailedError & {
          driverError?: { code?: string };
        }
      ).driverError?.code;

      if (code === '55P03') {
        throw new ConflictException(
          'Inventory is temporarily locked. Retry using the same Idempotency-Key.',
        );
      }

      if (code === '40P01' || code === '57014') {
        throw new ServiceUnavailableException(
          'Booking temporarily unavailable. Retry using the same Idempotency-Key.',
        );
      }
    }

    throw error;
  }
}
