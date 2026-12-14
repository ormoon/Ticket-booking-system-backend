import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { EventsService } from './events.service';

@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get() findAll() {
    return this.events.findActive();
  }

  @Get(':eventId')
  findOne(@Param('eventId', new ParseUUIDPipe()) id: string) {
    return this.events.findOne(id);
  }
}
