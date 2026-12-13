import { BookingFormThemeDto } from '../dto/booking-form-theme.dto.js';

/** How the guest booking screen looks and where «Записаться снова» leads. */
export interface ClientBookingChannel {
  bookingPageSlug: string | null;
  theme: BookingFormThemeDto;
  showStaff: boolean;
}
