import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { paginationSql } from '../../../shared/database/pagination/pagination-sql.js';
import { SmsJournalScope } from '../../../shared/platform-sms/sms-journal-scope.interface.js';
import { phoneSearchNeedles } from '../../../shared/utils/search-text.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { salonSmsJournalSql } from '../../client-notifications/rules/salon-sms-journal.sql.js';
import { phoneCodeJournalSql } from '../../phone-verification/directory/rules/phone-code-journal.sql.js';
import { SMS_OUTCOME_STATUSES } from '../constants/sms-outcome-statuses.constants.js';
import { PlatformSmsOutcome } from '../enums/platform-sms-outcome.enum.js';
import { PlatformSmsCounts } from '../interfaces/platform-sms-counts.interface.js';
import { PlatformSmsFilter } from '../interfaces/platform-sms-filter.interface.js';
import { PlatformSmsPage } from '../interfaces/platform-sms-page.interface.js';
import { PlatformSmsRow } from '../interfaces/platform-sms-row.interface.js';

/** Messages of businesses and codes of Klendo in one journal: the first look when «SMS не дошла». */
@Injectable()
export class PlatformSmsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandDirectoryService,
  ) {}

  async search(
    filter: PlatformSmsFilter,
    page: number,
    pageSize: number,
    outcome?: PlatformSmsOutcome,
  ): Promise<PlatformSmsPage> {
    const scope = await this.scope(filter);
    const journal = Prisma.sql`(${salonSmsJournalSql(scope)} UNION ALL ${phoneCodeJournalSql(scope)}) j`;
    const { SENT, FAILED } = SMS_OUTCOME_STATUSES;
    const tab = outcome
      ? Prisma.sql`WHERE j."status" = ANY(${SMS_OUTCOME_STATUSES[outcome]}::text[])`
      : Prisma.empty;
    const [rows, [counts]] = await Promise.all([
      this.db.$queryRaw<PlatformSmsRow[]>`
        SELECT * FROM ${journal} ${tab}
        ORDER BY COALESCE(j."sentAt", j."createdAt") DESC, j."id" DESC
        ${paginationSql({ page, pageSize })}`,
      this.db.$queryRaw<PlatformSmsCounts[]>`
        SELECT count(*)::int AS "all",
          count(*) FILTER (WHERE j."status" = ANY(${SENT}::text[]))::int AS "sent",
          count(*) FILTER (WHERE j."status" = ANY(${FAILED}::text[]))::int AS "failed"
        FROM ${journal}`,
    ]);
    const brands = await this.brands.findMany(
      rows.map(({ brandId }) => brandId),
    );
    return {
      rows,
      counts,
      brandNames: new Map(brands.map(({ id, name }) => [id, name])),
    };
  }

  private async scope({
    from,
    to,
    search,
  }: PlatformSmsFilter): Promise<SmsJournalScope> {
    const text = search?.trim();
    return {
      from: new Date(from),
      to: new Date(to),
      match: text
        ? {
            phoneEnds: phoneSearchNeedles(text),
            brandIds: await this.brands.search(text),
          }
        : null,
    };
  }
}
