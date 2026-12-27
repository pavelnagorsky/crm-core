import { PhoneCodeSmsStatus } from '@prisma/client';
import { HealthMetric } from '../enums/health-metric.enum.js';
import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { HealthRowKey } from '../enums/health-row-key.enum.js';
import { HealthStatus } from '../enums/health-status.enum.js';
import {
  healthyMetrics,
  healthySources,
  NOW,
  quietRules,
} from '../testing/health-fixtures.js';
import { buildRows } from './build-rows.js';

const rowsOf = (
  rules = quietRules(),
  metrics = healthyMetrics(),
  sources = healthySources(),
) =>
  Object.fromEntries(
    buildRows(rules, metrics, sources, NOW).map((row) => [row.key, row]),
  );

const statuses = (rows: ReturnType<typeof rowsOf>) =>
  Object.fromEntries(
    Object.values(rows).map((row) => [row.key, row.status] as const),
  );

const alert = (state: string, labels: Record<string, string> = {}) => ({
  state,
  activeAt: '2026-12-27T11:50:00Z',
  labels,
});

describe('rows of the system state', () => {
  it('says «Работает» when everything confirms it, numbers rounded', () => {
    const rows = rowsOf();
    expect(Object.values(statuses(rows))).toEqual(
      Array(9).fill(HealthStatus.OK),
    );
    expect(rows.SITE.facts).toEqual({ responseMs: 42 });
    expect(rows.SERVER.facts).toEqual({ memoryPercent: 62, diskPercent: 40 });
    expect(rows.AI.facts).toMatchObject({ spentUsd: 1.23, limitUsd: 10 });
  });

  it('knows nothing of the monitoring without Grafana', () => {
    const rows = buildRows(null, {}, healthySources(), NOW);
    const ok = rows.filter((row) => row.status === HealthStatus.OK);
    expect(ok.map((row) => row.key)).toEqual([HealthRowKey.SMS, 'AI']);
    expect(rows[0].status).toBe(HealthStatus.NO_DATA);
  });

  it('takes a firing alert with its labels', () => {
    const rows = rowsOf(
      quietRules({
        uid: 'klendo-api-replica-down',
        state: 'firing',
        labels: { severity: 'warning' },
        alerts: [alert('Alerting', { container: 'api-2' })],
      }),
    );
    expect(rows.SITE.status).toBe(HealthStatus.WARNING);
    expect(rows.SITE.problems).toEqual([
      {
        code: HealthProblemCode.API_REPLICA_DOWN,
        since: new Date('2026-12-27T11:50:00Z'),
        params: { count: 1, container: 'api-2' },
      },
    ]);
  });

  it('ignores a pending alert', () => {
    const rows = rowsOf(
      quietRules({
        uid: 'klendo-api-down',
        state: 'pending',
        alerts: [alert('Pending (NoData)')],
      }),
    );
    expect(rows.SITE.status).toBe(HealthStatus.OK);
  });

  it.each([
    ['stale', { lastEvaluation: '2026-12-27T11:50:00Z' }],
    ['never evaluated', { lastEvaluation: '0001-01-01T00:00:00Z' }],
    ['failing quietly', { alerts: [alert('Normal (Error)')] }],
    ['paused', { isPaused: true }],
  ])('cannot trust a %s rule', (_, change) => {
    const rows = rowsOf(quietRules({ uid: 'klendo-db-pool', ...change }));
    expect(rows.DATABASE.status).toBe(HealthStatus.NO_DATA);
    expect(rows.SITE.status).toBe(HealthStatus.OK);
  });

  it('measures staleness by the interval of the group', () => {
    const rows = rowsOf(
      quietRules({
        uid: 'klendo-backup-error',
        intervalSeconds: 600,
        lastEvaluation: '2026-12-27T11:40:00Z',
      }),
    );
    expect(rows.BACKUPS.status).toBe(HealthStatus.OK);
  });

  it('takes the data from the rows of a target Prometheus lost', () => {
    const rows = rowsOf(
      quietRules({
        uid: 'klendo-target-down',
        state: 'firing',
        alerts: [alert('Alerting', { job: 'node' })],
      }),
    );
    expect(rows.SERVER.status).toBe(HealthStatus.NO_DATA);
    expect(rows.SERVER.problems[0].code).toBe(HealthProblemCode.TARGET_DOWN);
    expect(rows.DATABASE.status).toBe(HealthStatus.OK);
  });

  it('follows the site for a night without booking requests', () => {
    const metrics = {
      ...healthyMetrics(),
      [HealthMetric.BOOKING_REQUESTS]: null,
      [HealthMetric.BOOKING_SUCCESSES]: null,
    };
    expect(rowsOf(quietRules(), metrics).BOOKING.status).toBe(HealthStatus.OK);
    const unanswered = healthyMetrics();
    delete unanswered[HealthMetric.BOOKING_REQUESTS];
    expect(rowsOf(quietRules(), unanswered).BOOKING.status).toBe(
      HealthStatus.NO_DATA,
    );
  });

  it('tells booking requests none of which succeed', () => {
    for (const successes of [null, 0]) {
      const { BOOKING } = rowsOf(quietRules(), {
        ...healthyMetrics(),
        [HealthMetric.BOOKING_SUCCESSES]: successes,
      });
      expect(BOOKING.status).toBe(HealthStatus.WARNING);
      expect(BOOKING.confirmedAt).toBeNull();
      expect(BOOKING.problems).toEqual([
        {
          code: HealthProblemCode.BOOKING_FAILING,
          since: null,
          params: { requests24h: 12 },
        },
      ]);
    }
  });

  it('shows the problem of one SMS source while the other is silent', () => {
    const sources = healthySources();
    sources.codes!.latest = Array(3).fill(PhoneCodeSmsStatus.FAILED);
    sources.salonSms = undefined;
    const codes = rowsOf(quietRules(), healthyMetrics(), sources).SMS;
    expect(codes.status).toBe(HealthStatus.DOWN);
    expect(codes.facts).not.toHaveProperty('sent24h');

    const other = healthySources();
    other.codes = undefined;
    other.salonSms!.failingSalons = 3;
    expect(rowsOf(quietRules(), healthyMetrics(), other).SMS.status).toBe(
      HealthStatus.WARNING,
    );
  });

  it('shows the problem of one AI source while the other is silent', () => {
    const spending = healthySources();
    spending.aiSpending![0].cost = 10;
    spending.assistant = undefined;
    expect(rowsOf(quietRules(), healthyMetrics(), spending).AI.status).toBe(
      HealthStatus.DOWN,
    );

    const answers = healthySources();
    answers.aiSpending = undefined;
    answers.assistant = { answered: 1, failed: 9, lastAnswerAt: NOW };
    expect(rowsOf(quietRules(), healthyMetrics(), answers).AI.status).toBe(
      HealthStatus.DOWN,
    );

    answers.assistant.failed = 0;
    expect(rowsOf(quietRules(), healthyMetrics(), answers).AI.status).toBe(
      HealthStatus.NO_DATA,
    );
  });

  it('marks SMS down for failing codes, not for one salon', () => {
    const sources = healthySources();
    sources.salonSms = { ...sources.salonSms!, failed: 4, failingSalons: 2 };
    expect(rowsOf(quietRules(), healthyMetrics(), sources).SMS.status).toBe(
      HealthStatus.OK,
    );
    sources.salonSms.failingSalons = 3;
    expect(rowsOf(quietRules(), healthyMetrics(), sources).SMS.status).toBe(
      HealthStatus.WARNING,
    );
    sources.codes!.latest = Array(3).fill(PhoneCodeSmsStatus.FAILED);
    expect(rowsOf(quietRules(), healthyMetrics(), sources).SMS.status).toBe(
      HealthStatus.DOWN,
    );
  });

  it('tells a reached ceiling of the AI and failing answers', () => {
    const sources = healthySources();
    sources.aiSpending![0].cost = 10;
    sources.assistant = { answered: 7, failed: 3, lastAnswerAt: NOW };
    const { AI } = rowsOf(quietRules(), healthyMetrics(), sources);
    expect(AI.status).toBe(HealthStatus.DOWN);
    expect(AI.problems.map((problem) => problem.code)).toEqual([
      HealthProblemCode.AI_LIMIT_REACHED,
      HealthProblemCode.AI_ANSWERS_FAILING,
    ]);
  });

  it('keeps the page when a source failed', () => {
    const rows = rowsOf(
      quietRules(),
      {},
      {
        ...healthySources(),
        database: false,
        redis: undefined,
        email: undefined,
        codes: undefined,
        assistant: undefined,
      },
    );
    expect(rows.DATABASE.status).toBe(HealthStatus.DOWN);
    expect(rows.EMAIL.status).toBe(HealthStatus.NO_DATA);
    expect(rows.SMS.status).toBe(HealthStatus.NO_DATA);
    expect(rows.BACKUPS.status).toBe(HealthStatus.NO_DATA);
  });
});
