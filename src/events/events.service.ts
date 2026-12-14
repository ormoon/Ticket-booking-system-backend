import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Event } from './entities/event.entity';

@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(Event) private readonly events: Repository<Event>,
  ) {}

  async findActive() {
    return this.events.find({
      where: { status: 'ACTIVE' },
      select: {
        id: true,
        name: true,
        description: true,
        startsAt: true,
        status: true,
      },
      order: { startsAt: 'ASC' },
    });
  }

  async findOne(id: string) {
    const event = await this.events.findOne({
      where: { id, status: 'ACTIVE' },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }
}
