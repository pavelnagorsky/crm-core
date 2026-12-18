import { BusinessType, DurationMode, StaffKind } from '@prisma/client';
import { isServiceDurationValid } from '../../../services/rules/service-duration.rules.js';
import { STARTER_CATALOG } from './starter-catalog.constants.js';

const services = (type: keyof typeof STARTER_CATALOG) =>
  STARTER_CATALOG[type].flatMap((category) => category.services);

describe('STARTER_CATALOG hourly services', () => {
  it.each([
    BusinessType.BILLIARDS,
    BusinessType.KARAOKE,
    BusinessType.SAUNA,
    BusinessType.GAMING_CLUB,
    BusinessType.SPORTS_COURTS,
    BusinessType.PHOTO_STUDIO,
  ] as const)('%s has hourly resource services on a valid grid', (type) => {
    const hourly = services(type).filter((service) => 'hourly' in service);
    expect(hourly.length).toBeGreaterThanOrEqual(1);
    for (const service of hourly) {
      expect(service.performerKind).toBe(StaffKind.RESOURCE);
      const { min, max, step } = service.hourly!;
      expect(
        isServiceDurationValid({
          durationMode: DurationMode.RANGE,
          durationMinutes: service.durationMinutes,
          durationMinMinutes: min,
          durationMaxMinutes: max,
          durationStepMinutes: step,
        }),
      ).toBe(true);
    }
  });

  it('billiards: Russian billiards and pool, 60-240 minutes by 30, 120 by default', () => {
    expect(services(BusinessType.BILLIARDS)).toMatchObject([
      {
        title: 'Русский бильярд',
        durationMinutes: 120,
        hourly: { min: 60, max: 240, step: 30 },
      },
      {
        title: 'Пул',
        durationMinutes: 120,
        hourly: { min: 60, max: 240, step: 30 },
      },
    ]);
  });

  it('services of people have no grid', () => {
    for (const service of services(BusinessType.BARBERSHOP)) {
      expect(service.performerKind).toBe(StaffKind.PERSON);
      expect('hourly' in service).toBe(false);
    }
  });
});
