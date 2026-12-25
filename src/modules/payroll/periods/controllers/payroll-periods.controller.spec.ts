import {
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BusinessRole } from '@prisma/client';
import { Readable } from 'node:stream';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { PermissionGuard } from '../../../auth/guards/permission.guard.js';
import {
  authorizeTestToken,
  tokenPayload,
} from '../../../auth/testing/factories/token-payload.factory.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { PayrollPeriodsController } from './payroll-periods.controller.js';

const OWN_CARDS: Record<string, string> = {
  'location-1': 'anna',
  'location-2': 'anna-2',
};

describe('Payslip export access', () => {
  const payroll = { findById: vi.fn() };
  const reports = { exportPayslips: vi.fn(), exportVedomost: vi.fn() };
  const staff = {
    resolveOwnProfile: vi.fn((locationId: string) =>
      Promise.resolve({ id: OWN_CARDS[locationId] }),
    ),
  };
  const res = { setHeader: vi.fn() };
  const controller = new PayrollPeriodsController(
    payroll as never,
    reports as never,
    {} as never,
    new StaffAccessService(staff as never),
  );
  const guard = new PermissionGuard(new Reflector());

  /** The request as the API runs it: the permission guard, then the handler. */
  async function download(
    token: TokenPayloadDto,
    staffId?: string,
    locationId = 'location-1',
  ) {
    passGuard('exportPayslips', token, locationId);
    return controller.exportPayslips(
      locationId,
      'period-1',
      { staffId },
      token,
      res,
    );
  }

  function passGuard(
    handler: 'exportPayslips' | 'exportVedomost',
    user: TokenPayloadDto,
    locationId: string,
  ) {
    return guard.canActivate({
      getHandler: () => PayrollPeriodsController.prototype[handler],
      getClass: () => PayrollPeriodsController,
      switchToHttp: () => ({
        getRequest: () => ({ user, params: { locationId } }),
      }),
    } as unknown as ExecutionContext);
  }

  function periodOf(locationId: string, ...staffIds: string[]) {
    payroll.findById.mockResolvedValue({
      id: 'period-1',
      locationId,
      results: staffIds.map((staffId) => ({ staffId })),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    periodOf('location-1', 'anna', 'boris');
    reports.exportPayslips.mockImplementation(() =>
      Promise.resolve({ stream: Readable.from([]), filename: 'p.xlsx' }),
    );
  });

  it('gives a master their own payslip', async () => {
    await download(tokenPayload(BusinessRole.STAFF), 'anna');
    expect(staff.resolveOwnProfile).toHaveBeenCalledWith(
      'location-1',
      'user-1',
    );
    expect(reports.exportPayslips).toHaveBeenCalledWith(
      'period-1',
      undefined,
      'anna',
    );
  });

  it.each([
    ['of a colleague', 'boris'],
    ['of everyone, without staffId', undefined],
  ])('refuses a master the payslip %s', async (_, staffId) => {
    await expect(
      download(tokenPayload(BusinessRole.STAFF), staffId),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(payroll.findById).not.toHaveBeenCalled();
    expect(reports.exportPayslips).not.toHaveBeenCalled();
  });

  it('hides a period without a result of the master', async () => {
    periodOf('location-1', 'boris');
    await expect(
      download(tokenPayload(BusinessRole.STAFF), 'anna'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(reports.exportPayslips).not.toHaveBeenCalled();
  });

  it('refuses a master a location they do not work in', async () => {
    await expect(
      download(tokenPayload(BusinessRole.STAFF), 'anna', 'location-2'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(reports.exportPayslips).not.toHaveBeenCalled();
  });

  it('keeps the cards of a master of two locations apart', async () => {
    const token = authorizeTestToken({
      ...tokenPayload(BusinessRole.STAFF),
      locationMemberships: ['location-1', 'location-2'].map((locationId) => ({
        locationId,
        brandId: 'brand-1',
        role: BusinessRole.STAFF,
      })),
    });
    await expect(download(token, 'anna', 'location-2')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      download(token, 'anna-2', 'location-2'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(reports.exportPayslips).not.toHaveBeenCalled();
  });

  it.each([['boris'], [undefined]])(
    'lets a manager export any payslip (staffId: %s)',
    async (staffId) => {
      await download(tokenPayload(BusinessRole.MANAGER), staffId);
      expect(reports.exportPayslips).toHaveBeenCalledWith(
        'period-1',
        undefined,
        staffId,
      );
      expect(staff.resolveOwnProfile).not.toHaveBeenCalled();
    },
  );

  it('keeps the payment statement closed to a master', () => {
    expect(() =>
      passGuard(
        'exportVedomost',
        tokenPayload(BusinessRole.STAFF),
        'location-1',
      ),
    ).toThrow(ForbiddenException);
  });
});
