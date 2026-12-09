import { ForbiddenException } from '@nestjs/common';
import { Claim } from '../../access/enums/claim.enum.js';
import { DiscountChoiceMode } from '../../pricing/engine/enums/discount-choice-mode.enum.js';
import { Write, removeGrant } from '../../access/utils/permission.js';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { StaffAccessService } from '../../staff/services/staff-access.service.js';
import { BookingPricingRequestDto } from '../dto/booking-pricing-request.dto.js';
import { ManualCreateBookingDto } from '../dto/manual-create-booking.dto.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingSetupController } from './booking-setup.controller.js';

describe('Manual booking API permissions', () => {
  const create = {
    createManual: vi.fn().mockResolvedValue({ id: 'booking' }),
  };
  const staff = {
    resolveOwnProfile: vi.fn().mockResolvedValue({ id: 'anna' }),
  };
  const controller = new BookingsController(
    {} as never,
    create as never,
    {} as never,
    {} as never,
    new BookingAccessService(new StaffAccessService(staff as never)),
    {} as never,
    {} as never,
    {} as never,
    {
      pendingNotice: vi.fn().mockResolvedValue(null),
      pendingNotices: vi.fn().mockResolvedValue(new Map()),
      expectedNoticeOnCreate: vi.fn().mockResolvedValue(null),
      expectedNoticeAfterEdit: vi.fn().mockResolvedValue(null),
      expectedNoticeOnCancel: vi.fn().mockResolvedValue(null),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  beforeEach(() => vi.clearAllMocks());

  it('rejects a custom price before creating the booking', async () => {
    const dto = {
      products: [{ customUnitPrice: '5' }],
    } as ManualCreateBookingDto;
    await expect(
      controller.createManual('location-1', dto, tokenPayload('STAFF')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(create.createManual).not.toHaveBeenCalled();
  });

  it('rejects a product discount pick without sale.price.override', async () => {
    const dto = {
      products: [
        {
          productId: 'product',
          quantity: '1',
          promotion: { mode: DiscountChoiceMode.NONE },
        },
      ],
    } as ManualCreateBookingDto;
    await expect(
      controller.createManual('location-1', dto, tokenPayload('STAFF')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(create.createManual).not.toHaveBeenCalled();
  });

  it('rejects adding products when order editing was disabled', async () => {
    const token = tokenPayload('MANAGER');
    removeGrant(token.permissions!['L:location-1'], Write(Claim.ORDER));
    const dto = {
      products: [{ productId: 'product', quantity: '1' }],
    } as ManualCreateBookingDto;
    await expect(
      controller.createManual('location-1', dto, token),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(create.createManual).not.toHaveBeenCalled();
  });

  it('allows booking without client or order management for a manager', async () => {
    const token = tokenPayload('MANAGER');
    removeGrant(token.permissions!['L:location-1'], Write(Claim.ORDER));
    removeGrant(token.permissions!['G:brand-1'], Write(Claim.CLIENT));
    const dto = {} as ManualCreateBookingDto;
    await controller.createManual('location-1', dto, token);
    expect(create.createManual).toHaveBeenCalledWith(
      'location-1',
      dto,
      expect.objectContaining({ id: token.sub }),
      { ownStaffId: undefined, canOverridePrice: true, canAdjustStock: true },
    );
    expect(staff.resolveOwnProfile).not.toHaveBeenCalled();
  });

  it('lets a master create a booking limited to their own staff profile', async () => {
    const token = tokenPayload('STAFF');
    const dto = {} as ManualCreateBookingDto;
    await controller.createManual('location-1', dto, token);
    expect(staff.resolveOwnProfile).toHaveBeenCalledWith(
      'location-1',
      token.sub,
    );
    expect(create.createManual).toHaveBeenCalledWith(
      'location-1',
      dto,
      expect.objectContaining({ id: token.sub }),
      { ownStaffId: 'anna', canOverridePrice: false, canAdjustStock: false },
    );
  });

  it('rejects a master without an active staff profile', async () => {
    staff.resolveOwnProfile.mockRejectedValueOnce(
      new ForbiddenException('An active staff profile is required'),
    );
    await expect(
      controller.createManual(
        'location-1',
        {} as ManualCreateBookingDto,
        tokenPayload('STAFF'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(create.createManual).not.toHaveBeenCalled();
  });
});

describe('Booking price preview access', () => {
  const create = { price: vi.fn().mockResolvedValue({}) };
  const controller = new BookingSetupController(
    {} as never,
    create as never,
    { createStaffId: vi.fn().mockResolvedValue(undefined) } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  beforeEach(() => vi.clearAllMocks());

  it('rejects the edited booking from a guest', async () => {
    const dto = { bookingId: 'booking-1' } as BookingPricingRequestDto;
    await expect(
      controller.priceBooking('location-1', dto, null, undefined),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(create.price).not.toHaveBeenCalled();
  });

  it('passes the edited booking on from the cabinet', async () => {
    const dto = { bookingId: 'booking-1' } as BookingPricingRequestDto;
    await controller
      .priceBooking('location-1', dto, tokenPayload('MANAGER'), undefined)
      .catch(() => undefined);
    expect(create.price).toHaveBeenCalledWith('location-1', dto, {
      cabinet: true,
      canReadPurchaseCost: true,
      ownStaffId: undefined,
    });
  });
});
