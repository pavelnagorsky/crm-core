import { Injectable, Logger } from '@nestjs/common';
import { PlatformAttentionReason, PlatformRequestStatus } from '@prisma/client';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../notifications/constants/email-admin.constants.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { PlatformBusinessRowsService } from '../../platform-businesses/services/platform-business-rows.service.js';
import { PlatformNotesFacade } from '../../platform-notes/services/platform-notes.facade.js';
import { PlatformUserSegment } from '../../platform-users/enums/platform-user-segment.enum.js';
import { MAX_WAITING_REQUESTS } from '../../platform-requests/constants/platform-requests.constants.js';
import { PlatformRequestsService } from '../../platform-requests/services/platform-requests.service.js';
import { PlatformUsersService } from '../../platform-users/services/platform-users.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import {
  NEWCOMER_DAYS,
  NO_BUSINESS_AFTER_DAYS,
} from '../constants/attention.constants.js';
import { AttentionSignal } from '../interfaces/attention-signal.interface.js';
import {
  paymentSignals,
  stageSignals,
  subscriptionSignals,
} from '../rules/business-signals.js';

/** More newcomers without a business than this are not a list to call through. */
const MAX_PEOPLE = 200;
const DAY_MS = 86_400_000;

/** Finds the reasons. A source that fails is named, the others are still shown. */
@Injectable()
export class AttentionSignalsService {
  private readonly logger = new Logger(AttentionSignalsService.name);

  constructor(
    private readonly businesses: PlatformBusinessRowsService,
    private readonly billing: BillingDirectoryService,
    private readonly notes: PlatformNotesFacade,
    private readonly people: PlatformUsersService,
    private readonly users: UserDirectoryService,
    private readonly requests: PlatformRequestsService,
  ) {}

  async collect(
    now: Date,
    brandId?: string,
  ): Promise<{
    signals: AttentionSignal[];
    failed: PlatformAttentionReason[];
  }> {
    const rows = (
      await this.businesses.load(brandId ? [brandId] : undefined, now)
    ).filter((row) => !row.deletedAt && !row.profile?.isTest);
    const failed: PlatformAttentionReason[] = [];
    const attempt = async (
      reasons: PlatformAttentionReason[],
      load: () => Promise<AttentionSignal[]>,
    ): Promise<AttentionSignal[]> => {
      try {
        return await load();
      } catch (error) {
        this.logger.error(
          `Attention source failed: ${reasons.join(', ')}: ${String(error)}`,
        );
        failed.push(...reasons);
        return [];
      }
    };
    const signals = await Promise.all([
      attempt(
        [
          PlatformAttentionReason.PAYMENT_REQUESTED,
          PlatformAttentionReason.PAYMENT_WAITING,
          PlatformAttentionReason.PAYMENT_OVERDUE,
        ],
        () => this.payments(rows, now),
      ),
      attempt(
        [
          PlatformAttentionReason.REQUEST_NEW,
          PlatformAttentionReason.REQUEST_WAITING,
        ],
        () => this.waitingRequests(rows, brandId),
      ),
      attempt([PlatformAttentionReason.FOLLOW_UP], () =>
        this.followUps(rows, now, brandId),
      ),
      brandId
        ? []
        : attempt([PlatformAttentionReason.NO_BUSINESS], () =>
            this.withoutBusiness(now),
          ),
    ]);
    return {
      signals: [
        ...signals.flat(),
        ...rows.flatMap((row) => [
          ...subscriptionSignals(row),
          ...stageSignals(row, now),
        ]),
      ],
      failed,
    };
  }

  private async payments(
    rows: PlatformBusinessRow[],
    now: Date,
  ): Promise<AttentionSignal[]> {
    const payments = await this.billing.openPayments();
    return rows.flatMap((row) =>
      paymentSignals(
        row,
        payments.filter((payment) => payment.brandId === row.id),
        now,
      ),
    );
  }

  /** A request joins the line of its business, else of its person, else it is a line of its own. */
  private async waitingRequests(
    rows: PlatformBusinessRow[],
    brandId?: string,
  ): Promise<AttentionSignal[]> {
    const requests = await this.requests.waiting(MAX_WAITING_REQUESTS, brandId);
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const contacts = await this.users.contacts(
      requests.flatMap(({ userId }) => userId ?? []),
    );
    const userById = new Map(contacts.map((user) => [user.id, user]));
    return requests.map((request) => {
      const business = rowById.get(request.brandId ?? '') ?? null;
      const user = business
        ? null
        : (userById.get(request.userId ?? '') ?? null);
      return {
        reason:
          request.status === PlatformRequestStatus.NEW
            ? PlatformAttentionReason.REQUEST_NEW
            : PlatformAttentionReason.REQUEST_WAITING,
        subjectId: business?.id ?? user?.id ?? request.id,
        business,
        user,
        marker: request.id,
        dueAt: request.waitingSince ?? request.createdAt,
        request,
      };
    });
  }

  private async followUps(
    rows: PlatformBusinessRow[],
    now: Date,
    brandId?: string,
  ): Promise<AttentionSignal[]> {
    const today = TimeUtils.dateOnly(
      TimeUtils.zonedDateStr(now, DEFAULT_ADMIN_TIMEZONE),
    );
    const notes = await this.notes.openFollowUps(today);
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const contacts = brandId
      ? []
      : await this.users.contacts(notes.flatMap(({ userId }) => userId ?? []));
    const userById = new Map(contacts.map((user) => [user.id, user]));
    return notes.flatMap((note) => {
      const business = rowById.get(note.brandId ?? '') ?? null;
      const user = userById.get(note.userId ?? '') ?? null;
      const subjectId = business?.id ?? user?.id;
      return subjectId
        ? [
            {
              reason: PlatformAttentionReason.FOLLOW_UP,
              subjectId,
              business,
              user,
              marker: note.id,
              dueAt: note.followUpOn!,
              note,
            },
          ]
        : [];
    });
  }

  private async withoutBusiness(now: Date): Promise<AttentionSignal[]> {
    const daysAgo = (days: number) =>
      new Date(now.getTime() - days * DAY_MS).toISOString();
    const { items } = await this.people.search(
      {
        segment: PlatformUserSegment.NONE,
        invited: false,
        admins: false,
        createdFrom: daysAgo(NEWCOMER_DAYS),
        createdTo: daysAgo(NO_BUSINESS_AFTER_DAYS),
      },
      1,
      MAX_PEOPLE,
    );
    return items.map((user) => ({
      reason: PlatformAttentionReason.NO_BUSINESS,
      subjectId: user.id,
      business: null,
      user: {
        id: user.id,
        name: [user.firstName, user.lastName].filter(Boolean).join(' ') || null,
        email: user.email,
        phone: user.phone,
        createdAt: user.createdAt,
      },
      marker: user.createdAt.toISOString(),
      dueAt: user.createdAt,
    }));
  }
}
