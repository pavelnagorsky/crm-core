import { MailingFutureBookingFilter } from '../enums/mailing-future-booking-filter.enum.js';
import {
  MAILING_NO_FILTERS,
  campaignAudienceLabel,
  campaignFiltersProblem,
  normalizedCampaignFilters,
} from './mailing-campaign-filters.rules.js';

const known = {
  locationIds: new Set(['l1', 'l2']),
  staffIds: new Set(['m1']),
  serviceIds: new Set(['s1', 's2']),
  levelIds: new Set(['silver']),
  abonements: true,
};

const names = {
  locations: new Map([
    ['l1', 'Центр'],
    ['l2', 'Восток'],
  ]),
  staff: new Map([
    ['m1', 'Анна'],
    ['m2', 'Ольга'],
  ]),
  services: new Map([['s1', 'Стрижка']]),
  levels: new Map([['silver', 'Серебро']]),
};

describe('normalizedCampaignFilters', () => {
  it('drops repeats and unknown fields, absent values become null', () => {
    const raw = {
      ...MAILING_NO_FILTERS,
      locationIds: ['l1', 'l1', 'l2'],
      lastVisitFrom: undefined as unknown as null,
      extra: 'x',
    };
    expect(normalizedCampaignFilters(raw)).toEqual({
      ...MAILING_NO_FILTERS,
      locationIds: ['l1', 'l2'],
    });
  });
});

describe('campaignFiltersProblem', () => {
  it('accepts no filters and known ids', () => {
    expect(campaignFiltersProblem(MAILING_NO_FILTERS, known)).toBeNull();
    expect(
      campaignFiltersProblem(
        {
          ...MAILING_NO_FILTERS,
          locationIds: ['l1'],
          staffIds: ['m1'],
          serviceIds: ['s2'],
          levelIds: ['silver'],
          bonusesExpiring: true,
          abonementEnding: true,
          lastVisitFrom: '2026-01-01',
          lastVisitTo: '2026-01-01',
        },
        known,
      ),
    ).toBeNull();
  });

  it('names the field with an id outside the brand', () => {
    expect(campaignFiltersProblem({ ...MAILING_NO_FILTERS, locationIds: ['x'] }, known)).toBe(
      'filters.locationIds',
    );
    expect(campaignFiltersProblem({ ...MAILING_NO_FILTERS, staffIds: ['x'] }, known)).toBe(
      'filters.staffIds',
    );
    expect(campaignFiltersProblem({ ...MAILING_NO_FILTERS, serviceIds: ['x'] }, known)).toBe(
      'filters.serviceIds',
    );
    expect(campaignFiltersProblem({ ...MAILING_NO_FILTERS, levelIds: ['gold'] }, known)).toBe(
      'filters.levelIds',
    );
  });

  it('rejects bonus filters without the program and abonement ones without templates', () => {
    const noLoyalty = { ...known, levelIds: null, abonements: false };
    expect(
      campaignFiltersProblem({ ...MAILING_NO_FILTERS, levelIds: ['silver'] }, noLoyalty),
    ).toBe('filters.levelIds');
    expect(
      campaignFiltersProblem({ ...MAILING_NO_FILTERS, bonusesExpiring: true }, noLoyalty),
    ).toBe('filters.bonusesExpiring');
    expect(
      campaignFiltersProblem({ ...MAILING_NO_FILTERS, abonementEnding: true }, noLoyalty),
    ).toBe('filters.abonementEnding');
  });

  it('rejects a last visit range that ends before it starts', () => {
    expect(
      campaignFiltersProblem(
        { ...MAILING_NO_FILTERS, lastVisitFrom: '2026-02-01', lastVisitTo: '2026-01-31' },
        known,
      ),
    ).toBe('filters.lastVisitTo');
  });
});

describe('campaignAudienceLabel', () => {
  it('says «Все клиенты» without filters', () => {
    expect(campaignAudienceLabel(MAILING_NO_FILTERS, names, 2026)).toBe('Все клиенты');
  });

  it('joins the filters and capitalises the line', () => {
    expect(
      campaignAudienceLabel(
        { ...MAILING_NO_FILTERS, locationIds: ['l1'], lastVisitTo: '2026-09-01' },
        names,
        2026,
      ),
    ).toBe('Филиал «Центр» · последний визит до 01.09');
  });

  it('uses plurals, the year of another year and every filter', () => {
    expect(
      campaignAudienceLabel(
        {
          locationIds: ['l1', 'l2'],
          staffIds: ['m1', 'm2'],
          serviceIds: ['s1'],
          lastVisitFrom: '2025-12-01',
          lastVisitTo: '2026-02-01',
          futureBooking: MailingFutureBookingFilter.NO,
          birthMonth: 5,
          levelIds: ['silver'],
          bonusesExpiring: true,
          abonementEnding: true,
        },
        names,
        2026,
      ),
    ).toBe(
      'Филиалы «Центр», «Восток» · сотрудники Анна, Ольга · услуга «Стрижка» · ' +
        'последний визит с 01.12.2025 по 01.02 · нет будущей записи · ' +
        'день рождения в мае · уровень «Серебро» · бонусы сгорают · абонемент заканчивается',
    );
  });

  it('describes an open range and a future booking', () => {
    expect(
      campaignAudienceLabel(
        {
          ...MAILING_NO_FILTERS,
          lastVisitFrom: '2026-03-15',
          futureBooking: MailingFutureBookingFilter.YES,
        },
        names,
        2026,
      ),
    ).toBe('Последний визит с 15.03 · есть будущая запись');
  });
});
