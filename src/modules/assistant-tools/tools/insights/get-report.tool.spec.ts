import { BusinessRole } from '@prisma/client';
import { ToolPeriod } from '../../enums/tool-period.enum.js';
import { ReportSection } from './enums/report-section.enum.js';
import { GetReportTool } from './get-report.tool.js';
import {
  LOC_1,
  LOC_2,
  LOC_3,
  insightsContext,
  testLocation,
} from './testing/insights-context.js';

function reader(section: ReportSection) {
  return {
    section,
    read: vi.fn(async (_request: unknown) => [`раздел ${section}`]),
    line: vi.fn(
      async (request: { location: { name: string } }) =>
        `${request.location.name}: строка`,
    ),
  };
}

function setup() {
  const readers = Object.values(ReportSection).map(reader);
  const locationService = {
    findById: vi.fn(async (id: string) =>
      testLocation(id, `Филиал ${id.slice(-1)}`),
    ),
  };
  const tool = new GetReportTool(
    locationService as never,
    ...(readers as never as [
      never,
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
  );
  const bySection = (section: ReportSection) =>
    readers.find((r) => r.section === section)!;
  return { tool, locationService, bySection };
}

const parse = (tool: GetReportTool, raw: object) => tool.input.parse(raw);

describe('get_report', () => {
  it('compares only connected locations the person may see analytics of', async () => {
    const { tool, bySection } = setup();
    const ctx = {
      ...insightsContext({
        [LOC_1]: BusinessRole.OWNER,
        [LOC_2]: BusinessRole.STAFF,
      }),
      readableLocationIds: [LOC_1],
    };
    const result = await tool.run(
      parse(tool, { section: 'overview', period: ToolPeriod.LAST_MONTH }),
      ctx,
    );
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain('Филиал 1: строка');
    expect(result.text).not.toContain('Филиал 2');
    expect(result.text).toContain(
      'Ещё 1 из подключённых филиалов без доступа к аналитике.',
    );
    expect(bySection(ReportSection.OVERVIEW).line).toHaveBeenCalledTimes(1);
  });

  it('refuses a location that is not connected, in a comparison and alone', async () => {
    const { tool } = setup();
    const ctx = insightsContext({
      [LOC_1]: BusinessRole.OWNER,
      [LOC_2]: BusinessRole.OWNER,
    });
    const compared = await tool.run(
      parse(tool, { section: 'overview', location_ids: [LOC_1, LOC_3] }),
      ctx,
    );
    expect(compared.errorCode).toBe('LOCATION_NOT_CONNECTED');
    const alone = await tool.run(
      parse(tool, { section: 'money', location_id: LOC_3 }),
      ctx,
    );
    expect(alone.errorCode).toBe('LOCATION_NOT_CONNECTED');
  });

  it('asks for a location when several are connected and the section is not overview', async () => {
    const { tool } = setup();
    const ctx = insightsContext({
      [LOC_1]: BusinessRole.OWNER,
      [LOC_2]: BusinessRole.OWNER,
    });
    const result = await tool.run(parse(tool, { section: 'staff' }), ctx);
    expect(result.errorCode).toBe('LOCATION_REQUIRED');
  });

  it('refuses a location without analytics access', async () => {
    const { tool, bySection } = setup();
    const ctx = {
      ...insightsContext({
        [LOC_1]: BusinessRole.OWNER,
        [LOC_2]: BusinessRole.STAFF,
      }),
      readableLocationIds: [LOC_1],
    };
    const result = await tool.run(
      parse(tool, { section: 'money', location_id: LOC_2 }),
      ctx,
    );
    expect(result.errorCode).toBe('FORBIDDEN');
    expect(bySection(ReportSection.MONEY).read).not.toHaveBeenCalled();
  });

  it('refuses a custom period without dates', async () => {
    const { tool } = setup();
    const result = await tool.run(
      parse(tool, { section: 'money', period: 'custom' }),
      insightsContext(),
    );
    expect(result.errorCode).toBe('INVALID_PERIOD');
  });

  it('reads the asked section of the only connected location', async () => {
    const { tool, bySection } = setup();
    const result = await tool.run(
      parse(tool, { section: 'loyalty' }),
      insightsContext(),
    );
    expect(result.text).toBe('раздел loyalty');
    const request = bySection(ReportSection.LOYALTY).read.mock
      .calls[0]![0] as never as {
      location: { id: string };
      period: { from: string; toExclusive: string };
    };
    expect(request.location.id).toBe(LOC_1);
    expect(request.period).toMatchObject({
      from: '2026-11-23',
      toExclusive: '2026-12-23',
    });
  });
});
