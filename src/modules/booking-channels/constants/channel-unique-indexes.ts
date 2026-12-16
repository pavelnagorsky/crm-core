import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ChannelUniqueIndex } from '../interfaces/channel-unique-index.interface.js';

export const BOOKING_PAGE_SLUG_INDEX: ChannelUniqueIndex = {
  field: 'slug',
  index: 'BookingPage_slug_key',
  code: ErrorCode.BOOKING_PAGE_SLUG_TAKEN,
};

export const BOOKING_WIDGET_TITLE_INDEX: ChannelUniqueIndex = {
  field: 'titleKey',
  index: 'BookingWidget_locationId_titleKey_key',
  code: ErrorCode.BOOKING_WIDGET_TITLE_EXISTS,
};
