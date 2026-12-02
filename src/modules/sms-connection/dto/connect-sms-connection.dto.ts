import { ApiProperty } from '@nestjs/swagger';
import { SmsProviderKind } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class ConnectSmsConnectionDto {
  @ApiProperty({ enum: SmsProviderKind, enumName: 'SmsProviderKind' })
  @IsEnum(SmsProviderKind)
  provider: SmsProviderKind;

  @ApiProperty({ type: String, maxLength: 100 })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  login: string;

  @ApiProperty({
    type: String,
    maxLength: 200,
    required: false,
    description:
      'Omit to keep the stored one: allowed only for the same provider and login',
  })
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  secret?: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: 25,
    description: 'A ready name from check; null: no name yet, nothing is sent',
  })
  @ValidateIf((_dto: unknown, value: unknown) => value !== null)
  @IsString()
  @IsNotEmpty()
  @MaxLength(25)
  sender: string | null;
}
