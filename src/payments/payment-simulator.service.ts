import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { PaymentSimulationResult } from './interfaces/payment-simulation-result.js';

@Injectable()
export class PaymentSimulatorService {
  constructor(private readonly config: ConfigService) {}

  async authorize(
    amount: string,
    currency: string,
    idempotencyKey: string,
  ): Promise<PaymentSimulationResult> {
    const mode = this.config.get<'success' | 'failure'>(
      'PAYMENT_SIMULATION_MODE',
      'success',
    );

    const transactionId = `SIM-${createHash('sha256')
      .update(`${idempotencyKey}:${amount}:${currency}`)
      .digest('hex')
      .slice(0, 32)}`;

    return {
      success: mode === 'success',
      transactionId,
    };
  }
}
