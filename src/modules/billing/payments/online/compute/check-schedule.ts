import { ProviderOperation } from '@prisma/client';
import {
  FIRST_CHECK_MS,
  LAST_CHECK_MS,
  LATE_MONEY_MS,
} from '../constants/online-payment-timing.js';

type Asked = Pick<ProviderOperation, 'createdAt' | 'expiresAt'>;

/** When a provider is asked about an operation without being called by it: the older, the rarer. */
export class CheckSchedule {
  private constructor() {}

  /** Null: enough. */
  static next(operation: Asked, now: Date): Date | null {
    if (CheckSchedule.isOver(operation, now)) return null;
    const age = now.getTime() - operation.createdAt.getTime();
    const pause = Math.min(LAST_CHECK_MS, Math.max(FIRST_CHECK_MS, age / 4));
    return new Date(
      Math.min(now.getTime() + pause, CheckSchedule.end(operation)),
    );
  }

  static isOver(operation: Asked, now: Date): boolean {
    return now.getTime() >= CheckSchedule.end(operation);
  }

  private static end({ expiresAt }: Asked): number {
    return expiresAt.getTime() + LATE_MONEY_MS;
  }
}
