import { ApiProperty } from '@nestjs/swagger';
import { PlatformAttentionReason } from '@prisma/client';
import { SnoozedSignal } from '../interfaces/snoozed-signal.interface.js';

export class SnoozedAttentionDto {
  @ApiProperty({ format: 'uuid' })
  subjectId: string;

  @ApiProperty({
    enum: PlatformAttentionReason,
    enumName: 'PlatformAttentionReason',
  })
  reason: PlatformAttentionReason;

  @ApiProperty({ description: 'Goes back when the reason is shown again' })
  marker: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ description: 'A business; false: a person' })
  isBusiness: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  until: Date;

  static fromSignal(signal: SnoozedSignal): SnoozedAttentionDto {
    const { business, user } = signal;
    return Object.assign(new SnoozedAttentionDto(), {
      subjectId: signal.subjectId,
      reason: signal.reason,
      marker: signal.marker,
      name: business?.name ?? user?.name ?? user?.email ?? null,
      isBusiness: business !== null,
      until: signal.until,
    });
  }
}
