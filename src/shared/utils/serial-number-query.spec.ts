import { parseSerialNumberQuery } from './serial-number-query.js';

describe('parseSerialNumberQuery', () => {
  it.each(['1042', '№1042', '№ 1042', '  № 1042  '])(
    'reads %s as a serial number',
    (search) => {
      expect(parseSerialNumberQuery(search)).toBe(1042);
    },
  );

  it.each(['', 'booking 1042', '1 042', '№', '№ 0', '-1042'])(
    'ignores %s',
    (search) => {
      expect(parseSerialNumberQuery(search)).toBeNull();
    },
  );

  it('ignores values outside the database integer range', () => {
    expect(parseSerialNumberQuery('2147483648')).toBeNull();
  });
});
