import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IMonitoringConfig } from '../../../config/interfaces/monitoring-config.interface.js';
import {
  ANNOTATIONS_LIMIT,
  GRAFANA_TIMEOUT_MS,
} from '../constants/health.constants.js';
import { GrafanaAnnotation } from '../interfaces/grafana-annotation.interface.js';
import { GrafanaQueryResponse } from '../interfaces/grafana-query-response.interface.js';
import { GrafanaQuery } from '../interfaces/grafana-query.interface.js';
import { GrafanaRule } from '../interfaces/grafana-rule.interface.js';
import { GrafanaRulesResponse } from '../interfaces/grafana-rules-response.interface.js';
import { HealthMetrics } from '../interfaces/health-metrics.type.js';

/** The three reads of Grafana the health page needs, with a Viewer token. No retries: the page is asked again. */
@Injectable()
export class GrafanaClient {
  private readonly url?: string;
  private readonly token?: string;

  constructor(config: ConfigService) {
    const monitoring = config.get<IMonitoringConfig>('monitoring');
    this.url = monitoring?.grafanaUrl;
    this.token = monitoring?.grafanaToken;
  }

  get configured(): boolean {
    return !!this.url && !!this.token;
  }

  async rules(): Promise<GrafanaRule[]> {
    const response = await this.request('/api/prometheus/grafana/api/v1/rules');
    this.assertOk(response);
    const { data } = (await response.json()) as GrafanaRulesResponse;
    return data.groups.flatMap((group) =>
      group.rules.map((rule) => ({
        ...rule,
        intervalSeconds: group.interval,
      })),
    );
  }

  async annotations(from: Date, to: Date): Promise<GrafanaAnnotation[]> {
    const params = new URLSearchParams({
      type: 'alert',
      from: String(from.getTime()),
      to: String(to.getTime()),
      limit: String(ANNOTATIONS_LIMIT),
    });
    const response = await this.request(`/api/annotations?${params}`);
    this.assertOk(response);
    return (await response.json()) as GrafanaAnnotation[];
  }

  /** Instant queries. Grafana answers an error status when one of them failed: the others are still in the body. */
  async query(queries: readonly GrafanaQuery[]): Promise<HealthMetrics> {
    const response = await this.request('/api/ds/query', {
      from: 'now-5m',
      to: 'now',
      queries: queries.map(({ metric, datasource, expr }) => ({
        refId: metric,
        datasource: { uid: datasource },
        expr,
        instant: true,
        range: false,
        queryType: 'instant',
      })),
    });
    const body = (await response
      .json()
      .catch(() => null)) as GrafanaQueryResponse | null;
    if (!body?.results) {
      this.assertOk(response);
      throw new Error('Grafana query answer has no results');
    }
    const metrics: HealthMetrics = {};
    for (const { metric } of queries) {
      const result = body.results[metric];
      if (!result || result.error) continue;
      const value: unknown = result.frames?.[0]?.data.values[1]?.at(-1);
      metrics[metric] =
        typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    return metrics;
  }

  private request(path: string, body?: unknown): Promise<Response> {
    if (!this.configured) throw new Error('Grafana is not configured');
    return fetch(new URL(path, this.url), {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(GRAFANA_TIMEOUT_MS),
    });
  }

  private assertOk(response: Response): void {
    if (!response.ok) throw new Error(`Grafana answered ${response.status}`);
  }
}
