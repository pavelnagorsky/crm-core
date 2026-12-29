import { InvitePlace } from '../interfaces/invite-place.interface.js';
import { inviteText } from './invite.text.js';

const NOW = new Date('2026-12-29T10:00:00Z');
const place = {
  location: { timezone: 'Europe/Minsk', personTerm: null, resourceTerm: null },
  day: '2026-12-30',
} as InvitePlace;
const master = (windows: number) => ({
  id: 's',
  name: 'Дмитрий Романов',
  free: Array.from({ length: windows }, (_, index) => ({
    from: `${10 + index}:00`,
    to: `${10 + index}:30`,
  })),
});

it('says who writes, when and to whom', () => {
  expect(inviteText('Анна ', 'STUDIO 12', place, master(2), NOW)).toBe(
    'Анна, здравствуйте! Это STUDIO 12. Есть свободное время: среда, 30 декабря, 10:00-10:30, 11:00-11:30, мастер Дмитрий Романов. Записать вас?',
  );
});

it('greets without a name', () => {
  expect(inviteText('', 'STUDIO 12', place, master(1), NOW)).toMatch(
    /^Здравствуйте! Это/,
  );
});

it('fits what the button copies: the last windows are left out', () => {
  const text = inviteText('Анна', 'Салон'.repeat(8), place, master(12), NOW);
  expect(text.length).toBeLessThanOrEqual(256);
  expect(text).toMatch(/Записать вас\?$/);
});
