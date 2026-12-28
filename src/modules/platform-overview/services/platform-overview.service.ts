import { Injectable } from '@nestjs/common';
import { EmailStatus, SubscriptionPaymentStatus } from '@prisma/client';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { sumByCurrency } from '../../billing/rules/platform-money.rules.js';
import { EmailLogService } from '../../notifications/services/email-log.service.js';
import { matchesSearch } from '../../platform-businesses/rules/business-list.js';
import { PlatformBusinessRowsService } from '../../platform-businesses/services/platform-business-rows.service.js';
import { PlatformRequestsService } from '../../platform-requests/services/platform-requests.service.js';
import { PlatformUsersService } from '../../platform-users/services/platform-users.service.js';
import { PlatformBadges } from '../interfaces/platform-badges.interface.js';
import { PlatformExpiring } from '../interfaces/platform-expiring.interface.js';
import { PlatformSearchResult } from '../interfaces/platform-search-result.interface.js';
import { AttentionService } from './attention.service.js';

const EXPIRING_DAYS = 30;
const SEARCH_BUSINESSES = 5;
const SEARCH_USERS = 5;
const SEARCH_PAYMENTS = 3;

/** The short lists of «Обзор», the counters of the menu and the search in the header. */
@Injectable()
export class PlatformOverviewService {
  constructor(
    private readonly businesses: PlatformBusinessRowsService,
    private readonly attention: AttentionService,
    private readonly billing: BillingDirectoryService,
    private readonly users: PlatformUsersService,
    private readonly emails: EmailLogService,
    private readonly requests: PlatformRequestsService,
  ) {}

  /** Without the businesses «Требует внимания» already shows and the ones that do not renew. */
  async expiring(now = new Date()): Promise<PlatformExpiring> {
    const [{ today, watch }, subscriptions] = await Promise.all([
      this.attention.report(undefined, now),
      this.billing.expiring(EXPIRING_DAYS, now),
    ]);
    const shown = new Set(
      [...today, ...watch].map(({ subjectId }) => subjectId),
    );
    const rest = subscriptions.filter(({ brandId }) => !shown.has(brandId));
    const rows = await this.businesses.load(
      rest.map(({ brandId }) => brandId),
      now,
    );
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const items = rest.flatMap((subscription) => {
      const business = rowById.get(subscription.brandId);
      return business &&
        !business.profile?.isTest &&
        !business.profile?.notRenewingAt
        ? [{ business, subscription }]
        : [];
    });
    return {
      items,
      expected: sumByCurrency(
        items.flatMap(({ subscription }) => subscription.expected ?? []),
      ),
    };
  }

  async badges(): Promise<PlatformBadges> {
    const [payments, failedEmails, newRequests] = await Promise.all([
      this.billing.openPayments(),
      this.emails.countByStatusOnly(EmailStatus.FAILED),
      this.requests.countNew(),
    ]);
    return {
      pendingPayments: payments.filter(
        ({ status }) => status === SubscriptionPaymentStatus.PENDING,
      ).length,
      failedEmails,
      newRequests,
    };
  }

  /** Test and deleted businesses too: the administrator looks for one they know. The living ones first. */
  async search(text: string): Promise<PlatformSearchResult> {
    const [rows, { items: users }, payments] = await Promise.all([
      this.businesses.load(),
      this.users.search({ search: text }, 1, SEARCH_USERS),
      this.billing.findPaymentsByNumber(text, SEARCH_PAYMENTS),
    ]);
    const nameById = new Map(rows.map((row) => [row.id, row.name]));
    return {
      businesses: rows
        .filter((row) => matchesSearch(row, text))
        .sort(
          (a, b) =>
            Number(!!a.deletedAt) - Number(!!b.deletedAt) ||
            b.createdAt.getTime() - a.createdAt.getTime(),
        )
        .slice(0, SEARCH_BUSINESSES),
      users,
      payments: payments.map((payment) => ({
        ...payment,
        businessName: nameById.get(payment.brandId) ?? null,
      })),
    };
  }
}
