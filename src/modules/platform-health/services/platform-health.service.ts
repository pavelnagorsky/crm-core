import { Injectable, Logger } from '@nestjs/common';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { GrafanaClient } from '../clients/grafana.client.js';
import {
  HEALTH_CACHE,
  HEALTH_HISTORY_CACHE,
} from '../constants/health-cache.constants.js';
import { DAY_MS } from '../constants/health.constants.js';
import {
  LOKI_QUERIES,
  PROMETHEUS_QUERIES,
} from '../constants/metric-queries.constants.js';
import { HealthHistory } from '../interfaces/health-history.interface.js';
import { HealthReport } from '../interfaces/health-report.interface.js';
import { buildIncidents } from '../rules/build-incidents.js';
import { buildRows } from '../rules/build-rows.js';
import { HealthSourcesService } from './health-sources.service.js';

@Injectable()
export class PlatformHealthService {
  private readonly logger = new Logger(PlatformHealthService.name);

  constructor(
    private readonly grafana: GrafanaClient,
    private readonly sources: HealthSourcesService,
    private readonly cache: AppCacheService,
  ) {}

  report(): Promise<HealthReport> {
    return this.cache.getOrLoad(HEALTH_CACHE, null, () => this.check());
  }

  history(days: number): Promise<HealthHistory> {
    return this.cache.getOrLoad(HEALTH_HISTORY_CACHE, days, () =>
      this.incidents(days),
    );
  }

  private async check(): Promise<HealthReport> {
    const now = new Date();
    const [rules, prometheus, loki, sources] = await Promise.all([
      this.ask('rules', () => this.grafana.rules()),
      this.ask('prometheus', () => this.grafana.query(PROMETHEUS_QUERIES)),
      // Apart from Prometheus: one datasource that hangs must not take the other with it.
      this.ask('loki', () => this.grafana.query(LOKI_QUERIES)),
      this.sources.collect(now),
    ]);
    return {
      rows: buildRows(rules, { ...prometheus, ...loki }, sources, now),
      checkedAt: now,
    };
  }

  private async incidents(days: number): Promise<HealthHistory> {
    const now = new Date();
    const from = new Date(now.getTime() - days * DAY_MS);
    const [rules, annotations] = await Promise.all([
      this.ask('rules', () => this.grafana.rules()),
      this.ask('annotations', () => this.grafana.annotations(from, now)),
    ]);
    if (!rules || !annotations) return { available: false, incidents: [] };
    return {
      available: true,
      incidents: buildIncidents(annotations, rules, from),
    };
  }

  private async ask<T>(
    what: string,
    read: () => Promise<T>,
  ): Promise<T | null> {
    if (!this.grafana.configured) return null;
    try {
      return await read();
    } catch (error) {
      this.logger.warn(`Grafana ${what} unavailable: ${String(error)}`);
      return null;
    }
  }
}
