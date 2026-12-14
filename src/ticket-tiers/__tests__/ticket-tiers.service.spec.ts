import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventsService } from '../../events/events.service';
import { TicketTier } from '../entities/ticket-tier.entity';
import { TicketTiersService } from '../ticket-tiers.service';

describe('TicketTiersService', () => {
  let service: TicketTiersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TicketTiersService,
        { provide: getRepositoryToken(TicketTier), useValue: {} },
        { provide: EventsService, useValue: {} },
      ],
    }).compile();

    service = module.get<TicketTiersService>(TicketTiersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
