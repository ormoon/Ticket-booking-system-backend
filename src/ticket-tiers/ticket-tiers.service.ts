import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TicketTier } from './entities/ticket-tier.entity';
import { EventsService } from '../events/events.service';

@Injectable()
export class TicketTiersService {
  constructor(
    @InjectRepository(TicketTier)
    private readonly tiers: Repository<TicketTier>,
    private readonly events: EventsService,
  ) {}

  async getForEvent(eventId: string) {
    await this.events.findOne(eventId);
    const tiers = await this.tiers.find({
      where: { eventId },
      select: {
        id: true,
        name: true,
        price: true,
        currency: true,
        totalQuantity: true,
        availableQuantity: true,
      },
      order: { price: 'ASC', name: 'ASC' },
    });
    return tiers.map((t) => ({
      id: t.id,
      name: t.name,
      price: t.price,
      currency: t.currency,
      totalQuantity: t.totalQuantity,
      availableQuantity: t.availableQuantity,
    }));
  }
}
