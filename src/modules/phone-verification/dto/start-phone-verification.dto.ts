import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { PhoneCodePurpose } from '../enums/phone-code-purpose.enum.js';

export class StartPhoneVerificationDto {
  @IsPhone()
  phone: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Send a new code for this verification',
  })
  @IsOptional()
  @IsUUID()
  verificationId?: string;

  @ApiProperty({
    enum: PhoneCodePurpose,
    enumName: 'PhoneCodePurpose',
    required: false,
    default: PhoneCodePurpose.BOOKING,
    description:
      'BOOKING: the location must take online bookings. GUEST_PAGE («Мои записи»): it must have a published page, closed for booking or not; its daily limit is apart, and it stops before the platform limit so that bookings keep the rest.',
  })
  // Not IsOptional: a null would skip the check and never get the default.
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(PhoneCodePurpose)
  purpose: PhoneCodePurpose = PhoneCodePurpose.BOOKING;
}
