import { ApiProperty } from '@nestjs/swagger';
import { AiNoticeKind, StaffNotificationKind } from '@prisma/client';
import { StaffNotificationAiRequestsDto } from './staff-notification-ai-requests.dto.js';

/** AI_NOTICE: the requests of the brand to the AI run out. */
export class StaffNotificationAiDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.AI_NOTICE] })
  kind: typeof StaffNotificationKind.AI_NOTICE;

  @ApiProperty({ enum: AiNoticeKind, enumName: 'AiNoticeKind' })
  notice: AiNoticeKind;

  @ApiProperty({ type: () => StaffNotificationAiRequestsDto })
  requests: StaffNotificationAiRequestsDto;
}
