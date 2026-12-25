import { fullAccount, shortAccount } from './telegram-account.js';

describe('names of a Telegram account', () => {
  it('uses the username when there is one', () => {
    const account = { name: 'Ольга', username: 'olga' };
    expect(shortAccount(account)).toBe('@olga');
    expect(fullAccount(account)).toBe('Ольга (@olga)');
  });

  it('falls back to the name', () => {
    const account = { name: 'Ольга', username: null };
    expect(shortAccount(account)).toBe('Ольга');
    expect(fullAccount(account)).toBe('Ольга');
  });
});
