import { ConfigService } from '@nestjs/config';
import { TelegramOutboxMessage } from '../interfaces/telegram-outbox-message.interface.js';
import { TelegramOutboxClient } from './telegram-outbox.client.js';
import { TelegramSettings } from './telegram-settings.service.js';

const message: TelegramOutboxMessage = {
  chatId: 100,
  messageId: null,
  silent: true,
  screen: { kind: 'replaced', data: { account: '@olga', url: 'https://x' } },
};

function setup(response: Response) {
  const fetch = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetch);
  const client = new TelegramOutboxClient(
    new TelegramSettings(
      new ConfigService({
        telegram: {
          botKey: 'bot-key',
          outboxKey: 'outbox-key',
          outboxUrl: 'http://bot:3101/',
          botUsername: 'klendo_bot',
        },
      }),
    ),
  );
  return { client, fetch };
}

describe('TelegramOutboxClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the message with the key of the outbox', async () => {
    const { client, fetch } = setup(
      Response.json({ status: 'sent', messageId: 9 }),
    );
    await expect(client.send(message)).resolves.toEqual({
      status: 'sent',
      messageId: 9,
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://bot:3101/outbox');
    expect(init.headers['X-Bot-Key']).toBe('outbox-key');
    expect(init.redirect).toBe('manual');
    expect(JSON.parse(init.body)).toEqual(message);
  });

  it('posts a growing message and fails when it is not taken', async () => {
    const draft = { chatId: 100, draftId: 7, text: 'Думаю...' };
    const taken = setup(new Response(null, { status: 204 }));
    await taken.client.sendDraft(draft);
    expect(taken.fetch.mock.calls[0][0]).toBe('http://bot:3101/draft');
    const refused = setup(new Response(null, { status: 502 }));
    await expect(refused.client.sendDraft(draft)).rejects.toThrow('502');
  });

  it.each([
    { status: 'blocked' },
    { status: 'gone' },
    { status: 'rejected' },
    { status: 'retry', after: 7 },
  ])('reads $status', async (answer) => {
    await expect(
      setup(Response.json(answer)).client.send(message),
    ).resolves.toEqual(answer);
  });

  it.each([
    [
      'not 200',
      Response.json({ status: 'sent', messageId: 9 }, { status: 401 }),
    ],
    ['a redirect', new Response(null, { status: 302 })],
    ['an unknown status', Response.json({ status: 'later' })],
    ['sent without a message', Response.json({ status: 'sent' })],
    ['retry without a time', Response.json({ status: 'retry' })],
    ['not an object', Response.json(null)],
  ])('throws on %s: the queue repeats', async (_, response) => {
    await expect(setup(response).client.send(message)).rejects.toThrow(
      /telegram outbox answered/,
    );
  });
});
