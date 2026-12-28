import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ClientBotPressOrigin } from '../enums/client-bot-press-origin.enum.js';
import { ClientBotEvent } from '../interfaces/client-bot-update.interface.js';
import { ClientPressDto } from './client-press.dto.js';

const only =
  (...types: ClientBotEventType[]) =>
  ({ type }: ClientBotEventDto) =>
    types.includes(type);

/** One of the shapes of docs/client-bot-api.md, by `type`. */
export class ClientBotEventDto {
  @ApiProperty({ enum: ClientBotEventType, enumName: 'ClientBotEventType' })
  @IsEnum(ClientBotEventType)
  type: ClientBotEventType;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'Everything except blocked and unblocked',
  })
  @ValidateIf(
    ({ type }: ClientBotEventDto) =>
      type !== ClientBotEventType.BLOCKED &&
      type !== ClientBotEventType.UNBLOCKED,
  )
  @IsInt()
  @Min(1)
  @Max(2 ** 31 - 1)
  messageId: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string | null;

  @ApiPropertyOptional()
  @ValidateIf(only(ClientBotEventType.TEXT))
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  text: string;

  @ApiPropertyOptional()
  @ValidateIf(only(ClientBotEventType.CONTACT))
  @IsString()
  @MaxLength(32)
  phone: string;

  @ApiPropertyOptional({
    type: 'integer',
    format: 'int64',
    nullable: true,
    description: 'Whose contact it is; null: not a user of Telegram',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  userId?: number | null;

  @ApiPropertyOptional()
  @ValidateIf(only(ClientBotEventType.PHOTO))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  photoId: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  caption?: string | null;

  @ApiPropertyOptional({ type: () => ClientPressDto })
  @ValidateIf(only(ClientBotEventType.PRESS))
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => ClientPressDto)
  press: ClientPressDto;

  @ApiPropertyOptional({
    enum: ClientBotPressOrigin,
    enumName: 'ClientBotPressOrigin',
  })
  @ValidateIf(only(ClientBotEventType.PRESS))
  @IsEnum(ClientBotPressOrigin)
  from: ClientBotPressOrigin;

  static toEvent(dto: ClientBotEventDto): ClientBotEvent {
    const { type, messageId } = dto;
    switch (type) {
      case ClientBotEventType.START:
        return { type, code: dto.code || null, messageId };
      case ClientBotEventType.TEXT:
        return { type, text: dto.text, messageId };
      case ClientBotEventType.CONTACT:
        return {
          type,
          phone: dto.phone,
          userId: dto.userId ? BigInt(dto.userId) : null,
          messageId,
        };
      case ClientBotEventType.PHOTO:
        return {
          type,
          photoId: dto.photoId,
          caption: dto.caption || null,
          messageId,
        };
      case ClientBotEventType.OTHER:
        return { type, messageId };
      case ClientBotEventType.PRESS: {
        const press = ClientPressDto.toPress(dto.press);
        if (!press) throw new BadRequestException();
        return { type, press, from: dto.from, messageId };
      }
      case ClientBotEventType.BLOCKED:
      case ClientBotEventType.UNBLOCKED:
        return { type };
    }
  }
}
