import { SmsSendStatus } from '../enums/sms-send-status.enum.js';
import { RocketSmsProvider } from './rocket-sms.provider.js';

describe('RocketSmsProvider', () => {
  const fetchMock = vi.fn();
  const provider = new RocketSmsProvider(
    'https://sms.test',
    'login',
    'hash',
    'Klendo',
  );
  const message = { phone: '+375291112233', text: 'код 4829' };
  const answer = (body: unknown, status = 200) =>
    fetchMock.mockResolvedValue({ status, json: async () => body });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterAll(() => vi.unstubAllGlobals());

  it('sends form parameters past the queue, the phone without a plus', async () => {
    answer({ id: 8767, status: 'SENT', cost: { credits: 1, money: 0.2 } });
    await expect(provider.send(message)).resolves.toEqual({
      status: SmsSendStatus.SENT,
      providerId: '8767',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://sms.test/send');
    expect(Object.fromEntries(init.body)).toEqual({
      username: 'login',
      password: 'hash',
      phone: '375291112233',
      text: 'код 4829',
      priority: 'true',
      sender: 'Klendo',
    });
  });

  it.each([
    [{ error: 'NO_MESSAGE' }, 200, SmsSendStatus.REJECTED],
    [{ id: 1, status: 'FAILED' }, 200, SmsSendStatus.REJECTED],
    [{}, 401, SmsSendStatus.REJECTED],
    [{}, 502, SmsSendStatus.UNKNOWN],
  ])('answer %j with HTTP %i is %s', async (body, status, expected) => {
    answer(body, status);
    expect((await provider.send(message)).status).toBe(expected);
  });

  it.each([
    [
      Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }),
      SmsSendStatus.REJECTED,
    ],
    [
      Object.assign(new Error('x'), { name: 'TimeoutError' }),
      SmsSendStatus.UNKNOWN,
    ],
  ])('network failure %s is %s', async (error, expected) => {
    fetchMock.mockRejectedValue(error);
    expect((await provider.send(message)).status).toBe(expected);
  });
});
