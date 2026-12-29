import { Injectable } from '@nestjs/common';
import { ClientInviteMark, ClientInviteMarkKind } from '@prisma/client';
import { addDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import {
  INVITED_DAYS,
  PAUSED_DAYS,
} from '../constants/team-bot-invites.constants.js';

const DAYS: Record<ClientInviteMarkKind, number> = {
  INVITED: INVITED_DAYS,
  PAUSED: PAUSED_DAYS,
};

/** Who is not offered for some time; the whole team shares the marks. */
@Injectable()
export class ClientInviteMarks {
  constructor(private readonly db: DatabaseService) {}

  async hiddenClients(brandId: string, now: Date): Promise<Set<string>> {
    const rows = await this.db.clientInviteMark.findMany({
      where: { brandId, hiddenUntil: { gt: now } },
      select: { clientId: true },
    });
    return new Set(rows.map(({ clientId }) => clientId));
  }

  find(clientId: string, now: Date): Promise<ClientInviteMark | null> {
    return this.db.clientInviteMark.findFirst({
      where: { clientId, hiddenUntil: { gt: now } },
    });
  }

  async put(
    client: { clientId: string; brandId: string },
    kind: ClientInviteMarkKind,
    userId: string,
    now: Date,
  ): Promise<void> {
    const data = {
      kind,
      userId,
      hiddenUntil: addDays(now, DAYS[kind]),
      createdAt: now,
    };
    await this.db.clientInviteMark.upsert({
      where: { clientId: client.clientId },
      create: { ...client, ...data },
      update: data,
    });
  }

  async remove(clientId: string): Promise<void> {
    await this.db.clientInviteMark.deleteMany({ where: { clientId } });
  }

  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.clientInviteMark.deleteMany({
      where: { hiddenUntil: { lt: now } },
    });
    return count;
  }
}
