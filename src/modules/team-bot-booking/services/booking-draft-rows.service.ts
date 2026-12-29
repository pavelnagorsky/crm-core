import { Injectable } from '@nestjs/common';
import {
  Prisma,
  TeamBookingDraft,
  TeamBookingDraftStatus,
} from '@prisma/client';
import { subHours } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { DRAFT_HOURS } from '../constants/team-bot-booking.constants.js';
import { DraftData } from '../interfaces/draft-data.type.js';

const { OPEN, DONE, DROPPED } = TeamBookingDraftStatus;

/** Somebody or something is chosen: worth going on with. */
const STARTED = {
  OR: [
    { clientId: { not: null } },
    { clientName: { not: null } },
    { clientPhone: { not: null } },
    { isAnonymous: true },
    { serviceIds: { isEmpty: false } },
  ],
} satisfies Prisma.TeamBookingDraftWhereInput;

/** Rows of drafts. One of a day ago is the same as none. */
@Injectable()
export class BookingDraftRows {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The new draft and the last one the person started and left; older ones are dropped. The new one takes the message of
   * a dropped one; the one left keeps its own with working buttons.
   */
  create(
    linkId: string,
    locationId: string,
    data: DraftData,
    now: Date,
  ): Promise<{ draft: TeamBookingDraft; unfinished: TeamBookingDraft | null }> {
    return this.db.$transaction(async () => {
      const unfinished = await this.db.teamBookingDraft.findFirst({
        where: { linkId, ...live(now), status: OPEN, ...STARTED },
        orderBy: { touchedAt: 'desc' },
      });
      const others = {
        linkId,
        status: OPEN,
        ...(unfinished && { id: { not: unfinished.id } }),
      } satisfies Prisma.TeamBookingDraftWhereInput;
      const shown = await this.db.teamBookingDraft.findFirst({
        where: { ...others, ...live(now), messageId: { not: null } },
        orderBy: { touchedAt: 'desc' },
        select: { messageId: true },
      });
      await this.db.teamBookingDraft.updateMany({
        where: others,
        data: { status: DROPPED },
      });
      const draft = await this.db.teamBookingDraft.create({
        data: {
          ...data,
          linkId,
          locationId,
          messageId: shown?.messageId,
          touchedAt: now,
        },
      });
      return { draft, unfinished };
    });
  }

  /** Null: dropped, old or of another chat. */
  find(
    id: string,
    linkId: string,
    now: Date,
  ): Promise<TeamBookingDraft | null> {
    return this.db.teamBookingDraft.findFirst({
      where: { id, linkId, ...live(now), status: { in: [OPEN, DONE] } },
    });
  }

  /** The one the person has just been busy with: the next text is for it. */
  findCurrent(userId: string, now: Date): Promise<TeamBookingDraft | null> {
    return this.db.teamBookingDraft.findFirst({
      where: { link: { userId }, ...live(now), status: OPEN },
      orderBy: { touchedAt: 'desc' },
    });
  }

  /** Where the draft of the person is, to check them against it. */
  async locationOf(id: string, userId: string): Promise<string | null> {
    const row = await this.db.teamBookingDraft.findFirst({
      where: { id, link: { userId } },
      select: { locationId: true },
    });
    return row?.locationId ?? null;
  }

  /** One with a day and no client: a found client card may go on with it. */
  findWithoutClient(
    linkId: string,
    locationIds: string[],
    now: Date,
  ): Promise<TeamBookingDraft | null> {
    return this.db.teamBookingDraft.findFirst({
      where: {
        linkId,
        locationId: { in: locationIds },
        ...live(now),
        status: OPEN,
        clientId: null,
        isAnonymous: false,
        // A new client is typed already.
        NOT: {
          isNewClient: true,
          clientName: { not: null },
          clientPhone: { not: null },
        },
        day: { not: null },
      },
      orderBy: { touchedAt: 'desc' },
    });
  }

  /** Null: a parallel answer has changed, finished or dropped it. */
  async change(
    { id, version }: TeamBookingDraft,
    data: DraftData,
    now: Date,
  ): Promise<TeamBookingDraft | null> {
    const [draft] = await this.db.teamBookingDraft.updateManyAndReturn({
      where: { id, version, status: OPEN },
      data: { ...data, version: { increment: 1 }, touchedAt: now },
    });
    return draft ?? null;
  }

  /** A message shows one draft: the one it showed before loses it, or the next «Записать» would delete the card in it. */
  async setMessage(
    { id, linkId }: TeamBookingDraft,
    messageId: number,
    now: Date,
  ): Promise<void> {
    await this.db.$transaction([
      this.db.teamBookingDraft.updateMany({
        where: { linkId, messageId, id: { not: id } },
        data: { messageId: null },
      }),
      this.db.teamBookingDraft.updateMany({
        where: { id },
        data: { messageId, touchedAt: now },
      }),
    ]);
  }

  async finish(id: string, bookingId: string): Promise<void> {
    await this.db.teamBookingDraft.updateMany({
      where: { id },
      data: { status: DONE, bookingId },
    });
  }

  /** One that became a booking stays. */
  async drop(
    id: string,
    userId: string,
  ): Promise<{ bookingId: string | null; messageId: number | null }> {
    const mine = { id, link: { userId } };
    await this.db.teamBookingDraft.updateMany({
      where: { ...mine, status: OPEN },
      data: { status: DROPPED },
    });
    const draft = await this.db.teamBookingDraft.findFirst({
      where: mine,
      select: { bookingId: true, messageId: true },
    });
    return draft ?? { bookingId: null, messageId: null };
  }

  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.teamBookingDraft.deleteMany({
      where: { touchedAt: { lt: subHours(now, DRAFT_HOURS) } },
    });
    return count;
  }
}

const live = (now: Date) => ({
  touchedAt: { gte: subHours(now, DRAFT_HOURS) },
});
