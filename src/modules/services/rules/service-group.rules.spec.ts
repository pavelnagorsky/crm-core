import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import { ServiceGroup } from '../interfaces/service-group.interface.js';
import { isServiceGroupValid } from './service-group.rules.js';

const yoga: ServiceGroup = {
  kind: ServiceKind.GROUP,
  performerKind: StaffKind.PERSON,
  durationMode: DurationMode.FIXED,
  maxPartySize: null,
  groupSeats: 12,
  seatsPerBooking: 1,
};

describe('isServiceGroupValid', () => {
  it.each<[string, Partial<ServiceGroup>, boolean]>([
    ['a group with seats', {}, true],
    ['all seats in one booking', { groupSeats: 4, seatsPerBooking: 4 }, true],
    ['a resource', { performerKind: StaffKind.RESOURCE }, false],
    ['an hourly price', { durationMode: DurationMode.RANGE }, false],
    ['a company', { maxPartySize: 2 }, false],
    ['no seats', { groupSeats: null }, false],
    ['201 seats', { groupSeats: 201 }, false],
    ['no seats in a booking', { seatsPerBooking: null }, false],
    ['more seats in a booking than in the class', { groupSeats: 2, seatsPerBooking: 3 }, false],
    ['an individual service with seats', { kind: ServiceKind.INDIVIDUAL }, false],
    [
      'an individual service',
      { kind: ServiceKind.INDIVIDUAL, groupSeats: null, seatsPerBooking: null, maxPartySize: 3 },
      true,
    ],
  ])('%s', (_name, over, valid) => {
    expect(isServiceGroupValid({ ...yoga, ...over })).toBe(valid);
  });
});
