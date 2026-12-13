import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MailingTextType } from '../enums/mailing-text-type.enum.js';
import { MailingPromotionChoiceDto } from './mailing-promotion-choice.dto.js';

/** «Отправить себе»: the text as it is in the dialog, to the phone of the staff profile. */
export class SendMailingTestDto {
  @ApiProperty({ enum: MailingTextType, enumName: 'MailingTextType' })
  @IsEnum(MailingTextType)
  type: MailingTextType;

  @ApiProperty({ type: String, nullable: true, maxLength: 300, description: 'Null - the default text of the type' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  text: string | null;

  @ApiProperty({ type: String, format: 'uuid', description: 'The sending location' })
  @IsUUID()
  locationId: string;

  @ApiProperty({ type: [MailingPromotionChoiceDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => MailingPromotionChoiceDto)
  promotions: MailingPromotionChoiceDto[];
}
