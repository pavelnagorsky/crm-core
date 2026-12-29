import { Prisma } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { EarningsReportDto } from '../dto/earnings-report.dto.js';
import { TeamBotEarnings } from './team-bot-earnings.service.js';

const NOW = new Date('2026-12-29T10:30:00Z');
const own = { [Claim.PAYROLL_OWN]: PermissionAccess.READ };
const token = (permissions: object) =>
  ({
    sub: 'olga',
    brandMemberships: [],
    locationMemberships: [
      { locationId: 'center', brandId: 'brand' },
      { locationId: 'west', brandId: 'brand' },
    ],
    permissions,
  }) as unknown as TokenPayloadDto;

function setup() {
  const staffSummary = vi.fn(
    async (_: string, __: string, from: string, _to: string) => ({
      accrued: {
        total: new Prisma.Decimal(from === '2026-12-29' ? 40 : 320.5),
        count: 2,
        currency: 'BYN',
      },
      lastPaid: {
        startDate: new Date('2026-12-01'),
        endDate: new Date('2026-12-15'),
        total: new Prisma.Decimal(640),
      },
    }),
  );
  const service = new TeamBotEarnings(
    {
      listByBrand: async () =>
        ['center', 'west', 'north'].map((id) => ({
          id,
          name: id,
          timezone: 'Europe/Minsk',
        })),
    } as never,
    {
      accessProfilesForUser: async () => [
        { id: 's1', locationId: 'center' },
        { id: 's3', locationId: 'north' },
      ],
    } as never,
    { staffSummary } as never,
    { assertOpen: async () => undefined } as never,
  );
  return { service, staffSummary };
}

describe('TeamBotEarnings', () => {
  it('own card only, by day, week and month', async () => {
    const { service, staffSummary } = setup();
    // West: the right without a card; north: a card without the right.
    const reports = await service.read(
      'brand',
      token({ 'L:center': own, 'L:west': own }),
      NOW,
    );
    expect(staffSummary.mock.calls).toEqual([
      ['center', 's1', '2026-12-29', '2026-12-29'],
      ['center', 's1', '2026-12-28', '2026-12-29'],
      ['center', 's1', '2026-12-01', '2026-12-29'],
    ]);
    expect(reports).toHaveLength(1);
    expect(EarningsReportDto.from(reports[0])).toMatchObject({
      name: 'center',
      today: {
        total: expect.stringMatching(/^40,00\sBYN$/) as string,
        count: 2,
      },
      month: { from: '2026-12-01', to: '2026-12-29' },
      lastPayout: { from: '2026-12-01', to: '2026-12-15' },
    });
  });

  it('is refused to who does not see own pay', async () => {
    const { service, staffSummary } = setup();
    await expect(service.read('brand', token({}), NOW)).rejects.toMatchObject({
      status: 403,
    });
    expect(staffSummary).not.toHaveBeenCalled();
  });
});
