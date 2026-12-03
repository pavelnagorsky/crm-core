import { ApiProperty } from '@nestjs/swagger';
import { StaffAssignments } from '../../../shared/scheduling/decorators/staff-assignments.decorator.js';
import { StaffAssignmentDto } from '../../../shared/scheduling/dto/staff-assignment.dto.js';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';
import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import { CERTIFICATE_CODE_INPUT_MAX_LENGTH } from '../../loyalty/constants/loyalty.constants.js';
import { PromoCodeField } from '../decorators/promo-code-field.decorator.js';

/** The contact rule of the request's own DTO class; a manual booking may omit the client. */
function requiresClientContacts(dto: CreateBookingDto): boolean {
  const rule = (dto.constructor as Partial<typeof CreateBookingDto>)
    .requiresClientContacts;
  return rule ? rule(dto) : true;
}

export class CreateBookingDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'Reuse for retries of the same public booking request; generate a new key when the request changes',
  })
  @IsOptional()
  @IsUUID()
  idempotencyKey?: string;

  @StaffAssignments()
  staffAssignments?: StaffAssignmentDto[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    deprecated: true,
  })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiProperty({ type: String, format: 'uuid', isArray: true, required: false })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MULTI_SERVICE_MAX_ITEMS)
  @IsUUID(undefined, { each: true })
  serviceIds?: string[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  bundleId?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiProperty({
    type: String,
    example: '2026-09-20T10:00:00',
    description: 'Local datetime in business timezone, no offset',
  })
  @IsLocalDateTime()
  startAt: string;

  @ApiProperty({ type: String, maxLength: 100 })
  @ValidateIf(
    (dto: CreateBookingDto) =>
      requiresClientContacts(dto) || dto.firstName !== undefined,
  )
  @IsString()
  @MaxLength(100)
  firstName: string;

  @ApiProperty({
    type: String,
    maxLength: 100,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string | null;

  @ValidateIf(
    (dto: CreateBookingDto) =>
      requiresClientContacts(dto) || dto.phone !== undefined,
  )
  @IsPhone()
  phone: string;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiProperty({
    type: String,
    maxLength: 1000,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @PromoCodeField()
  promoCode?: string;

  @ApiProperty({
    type: String,
    maxLength: CERTIFICATE_CODE_INPUT_MAX_LENGTH,
    required: false,
    nullable: true,
    description:
      'Gift certificate code as the guest typed it (K7M-4QX2, case, spaces and hyphens do not matter). Stored as 7 characters when the certificate exists and is ACTIVE at the location; otherwise 409 CERTIFICATE_NOT_USABLE { status } and nothing is created. The price of the booking does not change: the certificate is spent at payment (docs/loyalty-stage1-api.md, section 7)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(CERTIFICATE_CODE_INPUT_MAX_LENGTH)
  certificateCode?: string | null;

  /** Whether firstName and phone must be sent; an online guest always gives them. */
  static requiresClientContacts(_dto: CreateBookingDto): boolean {
    return true;
  }
}
