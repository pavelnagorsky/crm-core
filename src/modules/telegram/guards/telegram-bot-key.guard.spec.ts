import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TelegramSettings } from '../services/telegram-settings.service.js';
import { TelegramBotKeyGuard } from './telegram-bot-key.guard.js';

const telegram = {
  botKey: 'bot-key',
  outboxKey: 'outbox-key',
  outboxUrl: 'http://bot:3101',
  botUsername: 'klendo_bot',
};

function run(config: object, headers: Record<string, string>): boolean {
  const guard = new TelegramBotKeyGuard(
    new TelegramSettings(new ConfigService({ telegram: config })),
  );
  return guard.canActivate({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as never);
}

describe('TelegramBotKeyGuard', () => {
  it('lets the bot in by its key only', () => {
    expect(run(telegram, { 'x-bot-key': 'bot-key' })).toBe(true);
    expect(() => run(telegram, { 'x-bot-key': 'outbox-key' })).toThrow(
      UnauthorizedException,
    );
    expect(() => run(telegram, {})).toThrow(UnauthorizedException);
  });

  it('answers 404 without the settings: the feature is off', () => {
    expect(() => run({}, { 'x-bot-key': 'bot-key' })).toThrow(
      NotFoundException,
    );
  });
});
