import { ApiProperty } from '@nestjs/swagger';
import { PlatformAttentionReason } from '@prisma/client';
import { IsEnum, IsUUID } from 'class-validator';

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
}
