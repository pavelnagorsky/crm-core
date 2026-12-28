import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { TrafficTouchDto } from '../../booking-traffic/dto/traffic-touch.dto.js';

/** Where an online booking came from: the page and the link the guest followed. */
export class HistoryOnlineSourceDto extends PickType(TrafficTouchDto, [
  'utmSource',
  'utmMedium',
  'utmCampaign',
  'referrerHost',
] as const) {
  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  bookingPageId?: string;
}
