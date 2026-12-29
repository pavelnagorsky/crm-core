import { StaffKind } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import type { CompensationPlanWithRates } from '../interfaces/compensation-plan-with-rates.interface.js';
import { servicePercentOf } from '../rules/compensation-plan.rules.js';
import { StaffCompensationService } from './staff-compensation.service.js';

describe('servicePercentOf', () => {
  const plan = (
    overrides: Partial<CompensationPlanWithRates> = {},
  ): CompensationPlanWithRates =>
    ({
      id: 'plan',
      serviceCommissionPercent: '30',
      serviceRates: [{ serviceId: 'haircut', commissionPercent: '40' }],
      ...overrides,
    }) as CompensationPlanWithRates;

  it('uses a per-service override when present', () => {
    expect(servicePercentOf(plan(), 'haircut')).toBe('40');
  });

  it('falls back to the default service commission', () => {
    expect(servicePercentOf(plan(), 'massage')).toBe('30');
  });

  it('returns null when neither override nor default exists', () => {
    expect(
      servicePercentOf(
        plan({ serviceCommissionPercent: null, serviceRates: [] }),
        'massage',
      ),
    ).toBe(null);
  });

  it('treats an explicit 0% override as a real rate', () => {
    expect(
      servicePercentOf(
        plan({
          serviceRates: [
            { serviceId: 'intern', commissionPercent: '0' },
          ] as never,
        }),
        'intern',
      ),
    ).toBe('0');
  });
});

describe('StaffCompensationService.replace commission base', () => {
  const actor = { name: 'Owner', role: 'OWNER' } as never;

  function setup(kind: StaffKind = StaffKind.PERSON) {
    const create = vi.fn(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'plan-1', salaryMode: 'ADDITIVE', ...data }),
    );
    const tx = { staffCompensationPlan: { create, update: vi.fn() } };
    const db = {
      staffCompensationPlan: {
        findFirst: vi.fn().mockResolvedValue(null),
        create,
        update: vi.fn(),
      },
      $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(tx)),
    };
    const publish = vi.fn();
    const assertFeature = vi.fn();
    const service = new StaffCompensationService(
      testDb(db),
      {
        findById: vi
          .fn()
          .mockResolvedValue({ id: 'staff-1', locationId: 'loc-1', kind }),
      } as never,
      { assertServiceIdsInLocation: vi.fn() } as never,
      {
        getLocale: vi.fn().mockResolvedValue({ currency: 'RUB' }),
        assertFeature,
      } as never,
      { publish } as never,
    );
    return { service, create, publish, tx, assertFeature };
  }

  it('answers 409 for a resource and writes nothing', async () => {
    const { service, create } = setup(StaffKind.RESOURCE);
    await expect(
      service.replace(
        'staff-1',
        { effectiveFrom: '2026-12-01', serviceCommissionPercent: '40' },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(create).not.toHaveBeenCalled();
  });

  it('takes rates of group sessions only where the branch runs them', async () => {
    const { service, create, assertFeature } = setup();
    await service.replace('staff-1', { effectiveFrom: '2026-12-01' }, actor);
    expect(assertFeature).not.toHaveBeenCalled();

    assertFeature.mockRejectedValueOnce(new Error('LOCATION_FEATURE_DISABLED'));
    await expect(
      service.replace(
        'staff-1',
        { effectiveFrom: '2026-12-01', groupSessionRate: '20.00' },
        actor,
      ),
    ).rejects.toThrow('LOCATION_FEATURE_DISABLED');
    expect(assertFeature).toHaveBeenCalledWith('loc-1', 'GROUPS');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('defaults the commission base to CHARGED', async () => {
    const { service, create } = setup();
    await service.replace(
      'staff-1',
      { effectiveFrom: '2026-12-01', serviceCommissionPercent: '40' },
      actor,
    );
    expect(create.mock.calls[0][0].data.commissionBase).toBe('CHARGED');
  });

  it('stores the chosen commission base and puts it in the audit payload', async () => {
    const { service, create, publish } = setup();
    await service.replace(
      'staff-1',
      {
        effectiveFrom: '2026-12-01',
        serviceCommissionPercent: '40',
        commissionBase: 'LIST',
      } as never,
      actor,
    );
    expect(create.mock.calls[0][0].data.commissionBase).toBe('LIST');
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'staff-compensation.updated' }),
      expect.objectContaining({
        actor,
        audit: expect.objectContaining({
          eventType: 'STAFF_COMPENSATION_UPDATED',
          payload: expect.objectContaining({ commissionBase: 'LIST' }),
        }),
      }),
    );
  });
});
