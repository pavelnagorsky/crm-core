import {
  booking,
  NOW,
  place,
} from '../../client-bot-booking/testing/fixtures.js';
import { changeWish } from './change-wish.js';

describe('changeWish', () => {
  const visit = { booking: booking(), place: place() };

  it('names the visit, so the salon does not have to ask which one', () => {
    expect(changeWish('move', visit, NOW)).toBe(
      'Прошу перенести запись: суббота, 2 января, 18:30, Маникюр, Центр',
    );
    expect(changeWish('cancel', visit, NOW)).toContain('Прошу отменить запись');
  });
});
