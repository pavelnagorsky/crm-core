import { ApiProperty } from '@nestjs/swagger';
import { DraftLastVisitDto } from './draft-last-visit.dto.js';
import { DraftNamedDto } from './draft-named.dto.js';
import { DraftServiceDto } from './draft-service.dto.js';

export class DraftServicesStepDto {
  @ApiProperty({ type: () => DraftLastVisitDto, nullable: true })
  lastVisit: DraftLastVisitDto | null;

  @ApiProperty({
    type: () => DraftServiceDto,
    isArray: true,
    description: 'Up to five most frequent of the last 90 days',
  })
  popular: DraftServiceDto[];

  @ApiProperty({
    type: () => DraftNamedDto,
    isArray: true,
    description:
      'Empty: all the services are in `services`. The only one is «Все услуги»',
  })
  categories: DraftNamedDto[];

  @ApiProperty({
    type: () => DraftNamedDto,
    nullable: true,
    description: 'The category the person opened',
  })
  category: DraftNamedDto | null;

  @ApiProperty({
    type: () => DraftServiceDto,
    isArray: true,
    description:
      'Of the category, or up to ten found by the typed title, or all of a short list',
  })
  services: DraftServiceDto[];

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'How many the typed title has found; null: nothing was typed',
  })
  totalFound: number | null;
}
