import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';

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
}
