import { StaffKind } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ServiceGuests } from '../interfaces/service-guests.interface.js';
import {
  serviceGuestsError,
  serviceGuestsPayload,
} from './service-guests.rules.js';

const guests = (over: Partial<ServiceGuests> = {}): ServiceGuests => ({
  performerKind: StaffKind.RESOURCE,
  peopleMax: null,
  peopleIncluded: null,
  extraPersonPrice: null,
  maxPartySize: null,
  ...over,
});

describe('serviceGuestsError', () => {
  it('no guests is valid for people and resources', () => {
    expect(serviceGuestsError(guests())).toBeNull();
    expect(
      serviceGuestsError(guests({ performerKind: StaffKind.PERSON })),
    ).toBeNull();
  });

  it('guests on a resource: all included, or the rest with an extra price', () => {
    expect(serviceGuestsError(guests({ peopleMax: 8 }))).toBeNull();
    expect(
      serviceGuestsError(guests({ peopleMax: 8, peopleIncluded: 8 })),
    ).toBeNull();
    expect(
      serviceGuestsError(
        guests({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: 5 }),
      ),
    ).toBeNull();
  });

  it.each([
    ['guests on a service of people', { performerKind: StaffKind.PERSON, peopleMax: 4 }],
    ['max below 2', { peopleMax: 1 }],
    ['max above 50', { peopleMax: 51 }],
    ['included above max', { peopleMax: 4, peopleIncluded: 5, extraPersonPrice: 1 }],
    ['included below 1', { peopleMax: 4, peopleIncluded: 0, extraPersonPrice: 1 }],
    ['some not included without extra price', { peopleMax: 8, peopleIncluded: 4 }],
    ['negative extra price', { peopleMax: 8, peopleIncluded: 4, extraPersonPrice: -1 }],
    ['included without max', { peopleIncluded: 2 }],
    ['extra price without max', { extraPersonPrice: 2 }],
  ])('SERVICE_PEOPLE_INVALID: %s', (_name, over) => {
    expect(serviceGuestsError(guests(over))).toBe(
      ErrorCode.SERVICE_PEOPLE_INVALID,
    );
  });

  it('SERVICE_PARTY_MODE_CONFLICT: several resources and guests together', () => {
    expect(serviceGuestsError(guests({ peopleMax: 4, maxPartySize: 3 }))).toBe(
      ErrorCode.SERVICE_PARTY_MODE_CONFLICT,
    );
    expect(serviceGuestsError(guests({ maxPartySize: 3 }))).toBeNull();
  });
});

describe('serviceGuestsPayload', () => {
  it('nothing without guests; included defaults to max', () => {
    expect(
      serviceGuestsPayload({ peopleMax: null, peopleIncluded: null, extraPersonPrice: null }),
    ).toBeUndefined();
    expect(
      serviceGuestsPayload({ peopleMax: 6, peopleIncluded: null, extraPersonPrice: null }),
    ).toEqual({ peopleMax: 6, peopleIncluded: 6 });
    expect(
      serviceGuestsPayload({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: { toString: () => '5' } }),
    ).toEqual({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: '5' });
  });
});
