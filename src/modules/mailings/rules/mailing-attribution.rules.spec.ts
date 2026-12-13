import { attributeBookings } from './mailing-attribution.rules.js';

const at = (value: string) => new Date(value);

describe('attributeBookings', () => {
  it('gives a booking to the latest message sent before it', () => {
    const result = attributeBookings(
      [
        { id: 'old', clientId: 'c1', sendAt: at('2026-12-01T08:00:00Z') },
        { id: 'new', clientId: 'c1', sendAt: at('2026-12-05T08:00:00Z') },
      ],
      [{ id: 'b1', clientId: 'c1', createdAt: at('2026-12-06T10:00:00Z') }],
    );
    expect(result).toEqual(new Map([['b1', 'new']]));
  });

  it('ignores a message sent after the booking', () => {
    const result = attributeBookings(
      [
        { id: 'before', clientId: 'c1', sendAt: at('2026-12-01T08:00:00Z') },
        { id: 'after', clientId: 'c1', sendAt: at('2026-12-07T08:00:00Z') },
      ],
      [{ id: 'b1', clientId: 'c1', createdAt: at('2026-12-06T10:00:00Z') }],
    );
    expect(result.get('b1')).toBe('before');
  });

  it('counts a booking within 14 days and drops a later one', () => {
    const sends = [{ id: 's1', clientId: 'c1', sendAt: at('2026-12-01T08:00:00Z') }];
    expect(
      attributeBookings(sends, [
        { id: 'edge', clientId: 'c1', createdAt: at('2026-12-15T08:00:00Z') },
        { id: 'late', clientId: 'c1', createdAt: at('2026-12-15T08:00:01Z') },
      ]),
    ).toEqual(new Map([['edge', 's1']]));
  });

  it('does not fall back to an older message when the latest is too old', () => {
    const result = attributeBookings(
      [
        { id: 'a', clientId: 'c1', sendAt: at('2026-11-01T08:00:00Z') },
        { id: 'b', clientId: 'c1', sendAt: at('2026-11-02T08:00:00Z') },
      ],
      [{ id: 'b1', clientId: 'c1', createdAt: at('2026-12-01T08:00:00Z') }],
    );
    expect(result.size).toBe(0);
  });

  it('gives each booking to one message and lets a message get several', () => {
    const result = attributeBookings(
      [
        { id: 's1', clientId: 'c1', sendAt: at('2026-12-01T08:00:00Z') },
        { id: 's2', clientId: 'c2', sendAt: at('2026-12-01T08:00:00Z') },
      ],
      [
        { id: 'b1', clientId: 'c1', createdAt: at('2026-12-02T08:00:00Z') },
        { id: 'b2', clientId: 'c1', createdAt: at('2026-12-03T08:00:00Z') },
        { id: 'b3', clientId: 'c3', createdAt: at('2026-12-03T08:00:00Z') },
      ],
    );
    expect(result).toEqual(
      new Map([
        ['b1', 's1'],
        ['b2', 's1'],
      ]),
    );
  });

  it('does not give a booking created at the moment of sending', () => {
    const result = attributeBookings(
      [{ id: 's1', clientId: 'c1', sendAt: at('2026-12-01T08:00:00Z') }],
      [{ id: 'b1', clientId: 'c1', createdAt: at('2026-12-01T08:00:00Z') }],
    );
    expect(result.size).toBe(0);
  });
});
