import { describe, expect, it } from 'vitest';
import { suggestBotUsername } from './suggest-bot-username.js';

describe('suggestBotUsername', () => {
  it.each([
    ['Локон', 'lokon_zapis_bot'],
    ['Салон «Ёлка» & Ко', 'salon_elka_ko_zapis_bot'],
    ['24 часа', 'chasa_zapis_bot'],
    ['美容', 'salon_zapis_bot'],
  ])('%s', (name, expected) => {
    expect(suggestBotUsername(name)).toBe(expected);
  });

  it('fits Telegram', () => {
    const name = suggestBotUsername('Студия маникюра и педикюра на Немиге');
    expect(name.length).toBeLessThanOrEqual(32);
    expect(name).toMatch(/^[a-z][a-z0-9_]*[a-z0-9]_zapis_bot$/);
  });
});
