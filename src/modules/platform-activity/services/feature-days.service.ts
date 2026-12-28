import { Injectable } from '@nestjs/common';
import { PlatformFeature, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import { FeatureSource } from '../interfaces/feature-source.interface.js';
import { FeatureSourcesService } from './feature-sources.service.js';

/** Writes `PlatformFeatureDaily` for a range of days from the sources of the features. */
@Injectable()
export class FeatureDaysService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sources: FeatureSourcesService,
  ) {}

  /** Days a source has already dropped are left as they were written. */
  async refresh(
    from: string,
    to: string,
    now: Date,
    brandIds?: readonly string[],
  ): Promise<void> {
    const sources = this.sources.list();
    for (const feature of new Set(sources.map((source) => source.feature))) {
      const own = sources.filter((source) => source.feature === feature);
      const first = [
        from,
        ...own.map((item) => item.retainedFrom?.(now) ?? from),
      ]
        .sort()
        .at(-1)!;
      if (first > to) continue;
      const rows = await this.load(own, first, to, brandIds);
      await this.replace(feature, first, to, rows, brandIds);
    }
  }

  private async load(
    sources: readonly FeatureSource[],
    from: string,
    to: string,
    brandIds?: readonly string[],
  ): Promise<DailyUsage[]> {
    const scope = brandIds && new Set(brandIds);
    const days = new Map<string, DailyUsage>();
    for (const source of sources)
      for (const row of await source.load(from, to)) {
        if (scope && !scope.has(row.brandId)) continue;
        const key = `${row.brandId} ${row.day}`;
        const uses = (days.get(key)?.uses ?? 0) + row.uses;
        days.set(key, { ...row, uses });
      }
    return [...days.values()];
  }

  private async replace(
    feature: PlatformFeature,
    from: string,
    to: string,
    rows: readonly DailyUsage[],
    brandIds?: readonly string[],
  ): Promise<void> {
    const ids = rows.map((row) => row.brandId);
    const dates = rows.map((row) => row.day);
    const scope = brandIds
      ? Prisma.sql`AND "brandId" = ANY(${[...brandIds]}::text[])`
      : Prisma.empty;
    await this.db.$transaction([
      this.db.$executeRaw(Prisma.sql`
        DELETE FROM "PlatformFeatureDaily"
        WHERE "feature"::text = ${feature} AND "day" BETWEEN ${from}::date AND ${to}::date ${scope}
          AND ("brandId", "day") NOT IN (SELECT * FROM unnest(${ids}::text[], ${dates}::date[]))`),
      this.db.$executeRaw(Prisma.sql`
        INSERT INTO "PlatformFeatureDaily" ("brandId", "day", "feature", "uses")
        SELECT t."brandId", t."day", ${feature}::"PlatformFeature", t."uses"
        FROM unnest(${ids}::text[], ${dates}::date[], ${rows.map((row) => row.uses)}::int[])
          AS t("brandId", "day", "uses")
        ON CONFLICT ("brandId", "day", "feature") DO UPDATE SET "uses" = excluded."uses"`),
    ]);
  }
}
