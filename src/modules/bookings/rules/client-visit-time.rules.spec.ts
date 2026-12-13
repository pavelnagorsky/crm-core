import { BookingExecutionMode } from '@prisma/client';
import { BundleMetrics } from '../../services/utils/bundle-metrics.js';
import { clientItemEnd, clientVisitEnd } from './client-visit-time.rules.js';

const at = (time: string) => new Date(`2026-12-14T${time}:00.000Z`);
const service = (durationMinutes: number, bufferMinutes: number) => ({
  service: { durationMinutes, bufferMinutes },
});

describe('client visit time', () => {
  it('ends a service without the preparation after it', () => {
    expect(
      clientItemEnd({ startAt: at('12:00'), serviceDuration: 45 }),
    ).toEqual(at('12:45'));
  });

  it('keeps the preparation between services and drops the one after the last', () => {
    // 60 min + 10 min preparation, then 30 min + 10 min preparation from 13:10.
    const end = clientVisitEnd({
      startAt: at('12:00'),
      items: [
        { startAt: at('12:00'), serviceDuration: 60 },
        { startAt: at('13:10'), serviceDuration: 30 },
      ],
    });
    expect(end).toEqual(at('13:40'));
  });

  it('ends a parallel visit with its longest service', () => {
    const end = clientVisitEnd({
      startAt: at('12:00'),
      items: [
        { startAt: at('12:00'), serviceDuration: 90 },
        { startAt: at('12:00'), serviceDuration: 60 },
      ],
    });
    expect(end).toEqual(at('13:30'));
  });

  it('counts a sequential bundle without the last preparation', () => {
    const bundle = {
      executionMode: BookingExecutionMode.SEQUENTIAL,
      items: [service(60, 10), service(30, 15)],
    };
    expect(BundleMetrics.durationMinutes(bundle)).toBe(115);
    expect(BundleMetrics.clientDurationMinutes(bundle)).toBe(100);
  });

  it('counts a parallel bundle by its longest service', () => {
    const bundle = {
      executionMode: BookingExecutionMode.PARALLEL,
      items: [service(60, 30), service(80, 5)],
    };
    expect(BundleMetrics.durationMinutes(bundle)).toBe(90);
    expect(BundleMetrics.clientDurationMinutes(bundle)).toBe(80);
  });
});
