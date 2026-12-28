import { guestCaps } from './guest-caps.js';

it.each([
  [true, 50, 15, 25],
  [false, 150, 30, 75],
  [false, 500, 100, 250],
])(
  'trial %s, %i dialogues: %i a day, %i in all',
  (isTrial, limit, day, period) => {
    expect(guestCaps({ isTrial, limit })).toEqual({ day, period });
  },
);
