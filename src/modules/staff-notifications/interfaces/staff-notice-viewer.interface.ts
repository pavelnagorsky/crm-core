import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';

/** The reader of a Telegram card with their access now. */
export interface StaffNoticeViewer {
  principal: TokenPayloadDto;
  bookings: 'ALL' | 'OWN' | null;
}
