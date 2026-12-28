import { Injectable } from '@nestjs/common';
import { PhoneCodeSmsStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { PhoneCodeSnapshot } from '../interfaces/phone-code-snapshot.interface.js';

const LATEST = 10;

/** SMS codes of Klendo for the admin panel. */
@Injectable()
export class PhoneCodeDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  async snapshot(since: Date): Promise<PhoneCodeSnapshot> {
    const [counts, latest, last] = await Promise.all([
      this.db.phoneCodeSms.groupBy({
        by: ['status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.db.phoneCodeSms.findMany({
        where: {
          createdAt: { gte: since },
          status: { not: PhoneCodeSmsStatus.RESERVED },
        },
        orderBy: { createdAt: 'desc' },
        take: LATEST,
        select: { status: true },
      }),
      this.db.phoneCodeSms.findFirst({
        where: { status: PhoneCodeSmsStatus.SENT },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    const count = (status: PhoneCodeSmsStatus) =>
      counts.find((row) => row.status === status)?._count._all ?? 0;
    return {
      sent: count(PhoneCodeSmsStatus.SENT) + count(PhoneCodeSmsStatus.UNKNOWN),
      failed: count(PhoneCodeSmsStatus.FAILED),
      latest: latest.map((sms) => sms.status),
      lastSentAt: last?.createdAt ?? null,
    };
  }
}
