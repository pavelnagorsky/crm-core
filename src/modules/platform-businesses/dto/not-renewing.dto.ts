import { ApiProperty } from '@nestjs/swagger';
import { PlatformLeaveReason } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class NotRenewingDto {
  @ApiProperty({ enum: PlatformLeaveReason, enumName: 'PlatformLeaveReason' })
  @IsEnum(PlatformLeaveReason)
  reason: PlatformLeaveReason;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
