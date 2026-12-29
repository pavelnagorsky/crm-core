import { ApiProperty } from '@nestjs/swagger';
import { ClientInviteMarkKind } from '@prisma/client';
import { ShownPhoneDto } from '../../team-bot/dto/shown-phone.dto.js';
import { InviteDetails } from '../interfaces/invite-details.interface.js';
import { InviteReasonDto } from './invite-reason.dto.js';
import { InviteStaffDto } from './invite-staff.dto.js';

export class InviteDetailsDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Анна Ковалёва' })
  name: string;

  @ApiProperty({ type: () => ShownPhoneDto })
  phone: ShownPhoneDto;

  @ApiProperty({ format: 'date', description: 'Today for a past day' })
  day: string;

  @ApiProperty({ format: 'date' })
  today: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  lastVisit: string | null;

  @ApiProperty({
    type: () => InviteStaffDto,
    nullable: true,
    description: 'Null: their master has no free time that day',
  })
  staff: InviteStaffDto | null;

  @ApiProperty({
    type: () => InviteReasonDto,
    nullable: true,
    description: 'Null: it is too early to invite',
  })
  reason: InviteReasonDto | null;

  @ApiProperty({
    description: 'Has a booking ahead or an unfinished visit today',
  })
  isBooked: boolean;

  @ApiProperty({
    description: 'Banned or opted out of mailings: there is no text',
  })
  refusesInvites: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The text for the client, up to 256 characters',
  })
  text: string | null;

  @ApiProperty({
    enum: ClientInviteMarkKind,
    enumName: 'ClientInviteMarkKind',
    nullable: true,
  })
  mark: ClientInviteMarkKind | null;

  static from({ place, mark, ...details }: InviteDetails): InviteDetailsDto {
    return {
      ...details,
      day: place.day,
      today: place.today,
      mark: mark?.kind ?? null,
    };
  }
}
