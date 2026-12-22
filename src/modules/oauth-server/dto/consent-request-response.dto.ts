import { ApiProperty } from '@nestjs/swagger';
import { ConsentRequestState } from '../enums/consent-request-state.enum.js';
import { ConsentRequestView } from '../interfaces/consent-request-view.interface.js';
import { ConsentBrandOptionDto } from './consent-brand-option.dto.js';

export class ConsentRequestResponseDto {
  @ApiProperty({
    enum: ConsentRequestState,
    enumName: 'ConsentRequestState',
    description:
      'ok - the choice; forbidden - the person may connect nothing; expired - expired, already approved or unknown',
  })
  state: ConsentRequestState;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Program name as it calls itself; null when expired',
  })
  clientName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Checked host of the program redirect address, `localhost` for programs on the computer',
    example: 'chatgpt.com',
  })
  redirectHost: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  expiresAt: Date | null;

  @ApiProperty({ description: '«Вся платформа» is offered (platform admin)' })
  platform: boolean;

  @ApiProperty({ type: () => ConsentBrandOptionDto, isArray: true })
  brands: ConsentBrandOptionDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Back to the program with error=access_denied («Вернуться к ИИ-агенту»); null when there is nowhere to return',
  })
  denyUrl: string | null;

  static from(view: ConsentRequestView): ConsentRequestResponseDto {
    const dto = new ConsentRequestResponseDto();
    dto.state = view.state;
    dto.clientName = view.clientName;
    dto.redirectHost = view.redirectHost;
    dto.expiresAt = view.expiresAt;
    dto.platform = view.platform;
    dto.brands = view.brands.map(ConsentBrandOptionDto.from);
    dto.denyUrl = view.denyUrl;
    return dto;
  }
}
