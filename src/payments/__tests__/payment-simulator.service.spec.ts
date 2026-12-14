import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PaymentSimulatorService } from '../payment-simulator.service';

describe('PaymentSimulatorService', () => {
  let simulator: PaymentSimulatorService;
  const getMode = vi.fn(() => 'success');

  beforeEach(async () => {
    getMode.mockReturnValue('success');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentSimulatorService,
        { provide: ConfigService, useValue: { get: getMode } },
      ],
    }).compile();

    simulator = module.get<PaymentSimulatorService>(PaymentSimulatorService);
  });

  it('returns a deterministic successful simulator result by default', async () => {
    const first = await simulator.authorize('25.00', 'USD', 'booking-key');
    const second = await simulator.authorize('25.00', 'USD', 'booking-key');

    expect(first.success).toBe(true);
    expect(first.transactionId).toMatch(/^SIM-/);
    expect(second).toEqual(first);
  });

  it('can simulate a declined payment', async () => {
    getMode.mockReturnValue('failure');

    await expect(
      simulator.authorize('25.00', 'USD', 'booking-key'),
    ).resolves.toMatchObject({
      success: false,
      transactionId: expect.any(String),
    });
  });
});
