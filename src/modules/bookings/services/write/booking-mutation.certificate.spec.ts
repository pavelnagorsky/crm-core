import { BookingMutationService } from './booking-mutation.service.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { loyaltyStub } from '../../testing/loyalty.stub.js';

type CertificateWrite = (
  old: BookingWithItems,
  dto: UpdateBookingDto,
) => Promise<{ certificateCode?: string | null }>;

function setup() {
  const loyalty = loyaltyStub();
  const service = new BookingMutationService(
    ...(Array(9).fill({}) as [
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
    ]),
    loyalty,
    {} as never,
    {} as never,
    {} as never,
  );
  const write = (
    service as unknown as { certificateWrite: CertificateWrite }
  ).certificateWrite.bind(service);
  return { write, loyalty };
}

const old = {
  locationId: 'location-1',
  certificateCode: 'K7M4QX2',
} as BookingWithItems;

describe('BookingMutationService certificate code', () => {
  it('keeps the code when the request does not mention it', async () => {
    const { write, loyalty } = setup();

    await expect(write(old, {} as UpdateBookingDto)).resolves.toEqual({});
    expect(loyalty.assertCodeForBooking).not.toHaveBeenCalled();
  });

  it('clears the code on null or a blank string without a check', async () => {
    const { write, loyalty } = setup();

    await expect(
      write(old, { certificateCode: null } as UpdateBookingDto),
    ).resolves.toEqual({ certificateCode: null });
    await expect(
      write(old, { certificateCode: '  ' } as UpdateBookingDto),
    ).resolves.toEqual({ certificateCode: null });
    expect(loyalty.assertCodeForBooking).not.toHaveBeenCalled();
  });

  it('does not check again the code that is already on the booking, however it is typed', async () => {
    const { write, loyalty } = setup();

    await expect(
      write(old, { certificateCode: 'k7m-4qx2' } as UpdateBookingDto),
    ).resolves.toEqual({});
    expect(loyalty.assertCodeForBooking).not.toHaveBeenCalled();
  });

  it('checks a different code at the location of the booking and stores it normalized', async () => {
    const { write, loyalty } = setup();

    await expect(
      write(old, { certificateCode: 'ab-12 cd' } as UpdateBookingDto),
    ).resolves.toEqual({ certificateCode: 'AB12CD' });
    expect(loyalty.assertCodeForBooking).toHaveBeenCalledExactlyOnceWith(
      'location-1',
      'ab-12 cd',
    );
  });
});
