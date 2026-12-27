import { ApiProperty } from '@nestjs/swagger';
import { BusinessType } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';

/** Filters of the business list; the tabs count with the same ones. */
export class PlatformBusinessFilterDto {
  @ApiProperty({
    required: false,
    description: 'Name, legal name, owner, email, phone or taxpayer number',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({
    enum: BusinessType,
    enumName: 'BusinessType',
    isArray: true,
    required: false,
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsEnum(BusinessType, { each: true })
  businessType?: BusinessType[];

  @ApiProperty({ type: String, isArray: true, required: false })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  city?: string[];

  @ApiProperty({
    enum: PlatformSubscriptionMark,
    enumName: 'PlatformSubscriptionMark',
    isArray: true,
    required: false,
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsEnum(PlatformSubscriptionMark, { each: true })
  subscription?: PlatformSubscriptionMark[];

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Only businesses without any phone',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  noPhone?: boolean;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  includeTest?: boolean;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  includeDeleted?: boolean;

  @ApiProperty({ required: false, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  createdFrom?: string;

  @ApiProperty({
    required: false,
    format: 'date-time',
    description: 'Included',
  })
  @IsOptional()
  @IsDateString()
  createdTo?: string;
}
