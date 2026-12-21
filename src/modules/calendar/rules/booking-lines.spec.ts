import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { LinePartyMode } from '../enums/line-party-mode.enum.js';
import { PUBLIC_PARTY_MAX } from '../constants/party.constants.js';
import {
  assertLineCount,
  assertPartyAllowed,
  buildLines,
  bundlePartySize,
  clientShares,
  partyModeOf,
  partySizeOf,
  planLines,
} from './booking-lines.js';

const notAllowed = expect.objectContaining({
  errorCode: 'BOOKING_PARTY_NOT_ALLOWED',
});
const line = (serviceId: string, stage: number) => ({
  serviceId,
  stage,
  people: 1,
});
const persons = (count: number): LinePartyMode[] =>
  Array.from({ length: count }, () => LinePartyMode.PERSON);
const PERSON_SERVICE = { performerKind: StaffKind.PERSON, peopleMax: null };

describe('buildLines', () => {
  it('one person, services one after another: a stage each', () => {
    expect(buildLines(persons(3), false, 1)).toEqual([
      { service: 0, stage: 0, clientShare: true, people: 1 },
      { service: 1, stage: 1, clientShare: true, people: 1 },
      { service: 2, stage: 2, clientShare: true, people: 1 },
    ]);
  });

  it('one person, together: everything in stage 0', () => {
    expect(buildLines(persons(2), true, 1)).toEqual([
      { service: 0, stage: 0, clientShare: true, people: 1 },
      { service: 1, stage: 0, clientShare: true, people: 1 },
    ]);
  });

  it('two people, sequential: both do a service in its stage, the contact first', () => {
    expect(buildLines(persons(2), false, 2)).toEqual([
      { service: 0, stage: 0, clientShare: true, people: 1 },
      { service: 0, stage: 0, clientShare: false, people: 1 },
      { service: 1, stage: 1, clientShare: true, people: 1 },
      { service: 1, stage: 1, clientShare: false, people: 1 },
    ]);
  });

  it('three people, together: lines go person by person, the contact first', () => {
    const lines = buildLines(persons(2), true, 3);
    expect(lines).toHaveLength(6);
    expect(lines.every((entry) => entry.stage === 0)).toBe(true);
    expect(lines.map((entry) => entry.service)).toEqual([0, 1, 0, 1, 0, 1]);
    expect(lines.map((entry) => entry.clientShare)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('puts the contact lines before guests in every stage', () => {
    for (const together of [false, true]) {
      const lines = buildLines(persons(3), together, 3);
      for (const stage of new Set(lines.map((entry) => entry.stage))) {
        const shares = lines
          .filter((entry) => entry.stage === stage)
          .map((entry) => entry.clientShare);
        expect(shares).toEqual([...shares].sort((a, b) => +b - +a));
        expect(shares[0]).toBe(true);
      }
    }
  });
});

describe('clientShares', () => {
  it('the first line of a service in a stage is the contact, the next ones are guests', () => {
    expect(
      clientShares(
        [
          line('cut', 0),
          line('cut', 0),
          line('color', 1),
          line('color', 1),
          line('color', 1),
        ],
        new Set(),
      ),
    ).toEqual([true, false, true, false, false]);
  });

  it('the same service in another stage has its own contact line', () => {
    expect(clientShares([line('cut', 0), line('cut', 1)], new Set())).toEqual([
      true,
      true,
    ]);
  });

  it('services of one stage are each the contact own', () => {
    expect(clientShares([line('cut', 0), line('color', 0)], new Set())).toEqual(
      [true, true],
    );
  });
});

describe('partySizeOf', () => {
  it('is 1 for one person and for no lines', () => {
    expect(partySizeOf([])).toBe(1);
    expect(partySizeOf([line('cut', 0), line('color', 1)])).toBe(1);
  });

  it('is the most lines of one service in one stage', () => {
    expect(
      partySizeOf([
        line('cut', 0),
        line('cut', 0),
        line('cut', 0),
        line('color', 0),
        line('color', 0),
        line('cut', 1),
      ]),
    ).toBe(3);
  });

  it('does not add up one service across stages', () => {
    expect(partySizeOf([line('cut', 0), line('cut', 1), line('cut', 2)])).toBe(
      1,
    );
  });

  it('agrees with buildLines', () => {
    for (const size of [1, 2, 5])
      for (const together of [false, true]) {
        const lines = buildLines(persons(3), together, size).map((entry) =>
          line(`s${entry.service}`, entry.stage),
        );
        expect(partySizeOf(lines)).toBe(size);
      }
  });
});

describe('assertLineCount', () => {
  it('passes up to the maximum', () => {
    expect(() => assertLineCount(30, 30)).not.toThrow();
  });

  it('refuses over the maximum', () => {
    expect(() => assertLineCount(31, 30)).toThrow(
      expect.objectContaining({ errorCode: 'BOOKING_TOO_MANY_LINES' }),
    );
  });
});

describe('assertPartyAllowed', () => {
  const cut = (count: number, stage = 0) =>
    Array.from({ length: count }, () => line('cut', stage));

  it('one person is always allowed, even when the service has no party size', () => {
    expect(() =>
      assertPartyAllowed(cut(1), new Map([['cut', null]]), null),
    ).not.toThrow();
    expect(() =>
      assertPartyAllowed(cut(1), new Map(), PUBLIC_PARTY_MAX),
    ).not.toThrow();
  });

  it('a service without maxPartySize takes only one person', () => {
    expect(() =>
      assertPartyAllowed(cut(2), new Map([['cut', null]]), null),
    ).toThrow(notAllowed);
    expect(() => assertPartyAllowed(cut(2), new Map(), null)).toThrow(
      notAllowed,
    );
  });

  it('takes people up to the service maximum in the cabinet', () => {
    const max = new Map([['cut', 8]]);
    expect(() => assertPartyAllowed(cut(8), max, null)).not.toThrow();
    expect(() => assertPartyAllowed(cut(9), max, null)).toThrow(notAllowed);
  });

  it('online takes no more than the public maximum even when the service allows more', () => {
    const max = new Map([['cut', 20]]);
    expect(() =>
      assertPartyAllowed(cut(PUBLIC_PARTY_MAX), max, PUBLIC_PARTY_MAX),
    ).not.toThrow();
    expect(() =>
      assertPartyAllowed(cut(PUBLIC_PARTY_MAX + 1), max, PUBLIC_PARTY_MAX),
    ).toThrow(notAllowed);
  });

  it('the cabinet without a public maximum is limited by the service only', () => {
    expect(() =>
      assertPartyAllowed(
        cut(PUBLIC_PARTY_MAX + 1),
        new Map([['cut', 20]]),
        null,
      ),
    ).not.toThrow();
  });

  it('online takes the smaller of the service and public maximums', () => {
    expect(() =>
      assertPartyAllowed(cut(3), new Map([['cut', 2]]), PUBLIC_PARTY_MAX),
    ).toThrow(notAllowed);
  });

  it('counts every service and stage on its own', () => {
    const max = new Map([
      ['cut', 2],
      ['color', 2],
    ]);
    expect(() =>
      assertPartyAllowed(
        [...cut(2, 0), ...cut(2, 1), line('color', 0), line('color', 0)],
        max,
        null,
      ),
    ).not.toThrow();
    expect(() =>
      assertPartyAllowed(
        [...cut(2, 0), line('color', 0), line('color', 0), line('color', 0)],
        max,
        null,
      ),
    ).toThrow(notAllowed);
  });
});

describe('bundlePartySize', () => {
  it('a regular bundle takes one person, with or without partySize 1', () => {
    expect(bundlePartySize(null, undefined)).toBe(1);
    expect(bundlePartySize(null, 1)).toBe(1);
  });

  it('a regular bundle refuses a company', () => {
    expect(() => bundlePartySize(null, 2)).toThrow(notAllowed);
  });

  it('a bundle for N people takes exactly N, or nothing and then N', () => {
    expect(bundlePartySize(4, 4)).toBe(4);
    expect(bundlePartySize(4, undefined)).toBe(4);
  });

  it('a bundle for N people refuses any other number', () => {
    expect(() => bundlePartySize(4, 3)).toThrow(notAllowed);
    expect(() => bundlePartySize(4, 5)).toThrow(notAllowed);
    expect(() => bundlePartySize(4, 1)).toThrow(notAllowed);
  });
});

describe('planLines', () => {
  const tooMany = expect.objectContaining({
    errorCode: 'BOOKING_TOO_MANY_LINES',
  });
  const manicure = { id: 'manicure', maxPartySize: 10, ...PERSON_SERVICE };
  const pedicure = { id: 'pedicure', maxPartySize: 10, ...PERSON_SERVICE };

  it('a line per person and service, the contact first in every stage', () => {
    expect(
      planLines({
        services: [manicure, pedicure],
        bundle: null,
        partySize: 2,
        cabinet: false,
      }),
    ).toEqual([
      {
        service: 0,
        stage: 0,
        clientShare: true,
        people: 1,
        serviceId: 'manicure',
      },
      {
        service: 0,
        stage: 0,
        clientShare: false,
        people: 1,
        serviceId: 'manicure',
      },
      {
        service: 1,
        stage: 1,
        clientShare: true,
        people: 1,
        serviceId: 'pedicure',
      },
      {
        service: 1,
        stage: 1,
        clientShare: false,
        people: 1,
        serviceId: 'pedicure',
      },
    ]);
  });

  it('online at most PUBLIC_PARTY_MAX people, the cabinet by the service limit', () => {
    const request = {
      services: [manicure],
      bundle: null,
      partySize: PUBLIC_PARTY_MAX + 1,
    };
    expect(() => planLines({ ...request, cabinet: false })).toThrow(notAllowed);
    expect(planLines({ ...request, cabinet: true })).toHaveLength(
      PUBLIC_PARTY_MAX + 1,
    );
  });

  it('a service for one person takes no company', () => {
    expect(() =>
      planLines({
        services: [{ id: 'cut', maxPartySize: null, ...PERSON_SERVICE }],
        bundle: null,
        partySize: 2,
        cabinet: true,
      }),
    ).toThrow(notAllowed);
  });

  it('a bundle for N people takes exactly N, its services limits do not apply', () => {
    const lines = planLines({
      services: [
        { id: 'spa', maxPartySize: null, ...PERSON_SERVICE },
        { id: 'tea', maxPartySize: null, ...PERSON_SERVICE },
      ],
      bundle: { people: 2, together: true },
      cabinet: false,
    });
    expect(lines).toHaveLength(4);
    expect(lines.every((line) => line.stage === 0)).toBe(true);
    expect(() =>
      planLines({
        services: [{ id: 'spa', maxPartySize: null, ...PERSON_SERVICE }],
        bundle: { people: 2, together: false },
        partySize: 3,
        cabinet: false,
      }),
    ).toThrow(notAllowed);
  });

  it('online at most 24 lines, the cabinet 30', () => {
    const services = Array.from({ length: 5 }, (_, index) => ({
      id: `s${index}`,
      maxPartySize: 10,
      ...PERSON_SERVICE,
    }));
    expect(() =>
      planLines({ services, bundle: null, partySize: 5, cabinet: false }),
    ).toThrow(tooMany);
    expect(
      planLines({ services, bundle: null, partySize: 6, cabinet: true }),
    ).toHaveLength(30);
    expect(() =>
      planLines({ services, bundle: null, partySize: 7, cabinet: true }),
    ).toThrow(tooMany);
  });
});

describe('resources (docs/resources-rental-tech.md, 6)', () => {
  const sauna = {
    id: 'sauna',
    performerKind: StaffKind.RESOURCE,
    maxPartySize: null,
    peopleMax: 8,
  };
  const pool = {
    id: 'pool',
    performerKind: StaffKind.RESOURCE,
    maxPartySize: 4,
    peopleMax: null,
  };
  const invalidPeople = expect.objectContaining({
    errorCode: 'BOOKING_PEOPLE_INVALID',
  });

  it('partyModeOf: guests, places, people', () => {
    expect(partyModeOf(sauna)).toBe(LinePartyMode.GUESTS);
    expect(partyModeOf(pool)).toBe(LinePartyMode.PLACES);
    expect(
      partyModeOf({ performerKind: StaffKind.PERSON, peopleMax: null }),
    ).toBe(LinePartyMode.PERSON);
  });

  it('guests on one resource: one line with everyone, online above PUBLIC_PARTY_MAX', () => {
    expect(
      planLines({
        services: [sauna],
        bundle: null,
        partySize: 8,
        cabinet: false,
      }),
    ).toEqual([
      {
        service: 0,
        stage: 0,
        clientShare: true,
        people: 8,
        serviceId: 'sauna',
      },
    ]);
  });

  it('guests are limited by peopleMax in both channels', () => {
    for (const cabinet of [false, true])
      expect(() =>
        planLines({ services: [sauna], bundle: null, partySize: 9, cabinet }),
      ).toThrow(invalidPeople);
  });

  it("several places: a line each, all of them the contact's", () => {
    const lines = planLines({
      services: [pool],
      bundle: null,
      partySize: 3,
      cabinet: false,
    });
    expect(lines).toHaveLength(3);
    expect(
      lines.every((entry) => entry.clientShare && entry.people === 1),
    ).toBe(true);
    expect(() =>
      planLines({
        services: [pool],
        bundle: null,
        partySize: 5,
        cabinet: true,
      }),
    ).toThrow(notAllowed);
  });

  it('a resource without places takes one', () => {
    expect(() =>
      planLines({
        services: [{ ...pool, maxPartySize: null }],
        bundle: null,
        partySize: 2,
        cabinet: true,
      }),
    ).toThrow(notAllowed);
  });

  it("clientShares: every place of a resource is the contact's", () => {
    expect(
      clientShares(
        [line('pool', 0), line('pool', 0), line('cut', 0), line('cut', 0)],
        new Set(['pool']),
      ),
    ).toEqual([true, true, true, false]);
  });

  it('partySizeOf counts the guests of a resource line and the places', () => {
    expect(partySizeOf([{ ...line('sauna', 0), people: 6 }])).toBe(6);
    expect(partySizeOf([line('pool', 0), line('pool', 0)])).toBe(2);
  });
});
