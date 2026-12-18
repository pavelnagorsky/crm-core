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

describe('STARTER_CATALOG guests', () => {
  const withGuests = (type: keyof typeof STARTER_CATALOG) =>
    services(type).filter((service) => 'guests' in service);

  it('sauna and karaoke halls have guests with an extra price in every currency', () => {
    for (const type of [BusinessType.SAUNA, BusinessType.KARAOKE] as const) {
      const all = services(type);
      expect(withGuests(type)).toHaveLength(all.length);
      for (const service of all) {
        const { max, included, extra } = service.guests!;
        expect(max).toBeGreaterThanOrEqual(2);
        expect(included).toBeGreaterThanOrEqual(1);
        expect(included).toBeLessThan(max);
        expect(Object.keys(extra).sort()).toEqual(
          Object.keys(service.prices).sort(),
        );
      }
    }
  });

  it('sauna: up to 8, 4 included, 5 BYN for a guest', () => {
    expect(services(BusinessType.SAUNA)[0].guests).toMatchObject({
      max: 8,
      included: 4,
      extra: { BYN: '5' },
    });
  });

  it('billiards and people services have no guests', () => {
    expect(withGuests(BusinessType.BILLIARDS)).toHaveLength(0);
    expect(withGuests(BusinessType.BARBERSHOP)).toHaveLength(0);
  });
});
