import { BusinessRole, Prisma } from '@prisma/client';
import { GetPayrollTool } from './get-payroll.tool.js';
import {
  LOC_1,
  insightsContext,
  plain,
  testLinks,
} from './testing/insights-context.js';

const STAFF_ID = '00000000-0000-4000-8000-0000000000a1';

function setup(resolved: string | null = STAFF_ID, lastPaid = true) {
  const payroll = {
    staffSummary: vi.fn(async () => ({
      accrued: {
        total: new Prisma.Decimal(1250.5),
        currency: 'BYN',
        count: 42,
        outsidePeriodCount: 2,
      },
      lastPaid: lastPaid
        ? {
            total: new Prisma.Decimal(1100),
            name: 'Ноябрь',
            startDate: new Date('2026-11-01T00:00:00Z'),
            endDate: new Date('2026-11-30T00:00:00Z'),
            paidAt: new Date('2026-12-05T09:00:00Z'),
          }
        : null,
    })),
  };
  const access = {
    assertStaff: vi.fn(async () => undefined),
    resolveStaffId: vi.fn(async () => resolved),
  };
  const staff = {
    namesByIds: vi.fn(async () => new Map([[STAFF_ID, 'Мария Иванова']])),
  };
  const tool = new GetPayrollTool(
    payroll as never,
    access as never,
    staff as never,
    testLinks(),
  );
  return { tool, payroll, access };
}

describe('get_payroll', () => {
  it('shows the own pay of this month from the payroll summary', async () => {
    const { tool, payroll, access } = setup();
    const ctx = insightsContext({ [LOC_1]: BusinessRole.STAFF });
    const result = await tool.run(tool.input.parse({}), ctx);
    const text = plain(result.text);
    expect(text).not.toMatch(/NaN|undefined|null|—/);
    expect(text).toContain(`Мария Иванова, Локон`);
    expect(text).toContain('Начислено: 1 250,50 BYN - 42 начисления.');
    expect(text).toContain('Ещё не в расчётном периоде: 2 начисления.');
    expect(text).toContain('Последняя выплата: 1 100,00 BYN');
    expect(text).toContain('(«Ноябрь»), выплачено 5 декабря.');
    expect(text).toContain(
      `Проверить: https://klendo.by/app/locations/${LOC_1}/payroll`,
    );
    expect(access.resolveStaffId).toHaveBeenCalled();
    expect(payroll.staffSummary).toHaveBeenCalledWith(
      LOC_1,
      STAFF_ID,
      '2026-12-01',
      '2026-12-22',
    );
  });

  it('checks access to another staff member as the payroll screen does', async () => {
    const { tool, access } = setup();
    await tool.run(
      tool.input.parse({ staff_id: STAFF_ID, period: 'last_month' }),
      insightsContext(),
    );
    expect(access.assertStaff).toHaveBeenCalledWith(
      expect.anything(),
      LOC_1,
      STAFF_ID,
      expect.anything(),
      expect.anything(),
    );
  });

  it('asks for a staff member when the person has none of their own', async () => {
    const { tool } = setup(null);
    const result = await tool.run(tool.input.parse({}), insightsContext());
    expect(result.errorCode).toBe('STAFF_REQUIRED');
  });

  it('says when nothing was paid yet', async () => {
    const { tool } = setup(STAFF_ID, false);
    const result = await tool.run(tool.input.parse({}), insightsContext());
    expect(result.text).toContain('Выплат ещё не было.');
  });
});
