import { phoneTail, shortTail } from './phone-text.js';

describe('phone text', () => {
  it.each([
    ['+375291234567', '+375 29 ···-45-67'],
    ['+79121234567', '+7 912 ···-45-67'],
    ['+48501234567', '+48 50 ···-45-67'],
    ['+1234', '···34'],
  ])('%s is shown as %s', (phone, text) => {
    expect(phoneTail(phone)).toBe(text);
  });

  it('keeps four digits in the short form', () => {
    expect(shortTail('+375291234567')).toBe('···-45-67');
  });
});
