import { businessRow } from '../testing/business-row.js';
import { cityGroups, locationsCountOf, teamSizeOf } from './client-groups.js';

describe('teamSizeOf', () => {
  it.each([
    [0, 'ONE'],
    [1, 'ONE'],
    [2, 'FROM_2_TO_5'],
    [5, 'FROM_2_TO_5'],
    [6, 'FROM_6_TO_10'],
    [10, 'FROM_6_TO_10'],
    [11, 'MORE_THAN_10'],
  ])('%i people', (people, size) => {
    expect(teamSizeOf(businessRow('a', { staff: { people } }))).toBe(size);
  });
});

describe('locationsCountOf', () => {
  it.each([
    [0, 'NO_DATA'],
    [1, 'ONE'],
    [2, 'TWO_OR_MORE'],
  ])('%i locations', (length, group) => {
    const locations = Array.from({ length }, () => ({}));
    expect(locationsCountOf(businessRow('a', { locations }))).toBe(group);
  });
});

describe('cityGroups', () => {
  const groups = (cities: (string | null)[]) =>
    Object.fromEntries(
      cityGroups(
        cities.map((city, index) => businessRow(String(index), { city })),
      ),
    );

  it('names 5 cities and puts the others together', () => {
    const cities = ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', 'E', 'E', 'F', 'G'];
    expect(groups([...cities, null])).toEqual({
      A: ['0', '1'],
      B: ['2', '3'],
      C: ['4', '5'],
      D: ['6', '7'],
      E: ['8', '9'],
      OTHER: ['10', '11'],
      NO_DATA: ['12'],
    });
  });

  it('names the sixth when it is the only one left', () => {
    expect(Object.keys(groups(['A', 'B', 'C', 'D', 'E', 'F']))).toHaveLength(6);
  });
});
