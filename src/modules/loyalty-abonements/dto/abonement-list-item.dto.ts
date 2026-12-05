import { ApiProperty } from '@nestjs/swagger';
import { AbonementRowView } from '../interfaces/abonement-row-view.interface.js';
import { AbonementBriefDto } from './abonement-brief.dto.js';
import { AbonementLocationRefDto } from './abonement-location-ref.dto.js';

/** A row of the abonement list and of the client card. */
export class AbonementListItemDto extends AbonementBriefDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'When it was sold.' })
  issuedAt: Date;

  @ApiProperty({ type: () => AbonementLocationRefDto })
  soldLocation: AbonementLocationRefDto;

  static fillListItem<T extends AbonementListItemDto>(dto: T, view: AbonementRowView): T {
    AbonementBriefDto.fill(dto, view);
    dto.issuedAt = view.row.issuedAt;
    dto.soldLocation = { id: view.row.soldLocation.id, name: view.row.soldLocation.name };
    return dto;
  }

  static fromView(this: void, view: AbonementRowView): AbonementListItemDto {
    return AbonementListItemDto.fillListItem(new AbonementListItemDto(), view);
  }
}
