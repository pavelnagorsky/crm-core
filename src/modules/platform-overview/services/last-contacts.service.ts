import { Injectable } from '@nestjs/common';
import { PlatformNotesFacade } from '../../platform-notes/services/platform-notes.facade.js';
import { PlatformRequestsService } from '../../platform-requests/services/platform-requests.service.js';
import { LastContactKind } from '../enums/last-contact-kind.enum.js';
import { AttentionLine } from '../interfaces/attention-line.interface.js';
import { LastContact } from '../interfaces/last-contact.interface.js';
import { latestContacts } from '../rules/latest-contacts.js';

/** «Последний контакт»: a note about the subject or its requests, or an answer in one of them. */
@Injectable()
export class LastContactsService {
  constructor(
    private readonly notes: PlatformNotesFacade,
    private readonly requests: PlatformRequestsService,
  ) {}

  /** By the id of the business, the person or the request of a line. */
  async ofLines(
    lines: readonly AttentionLine[],
  ): Promise<Map<string, LastContact>> {
    const subjectIds = new Set(lines.map(({ subjectId }) => subjectId));
    const ids = {
      brandIds: lines.flatMap(({ business }) => business?.id ?? []),
      userIds: lines.flatMap(({ user }) => user?.id ?? []),
      requestIds: lines.flatMap(({ request }) => request?.id ?? []),
    };
    const requests = await this.requests.contacts(ids);
    const [brandNotes, userNotes, requestNotes] = await Promise.all([
      this.notes.lastByBrands(ids.brandIds),
      this.notes.lastByUsers(ids.userIds),
      this.notes.lastByRequests(requests.map(({ id }) => id)),
    ]);
    const noted = [...brandNotes, ...userNotes].map(([subjectId, note]) => ({
      subjectId,
      kind: LastContactKind.NOTE,
      at: note.createdAt,
    }));
    const talked = requests.flatMap(({ id, brandId, userId, answeredAt }) =>
      [id, brandId, userId]
        .filter((subject) => subject !== null)
        .flatMap((subjectId) => [
          ...(answeredAt
            ? [{ subjectId, kind: LastContactKind.REPLY, at: answeredAt }]
            : []),
          ...(requestNotes.has(id)
            ? [
                {
                  subjectId,
                  kind: LastContactKind.NOTE,
                  at: requestNotes.get(id)!.createdAt,
                },
              ]
            : []),
        ]),
    );
    return latestContacts(
      [...noted, ...talked].filter(({ subjectId }) =>
        subjectIds.has(subjectId),
      ),
    );
  }
}
