import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { TicketTiersService } from './ticket-tiers.service';
@Controller('events/:eventId/ticket-tiers')
export class TicketTiersController {
  constructor(private readonly tiers: TicketTiersService) {}

  @Get()
  getForEvent(@Param('eventId', new ParseUUIDPipe()) eventId: string) {
    return this.tiers.getForEvent(eventId);
  }
}
