import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SmsProviderKind } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class CheckSmsConnectionDto {
  @ApiProperty({ enum: SmsProviderKind, enumName: 'SmsProviderKind' })
  @IsEnum(SmsProviderKind)
  provider: SmsProviderKind;

  @ApiProperty({ type: String, maxLength: 100 })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  login: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: 200,
    description:
      'RocketSMS: md5 of the cabinet password; SMS-Assistent: the API password. Omitted: the stored one, only for the same provider and login (choosing another sender name).',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  secret?: string;
}
