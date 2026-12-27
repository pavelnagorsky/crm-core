import { ApiProperty } from '@nestjs/swagger';
import { SignUpMethod, TrafficSource } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { PlatformUserOrderBy } from '../enums/platform-user-order-by.enum.js';
import { PlatformUserSegment } from '../enums/platform-user-segment.enum.js';

export class PlatformUsersRequestDto extends PaginationRequestDto<PlatformUserOrderBy> {
  @ApiProperty({
    enum: PlatformUserOrderBy,
    enumName: 'PlatformUserOrderBy',
    default: PlatformUserOrderBy.CREATED_AT,
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformUserOrderBy)
  declare orderBy?: PlatformUserOrderBy;

  @ApiProperty({ required: false, description: 'Name, email or phone' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({
    enum: PlatformUserSegment,
    enumName: 'PlatformUserSegment',
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformUserSegment)
  segment?: PlatformUserSegment;

  @ApiProperty({
    enum: SignUpMethod,
    enumName: 'SignUpMethod',
    isArray: true,
    required: false,
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsEnum(SignUpMethod, { each: true })
  signUpMethod?: SignUpMethod[];

  @ApiProperty({
    enum: TrafficSource,
    enumName: 'TrafficSource',
    isArray: true,
    required: false,
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsEnum(TrafficSource, { each: true })
  signUpSource?: TrafficSource[];

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  emailConfirmed?: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Registered by invitation',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  invited?: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Platform administrators',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  admins?: boolean;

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
