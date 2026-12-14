import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { PaymentSimulatorService } from '../../payments/payment-simulator.service';
import { PaymentAttempt } from '../../payments/entities/payment-attempt.entity';
import { Booking } from '../entities/booking.entity';
import { BookingsService } from '../bookings.service';

type MockManager = {
  query: ReturnType<typeof vi.fn>;
  getRepository: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
};

describe('BookingsService payment recovery', () => {
  let service: BookingsService;
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let manager: MockManager;
  let paymentSimulator: { authorize: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    manager = {
      query: vi.fn(),
      getRepository: vi.fn(),
      update: vi.fn(),
    };
    dataSource = {
      query: vi.fn().mockResolvedValue([]),
      transaction: vi.fn(
        async (
          _isolation: string,
          work: (manager: MockManager) => Promise<unknown>,
        ) => work(manager),
      ),
    };
    paymentSimulator = {
      authorize: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingsService,
        { provide: DataSource, useValue: dataSource },
        {
          provide: ConfigService,
          useValue: {
            get: vi.fn((_key: string, defaultValue: unknown) => defaultValue),
          },
        },
        { provide: PaymentSimulatorService, useValue: paymentSimulator },
      ],
    }).compile();

    service = module.get<BookingsService>(BookingsService);
  });

  it('backs off after an unknown result and fences stale workers', async () => {
    manager.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { status: 'PENDING_PAYMENT', reservation_active: true },
      ])
      .mockResolvedValueOnce([
        {
          amount: '25.00',
          currency: 'USD',
          provider_idempotency_key: 'booking-key',
          lease_token: 'claimed-lease-token',
          retry_count: 2,
        },
      ]);
    paymentSimulator.authorize.mockRejectedValue(new Error('timeout'));
    vi.spyOn(Reflect.get(service, 'logger'), 'error').mockImplementation(
      () => undefined,
    );

    const processPayment = Reflect.get(service, 'processPayment') as (
      bookingId: string,
    ) => Promise<void>;
    await processPayment.call(service, 'booking-id');

    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('AND lease_token = $2'),
      ['booking-id', 'claimed-lease-token', 30],
    );
    expect(paymentSimulator.authorize).toHaveBeenCalledWith(
      '25.00',
      'USD',
      'booking-key',
    );
  });

  it('does not release an expired reservation while payment is unknown', async () => {
    const bookingQuery = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      setLock: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue({
        id: 'booking-id',
        reference: 'TKT-REFERENCE',
        currency: 'USD',
        totalAmount: '25.00',
      }),
    };
    const attemptQuery = {
      where: vi.fn().mockReturnThis(),
      setLock: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue({ status: 'UNKNOWN' }),
    };
    manager.query.mockResolvedValue([]);
    manager.getRepository.mockImplementation(
      (entity: typeof Booking | typeof PaymentAttempt) =>
        entity === Booking
          ? { createQueryBuilder: vi.fn(() => bookingQuery) }
          : { createQueryBuilder: vi.fn(() => attemptQuery) },
    );

    const expireUnstartedBooking = Reflect.get(
      service,
      'expireUnstartedBooking',
    ) as (bookingId: string) => Promise<void>;
    await expireUnstartedBooking.call(service, 'booking-id');

    expect(manager.update).not.toHaveBeenCalled();
    expect(dataSource.query).not.toHaveBeenCalled();
  });
});
