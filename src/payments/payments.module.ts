import { Module } from '@nestjs/common';
import { PaymentSimulatorService } from './payment-simulator.service';
@Module({
  providers: [PaymentSimulatorService],
  exports: [PaymentSimulatorService],
})
export class PaymentsModule {}
