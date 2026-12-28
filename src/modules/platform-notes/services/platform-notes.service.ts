import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformNote, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import { NewPlatformNote } from '../interfaces/new-platform-note.interface.js';
import { PlatformNoteChanges } from '../interfaces/platform-note-changes.interface.js';
import { PlatformNoteSubject } from '../interfaces/platform-note-subject.interface.js';
import { PlatformNoteView } from '../interfaces/platform-note-view.interface.js';
import { PlatformNotesRequestDto } from '../dto/platform-notes-request.dto.js';

/** Notes of the platform administrator about a business, a person or a request. */
@Injectable()
export class PlatformNotesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly users: UserDirectoryService,
  ) {}

  async search(
    dto: PlatformNotesRequestDto,
  ): Promise<{ items: PlatformNoteView[]; totalItems: number }> {
    const where = this.subject(dto);
    const [notes, totalItems] = await Promise.all([
      this.db.platformNote.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (dto.page - 1) * dto.pageSize,
        take: dto.pageSize,
      }),
      this.db.platformNote.count({ where }),
    ]);
    return { items: await this.withAuthors(notes), totalItems };
  }

  async create(
    authorId: string,
    note: NewPlatformNote,
  ): Promise<PlatformNoteView> {
    try {
      const created = await this.db.platformNote.create({
        data: {
          ...this.subject(note),
          text: note.text,
          followUpOn: this.day(note.followUpOn),
          authorId,
        },
      });
      return this.withAuthor(created);
    } catch (error) {
      if (this.hasCode(error, PrismaErrorCode.FOREIGN_KEY_VIOLATION))
        throw new NotFoundException('Note subject not found');
      throw error;
    }
  }

  async update(
    id: string,
    changes: PlatformNoteChanges,
  ): Promise<PlatformNoteView> {
    const note = await this.find(id);
    const followUpOn = this.day(changes.followUpOn);
    const moved =
      followUpOn !== undefined &&
      followUpOn?.getTime() !== note.followUpOn?.getTime();
    return this.withAuthor(
      await this.db.platformNote.update({
        where: { id },
        data: {
          text: changes.text,
          followUpOn,
          ...(moved ? { followedAt: null } : {}),
        },
      }),
    );
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.db.platformNote.deleteMany({ where: { id } });
    if (!count) throw new NotFoundException('Note not found');
  }

  /** «Вернулся к вопросу»: a repeat keeps the first moment. */
  async done(id: string, now = new Date()): Promise<PlatformNoteView> {
    const note = await this.find(id);
    if (!note.followUpOn)
      throw new BadRequestException('The note has no day to return to');
    await this.db.platformNote.updateMany({
      where: { id, followedAt: null },
      data: { followedAt: now },
    });
    return this.withAuthor(await this.find(id));
  }

  private async find(id: string): Promise<PlatformNote> {
    const note = await this.db.platformNote.findUnique({ where: { id } });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }

  private subject({ brandId, userId, requestId }: PlatformNoteSubject) {
    if ([brandId, userId, requestId].filter(Boolean).length !== 1)
      throw new BadRequestException(
        'Pass exactly one of brandId, userId and requestId',
      );
    return { brandId, userId, requestId };
  }

  private day(value: string | null | undefined): Date | null | undefined {
    if (value === undefined || value === null) return value;
    return new Date(`${value}T00:00:00.000Z`);
  }

  private async withAuthor(note: PlatformNote): Promise<PlatformNoteView> {
    const [view] = await this.withAuthors([note]);
    return view;
  }

  private async withAuthors(
    notes: PlatformNote[],
  ): Promise<PlatformNoteView[]> {
    const authors = await this.users.contacts(
      notes.flatMap((note) => note.authorId ?? []),
    );
    const names = new Map(authors.map((user) => [user.id, user.name]));
    return notes.map((note) => ({
      ...note,
      authorName: (note.authorId && names.get(note.authorId)) || null,
    }));
  }

  private hasCode(error: unknown, code: string): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === code
    );
  }
}
