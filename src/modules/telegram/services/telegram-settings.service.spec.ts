import { ConfigService } from '@nestjs/config';
import { TelegramSettings } from './telegram-settings.service.js';

const all = {
  botKey: 'a',
  outboxKey: 'b',
  outboxUrl: 'http://bot.test',
  botUsername: 'team_bot',
};
const settings = (telegram: object) =>
  new TelegramSettings(new ConfigService({ telegram }));

describe('TelegramSettings', () => {
  it('is on with everything set and off with nothing', () => {
    expect(settings(all).enabled).toBe(true);
    expect(settings({}).enabled).toBe(false);
  });

  it('does not start half set up and names what is missing, not the keys', () => {
    expect(() =>
      settings({ ...all, outboxUrl: '', botUsername: undefined }),
    ).toThrow(
      'the Telegram bot is not set up: no BOT_OUTBOX_URL, TELEGRAM_BOT_USERNAME',
    );
  });

  it('refuses one key for both sides', () => {
    expect(() => settings({ ...all, outboxKey: 'a' })).toThrow('must differ');
  });
});
