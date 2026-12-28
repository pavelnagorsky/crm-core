import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AiFeature, AiNoticeKind, StaffNotificationKind } from '@prisma/client';
import { StaffNotificationAiRequestsDto } from './staff-notification-ai-requests.dto.js';

/** AI_NOTICE: the requests to the AI, or the dialogues of the AI for clients, run out. */
export class StaffNotificationAiDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.AI_NOTICE] })
  kind: typeof StaffNotificationKind.AI_NOTICE;

  @ApiPropertyOptional({
    enum: AiFeature,
    enumName: 'AiFeature',
    description: 'Absent: the AI of the team',
  })
  feature?: AiFeature;

  @ApiProperty({ enum: AiNoticeKind, enumName: 'AiNoticeKind' })
  notice: AiNoticeKind;

  @ApiProperty({ type: () => StaffNotificationAiRequestsDto })
  requests: StaffNotificationAiRequestsDto;
}
