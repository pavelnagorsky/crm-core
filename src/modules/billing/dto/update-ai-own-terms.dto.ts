import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsObject,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { AiOwnPackDto } from './ai-own-pack.dto.js';
import { BillingReasonDto } from './billing-reason.dto.js';

/** Terms of the AI for clients agreed for one business. */
export class UpdateAiOwnTermsDto extends BillingReasonDto {
  @ApiProperty({
    type: () => AiOwnPackDto,
    nullable: true,
    description: 'From the next payment; null: the packs everybody has',
  })
  @ValidateIf((_, value) => value !== null)
  @IsObject()
  @ValidateNested()
  @Type(() => AiOwnPackDto)
  pack: AiOwnPackDto | null;

  @ApiProperty({ description: 'false: the AI is off, its term goes on' })
  @IsBoolean()
  enabled: boolean;
}
