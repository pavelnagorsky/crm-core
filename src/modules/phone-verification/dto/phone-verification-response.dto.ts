import { ApiProperty } from '@nestjs/swagger';
import { PhoneVerificationReason } from '../enums/phone-verification-reason.enum.js';
import { PhoneVerificationState } from '../enums/phone-verification-state.enum.js';
import { PhoneVerificationResult } from '../interfaces/phone-verification-result.interface.js';

export class PhoneVerificationResponseDto {
  @ApiProperty({
    enum: PhoneVerificationState,
    enumName: 'PhoneVerificationState',
  })
  state: PhoneVerificationState;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Id of the attempt; confirm and the request without a code use it',
  })
  verificationId: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
  })
  expiresAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When a new code may be requested; null: not any more',
  })
  resendAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the booking may be sent as a request without the code',
  })
  canRequestWithoutCodeAt: string | null;

  @ApiProperty({
    enum: PhoneVerificationReason,
    enumName: 'PhoneVerificationReason',
    nullable: true,
  })
  reason: PhoneVerificationReason | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Server clock: the guest device may be off',
  })
  serverTime: string;

  static fromResult(
    this: void,
    result: PhoneVerificationResult,
  ): PhoneVerificationResponseDto {
    return {
      state: result.state,
      verificationId: result.verificationId,
      expiresAt: result.expiresAt?.toISOString() ?? null,
      resendAt: result.resendAt?.toISOString() ?? null,
      canRequestWithoutCodeAt:
        result.canRequestWithoutCodeAt?.toISOString() ?? null,
      reason: result.reason,
      serverTime: new Date().toISOString(),
    };
  }
}
