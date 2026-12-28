import { Injectable } from '@nestjs/common';
import { PlatformNote, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';

/** Notes as the lists, cards and «Требует внимания» of the admin panel read them. */
@Injectable()
export class PlatformNotesFacade {
  constructor(private readonly db: DatabaseService) {}

  /** Notes to return to on the day of `until` (UTC) or earlier, not done yet; the oldest day first. */
  openFollowUps(until: Date): Promise<PlatformNote[]> {
    return this.db.platformNote.findMany({
      where: { followedAt: null, followUpOn: { lte: until } },
      orderBy: [{ followUpOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** The newest note of each business that has one. */
  async lastByBrands(ids: string[]): Promise<Map<string, PlatformNote>> {
    if (!ids.length) return new Map();
    const notes = await this.db.platformNote.findMany({
      where: { brandId: { in: [...new Set(ids)] } },
      distinct: ['brandId'],
      orderBy: [{ brandId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    return new Map(notes.map((note) => [note.brandId!, note]));
  }

  /** Requests with a note that holds the text. */
  async findRequestIds(text: string): Promise<string[]> {
    const notes = await this.db.platformNote.findMany({
      where: {
        requestId: { not: null },
        text: { contains: text, mode: Prisma.QueryMode.insensitive },
      },
      distinct: ['requestId'],
      select: { requestId: true },
    });
    return notes.map(({ requestId }) => requestId!);
  }

  /** The newest note of each request that has one. */
  async lastByRequests(ids: string[]): Promise<Map<string, PlatformNote>> {
    if (!ids.length) return new Map();
    const notes = await this.db.platformNote.findMany({
      where: { requestId: { in: ids } },
      distinct: ['requestId'],
      orderBy: [{ requestId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    return new Map(notes.map((note) => [note.requestId!, note]));
  }

  /** The newest note of each person that has one. */
  async lastByUsers(ids: string[]): Promise<Map<string, PlatformNote>> {
    if (!ids.length) return new Map();
    const notes = await this.db.platformNote.findMany({
      where: { userId: { in: [...new Set(ids)] } },
      distinct: ['userId'],
      orderBy: [{ userId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    return new Map(notes.map((note) => [note.userId!, note]));
  }
}
