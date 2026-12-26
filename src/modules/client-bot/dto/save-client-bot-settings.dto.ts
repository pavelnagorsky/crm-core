import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { ClientBotSettingsChange } from '../interfaces/client-bot-settings-change.interface.js';

export class SaveClientBotSettingsDto {
  @ApiProperty({ type: String, nullable: true, maxLength: 300 })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  greeting: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: 2000,
    description: 'What the AI may tell clients',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  about: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'A JPG, PNG or WEBP of this business up to 5 MB; null: the logo of the business',
  })
  @IsOptional()
  @IsUUID()
  logoFileId: string | null;

  @ApiProperty()
  @IsBoolean()
  aiEnabled: boolean;

  @ApiProperty()
  @IsBoolean()
  guestCapOff: boolean;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    description: 'Locations that take bookings in the bot',
  })
  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  locationIds: string[];

  static toChange(dto: SaveClientBotSettingsDto): ClientBotSettingsChange {
    return {
      greeting: dto.greeting || null,
      about: dto.about || null,
      logoFileId: dto.logoFileId ?? null,
      aiEnabled: dto.aiEnabled,
      guestCapOff: dto.guestCapOff,
      locationIds: dto.locationIds,
    };
  }
}
