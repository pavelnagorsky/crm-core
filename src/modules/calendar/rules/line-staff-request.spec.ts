import { describe, expect, it } from 'vitest';
import { StaffLine } from '../interfaces/staff-line.interface.js';
import { lineStaffRequest } from './line-staff-request.js';

const line = (
  serviceId: string,
  stage: number,
  clientShare: boolean,
): StaffLine => ({
  serviceId,
  stage,
  clientShare,
});
const failsWith = (errorCode: string) => expect.objectContaining({ errorCode });

/** Two people, two services one after another: contact and guest in each stage. */
const company: StaffLine[] = [
  line('cut', 0, true),
  line('cut', 0, false),
  line('color', 1, true),
  line('color', 1, false),
];

describe('lineStaffRequest', () => {
  it('asks nobody when nothing is chosen', () => {
    expect(lineStaffRequest(company)).toEqual([null, null, null, null]);
  });

  it('staffId goes to the client lines only, guests get any staff', () => {
    expect(lineStaffRequest(company, 'anna')).toEqual([
      'anna',
      null,
      'anna',
      null,
    ]);
  });

  it('staffId may serve the contact in every stage of a sequential visit', () => {
    expect(
      lineStaffRequest([line('a', 0, true), line('b', 1, true)], 'anna'),
    ).toEqual(['anna', 'anna']);
  });

  it('staffId with two client lines in one stage is refused', () => {
    expect(() =>
      lineStaffRequest([line('a', 0, true), line('b', 0, true)], 'anna'),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_INVALID'));
  });

  it('staffAssignments go per service to the client lines, guests stay free', () => {
    expect(
      lineStaffRequest(company, null, [
        { serviceId: 'cut', staffId: 'anna' },
        { serviceId: 'color', staffId: 'boris' },
      ]),
    ).toEqual(['anna', null, 'boris', null]);
  });

  it('a null staff in an assignment means any staff', () => {
    expect(
      lineStaffRequest(company, null, [
        { serviceId: 'cut', staffId: null },
        { serviceId: 'color', staffId: 'boris' },
      ]),
    ).toEqual([null, null, 'boris', null]);
  });

  it('the same member for two services of one stage is refused', () => {
    expect(() =>
      lineStaffRequest([line('a', 0, true), line('b', 0, true)], null, [
        { serviceId: 'a', staffId: 'anna' },
        { serviceId: 'b', staffId: 'anna' },
      ]),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_OVERLAP'));
  });

  it('the same member in different stages is fine', () => {
    expect(
      lineStaffRequest(company, null, [
        { serviceId: 'cut', staffId: 'anna' },
        { serviceId: 'color', staffId: 'anna' },
      ]),
    ).toEqual(['anna', null, 'anna', null]);
  });

  it('staffId together with assignments is a conflict', () => {
    expect(() =>
      lineStaffRequest(company, 'anna', [
        { serviceId: 'cut', staffId: 'boris' },
      ]),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_CONFLICT'));
  });

  it('an assignment for an unknown service or a service twice is invalid', () => {
    expect(() =>
      lineStaffRequest(company, null, [
        { serviceId: 'other', staffId: 'anna' },
      ]),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_INVALID'));
    expect(() =>
      lineStaffRequest(company, null, [
        { serviceId: 'cut', staffId: 'anna' },
        { serviceId: 'cut', staffId: 'boris' },
      ]),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_INVALID'));
  });

  describe('manual items', () => {
    it('name the member of a line by its index, guests included', () => {
      expect(
        lineStaffRequest(company, null, null, [
          undefined,
          { serviceId: 'cut', staffId: 'boris' },
        ]),
      ).toEqual([null, 'boris', null, null]);
    });

    it('agree with the visit staff of the same line', () => {
      expect(
        lineStaffRequest(company, 'anna', null, [
          { serviceId: 'cut', staffId: 'anna' },
        ]),
      ).toEqual(['anna', null, 'anna', null]);
    });

    it('conflict with the visit staff of the same line', () => {
      expect(() =>
        lineStaffRequest(company, 'anna', null, [
          { serviceId: 'cut', staffId: 'boris' },
        ]),
      ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_CONFLICT'));
    });

    it('conflict with the service assignment of a client line', () => {
      expect(() =>
        lineStaffRequest(
          company,
          null,
          [{ serviceId: 'cut', staffId: 'anna' }],
          [{ serviceId: 'cut', staffId: 'boris' }],
        ),
      ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_CONFLICT'));
    });

    it('may name a guest member different from the service assignment', () => {
      expect(
        lineStaffRequest(
          company,
          null,
          [{ serviceId: 'cut', staffId: 'anna' }],
          [undefined, { serviceId: 'cut', staffId: 'boris' }],
        ),
      ).toEqual(['anna', 'boris', null, null]);
    });

    it('naming one member on two lines of one stage is refused', () => {
      expect(() =>
        lineStaffRequest(company, null, null, [
          { serviceId: 'cut', staffId: 'anna' },
          { serviceId: 'cut', staffId: 'anna' },
        ]),
      ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_OVERLAP'));
    });
  });

  it('a duplicate member in a stage between a client and a guest line is refused', () => {
    expect(() =>
      lineStaffRequest(
        company,
        null,
        [{ serviceId: 'cut', staffId: 'anna' }],
        [undefined, { serviceId: 'cut', staffId: 'anna' }],
      ),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_OVERLAP'));
  });

  it('online a resource named for several places is 400 BOOKING_STAFF_PARTY_CONFLICT', () => {
    const tables = [line('pool', 0, true), line('pool', 0, true)];
    expect(() => lineStaffRequest(tables, 'table-1')).toThrow(
      failsWith('BOOKING_STAFF_PARTY_CONFLICT'),
    );
    expect(() =>
      lineStaffRequest(tables, null, [
        { serviceId: 'pool', staffId: 'table-1' },
      ]),
    ).toThrow(failsWith('BOOKING_STAFF_PARTY_CONFLICT'));
  });

  it('the cabinet names a resource per place', () => {
    const tables = [line('pool', 0, true), line('pool', 0, true)];
    expect(
      lineStaffRequest(tables, null, null, [
        { serviceId: 'pool', staffId: 'table-1' },
        { serviceId: 'pool', staffId: 'table-2' },
      ]),
    ).toEqual(['table-1', 'table-2']);
  });

  it('the cabinet gives the named resource to the first place, the others to any or the named', () => {
    const tables = [
      line('pool', 0, true),
      line('pool', 0, true),
      line('pool', 0, true),
    ];
    expect(lineStaffRequest(tables, 'table-1', null, [], false)).toEqual([
      'table-1',
      null,
      null,
    ]);
    expect(
      lineStaffRequest(
        tables,
        'table-1',
        null,
        [undefined, { serviceId: 'pool', staffId: 'table-3' }],
        false,
      ),
    ).toEqual(['table-1', 'table-3', null]);
  });

  it('the cabinet still refuses the named resource on a second place', () => {
    const tables = [line('pool', 0, true), line('pool', 0, true)];
    expect(() =>
      lineStaffRequest(
        tables,
        'table-1',
        null,
        [undefined, { serviceId: 'pool', staffId: 'table-1' }],
        false,
      ),
    ).toThrow(failsWith('BOOKING_STAFF_ASSIGNMENT_OVERLAP'));
  });
});
