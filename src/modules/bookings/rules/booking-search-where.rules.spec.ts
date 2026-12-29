import { bookingSearchWhere } from './booking-search-where.rules.js';

const narrow = (search: string) =>
  JSON.stringify(
    bookingSearchWhere('location-1', { search }, undefined, undefined, true).OR,
  );

describe('bookingSearchWhere, narrow search', () => {
  it('finds a phone by the last four digits or whole, never by a part', () => {
    expect(narrow('45-67')).toContain('{"clientPhone":{"endsWith":"4567"}}');
    expect(narrow('29 123 45 67')).toContain('"+375291234567"');
    for (const part of ['7', '567', '34567', '29123'])
      expect(narrow(part)).not.toMatch(/endsWith|"clientPhone":\{"contains"/);
  });

  it('finds a master their own clients by a part, cancelled bookings aside', () => {
    const { OR } = bookingSearchWhere(
      'location-1',
      { search: '29 12' },
      'staff-1',
      undefined,
      true,
    );
    expect(OR).toContainEqual({
      clientPhone: { contains: '2912' },
      status: { not: 'CANCELLED' },
    });
  });

  it('looks at no email and no notes', () => {
    expect(narrow('anna')).not.toMatch(/clientEmail|otes|cancellationReason/);
  });

  it('keeps the whole search for the cabinet', () => {
    const { OR } = bookingSearchWhere('location-1', { search: '567' });
    expect(OR).toContainEqual({ clientPhone: { contains: '567' } });
  });
});
