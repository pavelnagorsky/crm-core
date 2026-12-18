import { BookingFormThemeDto } from '../dto/booking-form-theme.dto.js';

/** How the guest booking screen looks and where «Записаться снова» leads. */
export interface ClientBookingChannel {
  /** After /b/: `slug`, or `slug/bookingSlug` in a network page. */
  bookingPagePath: string | null;
  theme: BookingFormThemeDto;
  showStaff: boolean;
  showResources: boolean;
}
