import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TicketTier } from './entities/ticket-tier.entity';
import { TicketTiersService } from './ticket-tiers.service';
import { TicketTiersController } from './ticket-tiers.controller';
import { EventsModule } from '../events/events.module';
@Module({
  imports: [TypeOrmModule.forFeature([TicketTier]), EventsModule],
  providers: [TicketTiersService],
  controllers: [TicketTiersController],
})
export class TicketTiersModule {}
