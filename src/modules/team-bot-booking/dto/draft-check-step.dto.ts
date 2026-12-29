import { ApiProperty } from '@nestjs/swagger';
import { ShownPhoneDto } from '../../team-bot/dto/shown-phone.dto.js';
import { ClientHears } from '../enums/client-hears.enum.js';
import { DraftCheckLineDto } from './draft-check-line.dto.js';

export class DraftCheckStepDto {
  @ApiProperty({ example: '15:30' })
  endTime: string;

  @ApiProperty({ type: () => DraftCheckLineDto, isArray: true })
  lines: DraftCheckLineDto[];

  @ApiProperty({ example: '45,00 BYN' })
  total: string;

  @ApiProperty({ type: () => ShownPhoneDto, nullable: true })
  phone: ShownPhoneDto | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The typed name when the typed number belongs to a client who is called otherwise',
  })
  typedName: string | null;

  @ApiProperty({ description: 'The client is in the black list' })
  banned: boolean;

  @ApiProperty({
    enum: ClientHears,
    enumName: 'BookingDraftClientHears',
    nullable: true,
    description: 'How the client is told; null: they are not',
  })
  clientHears: ClientHears | null;

  @ApiProperty({ description: 'There is a service to add' })
  canAddService: boolean;

  @ApiProperty({ description: 'There is more than one master to choose from' })
  canChooseStaff: boolean;

  @ApiProperty({ description: 'The length can be changed: an hourly service' })
  canChooseDuration: boolean;
}
