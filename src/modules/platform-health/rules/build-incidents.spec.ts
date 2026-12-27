import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { rule } from '../testing/health-fixtures.js';
import { buildIncidents } from './build-incidents.js';

const FROM = new Date('2026-12-20T00:00:00Z');
const at = (time: string) => new Date(`2026-12-27T${time}:00Z`);
const change = (
  alertName: string,
  prevState: string,
  newState: string,
  time: string,
  tags: string[] = [],
) => ({ alertName, prevState, newState, time: at(time).getTime(), tags });

describe('incidents of the system state', () => {
  const rules = [
    rule('klendo-api-down', { name: 'API недоступен' }),
    rule('klendo-db-pool', { name: 'Пул', state: 'firing' }),
    rule('klendo-watchdog-loki', { name: 'Loki' }),
  ];

  it('pairs alerting with normal and leaves the noise out', () => {
    const incidents = buildIncidents(
      [
        // Newest first, as Grafana answers.
        change('Loki', 'Normal', 'Normal (Error)', '11:00'),
        change('API недоступен', 'Alerting (NoData)', 'Normal', '10:20'),
        change('API недоступен', 'Pending', 'Alerting (NoData)', '10:05'),
        change('API недоступен', 'Normal', 'Pending', '10:00'),
        change('Пул', 'Normal', 'Pending', '09:00'),
        change('Пул', 'Pending', 'Normal', '09:01'),
        change('Unknown rule', 'Pending', 'Alerting', '09:00'),
      ],
      rules,
      FROM,
    );
    expect(incidents).toEqual([
      {
        key: 'SITE',
        code: HealthProblemCode.API_DOWN,
        from: at('10:05'),
        to: at('10:20'),
      },
    ]);
  });

  it('merges replicas and keeps what still goes on', () => {
    const incidents = buildIncidents(
      [
        change('Пул', 'Pending', 'Alerting', '08:00', ['container:api-1']),
        change('Пул', 'Pending', 'Alerting', '08:10', ['container:api-2']),
        change('Пул', 'Alerting', 'Normal', '08:30', ['container:api-1']),
        change('Loki', 'Alerting (Error)', 'Normal', '07:00'),
      ],
      rules,
      FROM,
    );
    expect(incidents).toEqual([
      {
        key: 'DATABASE',
        code: HealthProblemCode.DB_POOL,
        from: at('08:00'),
        to: null,
      },
      {
        key: null,
        code: HealthProblemCode.WATCHDOG_LOKI,
        from: FROM,
        to: at('07:00'),
      },
    ]);
  });
});
