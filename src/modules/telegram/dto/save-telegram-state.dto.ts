import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { TelegramScreenStateDto } from './telegram-screen-state.dto.js';

/** What the bot asks to remember about its chat with the person. */
export class SaveTelegramStateDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The chosen location of the current business',
  })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional({
    type: () => TelegramScreenStateDto,
    description: 'The screen the person has just opened',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => TelegramScreenStateDto)
  screen?: TelegramScreenStateDto;

  @ApiPropertyOptional({ description: 'The menu the chat has now' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  menuVersion?: number;
}
