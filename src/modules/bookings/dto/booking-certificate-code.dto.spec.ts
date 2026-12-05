import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingResponseDto } from './booking-response.dto.js';
import { ClientBookingResponseDto } from './client-booking-response.dto.js';

function booking(certificateCode: string | null): BookingWithItems {
  return {
    id: 'booking-1',
    locationId: 'location-1',
    startAt: new Date('2026-11-23T10:00:00.000Z'),
    endAt: new Date('2026-11-23T11:00:00.000Z'),
    items: [],
    certificateCode,
  } as unknown as BookingWithItems;
}

describe('certificateCode in booking responses', () => {
  it('shows the stored code with a hyphen, as the client reads it on the certificate', () => {
    expect(
      BookingResponseDto.fromEntity(booking('K7M4QX2'), null).certificateCode,
    ).toBe('K7M-4QX2');
    expect(
      ClientBookingResponseDto.fromBooking(booking('K7M4QX2')).certificateCode,
    ).toBe('K7M-4QX2');
  });

  it('is null when the booking has no certificate', () => {
    expect(
      BookingResponseDto.fromEntity(booking(null), null).certificateCode,
    ).toBeNull();
    expect(
      ClientBookingResponseDto.fromBooking(booking(null)).certificateCode,
    ).toBeNull();
  });
});
