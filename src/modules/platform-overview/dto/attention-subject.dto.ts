import { ApiProperty } from '@nestjs/swagger';
import { PlatformAttentionReason } from '@prisma/client';
import { IsEnum, IsString, IsUUID, MaxLength } from 'class-validator';

export class AttentionSubjectDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Id of the business or the person',
  })
  @IsUUID()
  subjectId: string;

  @ApiProperty({
    enum: PlatformAttentionReason,
    enumName: 'PlatformAttentionReason',
  })
  @IsEnum(PlatformAttentionReason)
  reason: PlatformAttentionReason;

  @ApiProperty({
    maxLength: 64,
    description: 'Tells apart two reasons of one kind: two notes, two ends',
  })
  @IsString()
  @MaxLength(64)
  marker: string;
}
