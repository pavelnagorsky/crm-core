import { TeamBookingDraft, TeamBookingDraftStatus } from '@prisma/client';
import { DraftData } from '../interfaces/draft-data.type.js';

/** Rows of drafts in memory. */
export class DraftRowsFake {
  row: TeamBookingDraft | null = null;

  async create(linkId: string, locationId: string, data: DraftData, now: Date) {
    this.row = {
      id: 'draft',
      linkId,
      locationId,
      status: TeamBookingDraftStatus.OPEN,
      version: 1,
      editing: null,
      serviceFirst: false,
      clientId: null,
      clientName: null,
      clientPhone: null,
      isNewClient: false,
      isAnonymous: false,
      serviceIds: [],
      durationMinutes: null,
      staffId: null,
      day: null,
      time: null,
      shownDay: null,
      windowFrom: null,
      windowTo: null,
      staffIds: [],
      total: null,
      bookingId: null,
      idempotencyKey: '00000000-0000-4000-8000-000000000000',
      messageId: null,
      touchedAt: now,
      createdAt: now,
      ...data,
    } as TeamBookingDraft;
    return { draft: this.row, unfinished: null };
  }

  locationOf = async () => this.row?.locationId ?? null;
  find = async () =>
    this.row?.status === TeamBookingDraftStatus.DROPPED ? null : this.row;
  findCurrent = async () =>
    this.row?.status === TeamBookingDraftStatus.OPEN ? this.row : null;

  async change({ version }: TeamBookingDraft, data: DraftData) {
    if (
      this.row?.status !== TeamBookingDraftStatus.OPEN ||
      this.row.version !== version
    )
      return null;
    this.row = {
      ...this.row,
      ...data,
      version: this.row.version + 1,
    } as TeamBookingDraft;
    if (data.total)
      this.row.total = { toFixed: () => String(data.total) } as never;
    return this.row;
  }

  async finish(_id: string, bookingId: string) {
    this.row = {
      ...this.row!,
      status: TeamBookingDraftStatus.DONE,
      bookingId,
    };
  }

  async drop() {
    const row = this.row!;
    if (row.status === TeamBookingDraftStatus.OPEN)
      this.row = { ...row, status: TeamBookingDraftStatus.DROPPED };
    return { bookingId: row.bookingId, messageId: row.messageId };
  }
}
