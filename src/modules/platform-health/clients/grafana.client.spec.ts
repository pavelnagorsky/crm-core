import { ConfigService } from '@nestjs/config';
import { HealthMetric } from '../enums/health-metric.enum.js';
import {
  LOKI_QUERIES,
  PROMETHEUS_QUERIES,
} from '../constants/metric-queries.constants.js';
import { GrafanaClient } from './grafana.client.js';

const client = (grafanaToken?: string) =>
  new GrafanaClient(
    new ConfigService({
      monitoring: { grafanaUrl: 'http://grafana:3000', grafanaToken },
    }),
  );

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const value = (number: number) => ({
  status: 200,
  frames: [{ data: { values: [[1798378154041], [number]] } }],
});

describe('Grafana client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => vi.stubGlobal('fetch', fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('is off without a token', () => {
    expect(client().configured).toBe(false);
    expect(client('t').configured).toBe(true);
  });

  it('reads the rules with the interval of their group', async () => {
    fetchMock.mockResolvedValue(
      answer({
        data: { groups: [{ interval: 600, rules: [{ uid: 'a' }] }] },
      }),
    );
    expect(await client('t').rules()).toEqual([
      { uid: 'a', intervalSeconds: 600 },
    ]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      'http://grafana:3000/api/prometheus/grafana/api/v1/rules',
    );
    expect(init.headers.Authorization).toBe('Bearer t');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('tells a value, no data and a failed query apart, on an error status too', async () => {
    fetchMock.mockResolvedValue(
      answer(
        {
          results: {
            [HealthMetric.NODE_UP]: value(1),
            [HealthMetric.DISK_PERCENT]: { status: 200, frames: [] },
            [HealthMetric.JOBS_WAITING]: {
              status: 500,
              error: '[plugin.notRegistered] plugin not registered',
            },
          },
        },
        400,
      ),
    );
    expect(await client('t').query(PROMETHEUS_QUERIES)).toEqual({
      [HealthMetric.NODE_UP]: 1,
      [HealthMetric.DISK_PERCENT]: null,
    });
  });

  it('fails on 401', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(answer({ message: 'Unauthorized' }, 401)),
    );
    await expect(client('t').rules()).rejects.toThrow('401');
    await expect(client('t').query(LOKI_QUERIES)).rejects.toThrow('401');
    await expect(
      client('t').annotations(new Date(0), new Date()),
    ).rejects.toThrow('401');
  });

  it('gives up on a timeout without a retry', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await expect(client('t').rules()).rejects.toThrow('timed out');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
