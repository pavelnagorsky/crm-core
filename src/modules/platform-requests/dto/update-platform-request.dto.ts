import { ApiProperty } from '@nestjs/swagger';
import { PlatformRequestStatus } from '@prisma/client';
import { IsEnum, IsUUID, ValidateIf } from 'class-validator';
import { RequestChanges } from '../interfaces/request-changes.interface.js';

const isPassed = (_: unknown, value: unknown) => value !== undefined;
/** Null clears the link. */
const isFilled = (_: unknown, value: unknown) =>
  value !== undefined && value !== null;

export class UpdatePlatformRequestDto implements RequestChanges {
  @ApiProperty({
    enum: PlatformRequestStatus,
    enumName: 'PlatformRequestStatus',
    required: false,
  })
  @ValidateIf(isPassed)
  @IsEnum(PlatformRequestStatus)
  status?: PlatformRequestStatus;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'The person; their only business comes along when none is chosen. Null: no person',
  })
  @ValidateIf(isFilled)
  @IsUUID()
  userId?: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description: 'Null: no business',
  })
  @ValidateIf(isFilled)
  @IsUUID()
  brandId?: string | null;

  @ApiProperty({
    required: false,
    format: 'uuid',
    description: '«Это не он»: the person is not offered again',
  })
  @ValidateIf(isPassed)
  @IsUUID()
  dismissUserId?: string;
}
