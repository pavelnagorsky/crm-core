import { PlatformContactKind } from '../enums/platform-contact-kind.enum.js';
import { pickContact } from './pick-contact.js';

const owner = { name: 'Анна', phone: '+375291111111', email: 'a@example.com' };
const locations = [
  { name: 'Немига', phone: null },
  { name: 'Восток', phone: '+375292222222' },
];

describe('pickContact', () => {
  it('takes the written contact first', () => {
    expect(
      pickContact(
        { contactName: 'Ольга', contactPhone: '+375293333333' },
        owner,
        locations,
      ),
    ).toEqual({
      kind: PlatformContactKind.PROFILE,
      name: 'Ольга',
      value: '+375293333333',
    });
  });

  it('ignores a written name without a phone', () => {
    expect(
      pickContact({ contactName: 'Ольга', contactPhone: null }, owner, []),
    ).toMatchObject({ kind: PlatformContactKind.OWNER, value: owner.phone });
  });

  it('falls back to the first location with a phone, then to the email', () => {
    const silent = { ...owner, phone: null };
    expect(pickContact(null, silent, locations)).toMatchObject({
      kind: PlatformContactKind.LOCATION,
      name: 'Восток',
    });
    expect(pickContact(null, silent, [])).toMatchObject({
      kind: PlatformContactKind.OWNER_EMAIL,
      value: owner.email,
    });
    expect(pickContact(null, null, [])).toBeNull();
  });
});
