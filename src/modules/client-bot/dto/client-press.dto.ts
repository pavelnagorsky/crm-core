import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ClientPress } from '../interfaces/client-press.type.js';

const PLAIN = [
  'book',
  'bookings',
  'contacts',
  'admin',
  'locations',
  'forget',
  'forgetYes',
  'forgetNo',
] as const;
const WITH_ID = [
  'confirm',
  'otherTime',
  'noAbonement',
  'otherPerson',
  'rename',
  'open',
  'move',
  'cancel',
  'cancelYes',
  'keep',
  'showAdmin',
  'askMove',
  'askCancel',
  'late',
  'backToVisit',
] as const;

/** What a button does. A button that lacks a part it needs is an unknown one. */
export class ClientPressDto {
  @ApiProperty({ enum: [...PLAIN, ...WITH_ID, 'choice'] })
  @IsIn([...PLAIN, ...WITH_ID, 'choice'])
  do: ClientPress['do'];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiPropertyOptional({ type: 'integer' })
  @IsOptional()
  @IsInt()
  @Min(0)
  // Telegram shows no more than 100 buttons under a message.
  @Max(99)
  index?: number;

  /** Null: a part is missing. */
  static toPress(dto: ClientPressDto): ClientPress | null {
    const { id, index } = dto;
    const plain = PLAIN.find((name) => name === dto.do);
    if (plain) return { do: plain };
    if (!id) return null;
    const named = WITH_ID.find((name) => name === dto.do);
    if (named) return { do: named, id };
    return index === undefined ? null : { do: 'choice', id, index };
  }
}
