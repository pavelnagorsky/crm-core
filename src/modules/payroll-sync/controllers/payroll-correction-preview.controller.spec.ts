import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { booking } from '../../bookings/testing/factories/booking.factory.js';
import { StaffAccessService } from '../../staff/services/staff-access.service.js';
import { PayrollCorrectionPreviewRequestDto } from '../dto/payroll-correction-preview-request.dto.js';
import { PayrollCorrectionPreviewController } from './payroll-correction-preview.controller.js';

const LOCATION = 'location-1';

function setup() {
  const current = booking({
    locationId: LOCATION,
    status: BookingStatus.COMPLETED,
  });
  const draft = { ...current, deletedAt: new Date() };
  const bookings = {
    findByIdInLocation: vi.fn().mockResolvedValue(current),
    draftUpdate: vi.fn().mockResolvedValue(draft),
    draftStatus: vi.fn().mockReturnValue(draft),
    draftCancel: vi.fn().mockReturnValue(draft),
    draftDelete: vi.fn().mockReturnValue(draft),
  };
  const previews = {
    preview: vi.fn().mockResolvedValue([
      {
        staffId: 'anna',
        staffName: 'Анна',
        amount: new Prisma.Decimal('-15'),
        placedOn: '2026-12-05',
        correctsEarnedOn: '2026-11-28',
      },
    ]),
  };
  const access = new BookingAccessService(
    new StaffAccessService({ resolveOwnProfile: vi.fn() } as never),
  );
  const controller = new PayrollCorrectionPreviewController(
    bookings as never,
    access,
    previews as never,
  );
  return { controller, bookings, previews, current, draft };
}

function request(
  body: Partial<PayrollCorrectionPreviewRequestDto>,
): PayrollCorrectionPreviewRequestDto {
  return { bookingId: 'booking-1', ...body } as PayrollCorrectionPreviewRequestDto;
}

describe('PayrollCorrectionPreviewController', () => {
  it('previews the action on the booking as the action would leave it', async () => {
    const { controller, bookings, previews, current, draft } = setup();

    const response = await controller.preview(
      LOCATION,
      request({ cancel: true }),
      tokenPayload('MANAGER', LOCATION),
    );

    expect(bookings.findByIdInLocation).toHaveBeenCalledWith(LOCATION, 'booking-1');
    expect(bookings.draftCancel).toHaveBeenCalledWith(current);
    expect(previews.preview).toHaveBeenCalledWith(current, draft);
    expect(response.responseValue).toEqual({
      corrections: [
        {
          staffId: 'anna',
          staffName: 'Анна',
          amount: '-15.00',
          placedOn: '2026-12-05',
          correctsEarnedOn: '2026-11-28',
        },
      ],
    });
  });

  it('routes update and reschedule to the edit, status to the status change', async () => {
    const { controller, bookings, current } = setup();
    const token = tokenPayload('MANAGER', LOCATION);
    const edit = { notes: 'Чай' };

    await controller.preview(LOCATION, request({ update: edit as never }), token);
    await controller.preview(LOCATION, request({ reschedule: edit as never }), token);
    await controller.preview(
      LOCATION,
      request({ status: BookingStatus.NO_SHOW }),
      token,
    );

    expect(bookings.draftUpdate).toHaveBeenCalledTimes(2);
    expect(bookings.draftUpdate).toHaveBeenCalledWith(current, edit);
    expect(bookings.draftStatus).toHaveBeenCalledWith(current, BookingStatus.NO_SHOW);
  });

  it('needs exactly one action', async () => {
    const { controller, bookings } = setup();
    const token = tokenPayload('MANAGER', LOCATION);
    await expect(
      controller.preview(LOCATION, request({}), token),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.preview(LOCATION, request({ cancel: true, delete: true }), token),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(bookings.findByIdInLocation).not.toHaveBeenCalled();
  });

  it('checks the permissions of the action', async () => {
    const { controller, previews } = setup();
    // A manager cannot delete visits, the owner can.
    await expect(
      controller.preview(
        LOCATION,
        request({ delete: true }),
        tokenPayload('MANAGER', LOCATION),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(previews.preview).not.toHaveBeenCalled();
    await expect(
      controller.preview(LOCATION, request({ delete: true }), tokenPayload('OWNER', LOCATION)),
    ).resolves.toBeDefined();
  });
});
