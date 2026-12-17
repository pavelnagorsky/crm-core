import { BookingExecutionMode, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';

export class BundleMetrics {
  /** Price for everyone: a bundle for N people sums its services for each of them. */
  static price(bundle: {
    fixedPrice: Prisma.Decimal | null;
    people: number | null;
    items: Array<{ service: { price: Prisma.Decimal } }>;
  }): Prisma.Decimal {
    return (
      bundle.fixedPrice ??
      bundle.items
        .reduce(
          (sum, item) => sum.plus(item.service.price),
          MoneyUtils.decimal(0),
        )
        .times(bundle.people ?? 1)
    );
  }

  /** Time the bundle takes in the schedule: every service with the preparation after it. */
  static durationMinutes(bundle: {
    executionMode: string;
    items: Array<{
      service: { durationMinutes: number; bufferMinutes: number };
    }>;
  }): number {
    if (bundle.executionMode === BookingExecutionMode.PARALLEL) {
      return Math.max(
        ...bundle.items.map(
          (item) => item.service.durationMinutes + item.service.bufferMinutes,
        ),
        0,
      );
    }
    return bundle.items.reduce(
      (sum, item) =>
        sum + item.service.durationMinutes + item.service.bufferMinutes,
      0,
    );
  }

  /**
   * Visit length the client sees: the preparation after the last service is the salon's time.
   * The preparation between services of a sequential bundle stays in, the client waits through it.
   */
  static clientDurationMinutes(bundle: {
    executionMode: string;
    items: Array<{
      service: { durationMinutes: number; bufferMinutes: number };
    }>;
  }): number {
    if (bundle.executionMode === BookingExecutionMode.PARALLEL) {
      return Math.max(
        ...bundle.items.map((item) => item.service.durationMinutes),
        0,
      );
    }
    const last = bundle.items.at(-1);
    return (
      BundleMetrics.durationMinutes(bundle) - (last?.service.bufferMinutes ?? 0)
    );
  }
}
