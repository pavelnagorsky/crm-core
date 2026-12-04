import { SmsErrorCode } from '../enums/sms-error-code.enum.js';
import { SmsGatewaySendStatus } from '../enums/sms-gateway-send-status.enum.js';
import { SmsAssistentGateway } from './sms-assistent.gateway.js';

describe('SmsAssistentGateway', () => {
  const fetchMock = vi.fn();
  const gateway = new SmsAssistentGateway(
    { login: 'salon', secret: 'api-pass' },
    'https://sms.test/api/v1',
  );
  const message = {
    phone: '+375291112233',
    text: 'Салон: ждём вас',
    sender: 'SALON',
  };
  const reply = (body: string, status = 200) => ({
    status,
    text: async () => body,
    json: async () => JSON.parse(body) as unknown,
  });
  const answer = (body: string, status = 200) =>
    fetchMock.mockResolvedValueOnce(reply(body, status));

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterAll(() => vi.unstubAllGlobals());

  describe('check', () => {
    it('asks the JSON API for sender names, all of them ready', async () => {
      answer('{"senders":["SALON","Promo"]}');
      await expect(gateway.check()).resolves.toEqual({
        ok: true,
        senders: [
          { name: 'SALON', ready: true },
          { name: 'Promo', ready: true },
        ],
      });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://sms.test/api/v1/json');
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body as string)).toEqual({
        login: 'salon',
        password: 'api-pass',
        command: 'get_senders',
      });
    });

    it('no sender names yet is still a valid login', async () => {
      answer('{"error":-17}');
      await expect(gateway.check()).resolves.toEqual({ ok: true, senders: [] });
    });

    it.each([
      ['{"error":-2}', 200, SmsErrorCode.AUTH_FAILED],
      ['{"error":-10}', 200, SmsErrorCode.AUTH_FAILED],
      ['{"error":-27}', 200, SmsErrorCode.BLOCKED],
      ['{"error":-13}', 200, SmsErrorCode.UNAVAILABLE],
      ['{"error":-12}', 200, SmsErrorCode.OTHER],
      ['oops', 200, SmsErrorCode.UNAVAILABLE],
      ['{}', 502, SmsErrorCode.UNAVAILABLE],
    ])('%s with HTTP %i fails with %s', async (body, status, error) => {
      answer(body, status);
      await expect(gateway.check()).resolves.toEqual({ ok: false, error });
    });

    it('a network failure is unavailable', async () => {
      fetchMock.mockRejectedValue(
        Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }),
      );
      await expect(gateway.check()).resolves.toEqual({
        ok: false,
        error: SmsErrorCode.UNAVAILABLE,
      });
    });
  });

  describe('send', () => {
    it('sends by API PLAIN, the recipient without a plus; a positive answer is the message id', async () => {
      answer('5512345');
      await expect(gateway.send(message)).resolves.toEqual({
        status: SmsGatewaySendStatus.SENT,
        providerMessageId: '5512345',
        error: null,
        detail: null,
      });
      const url = new URL(fetchMock.mock.calls[0][0] as string);
      expect(url.origin + url.pathname).toBe(
        'https://sms.test/api/v1/send_sms/plain',
      );
      expect(Object.fromEntries(url.searchParams)).toEqual({
        user: 'salon',
        password: 'api-pass',
        recipient: '375291112233',
        message: 'Салон: ждём вас',
        sender: 'SALON',
      });
    });

    it.each([
      ['-1', SmsGatewaySendStatus.REJECTED, SmsErrorCode.NO_MONEY],
      ['-2', SmsGatewaySendStatus.REJECTED, SmsErrorCode.AUTH_FAILED],
      ['-4', SmsGatewaySendStatus.REJECTED, SmsErrorCode.BAD_PHONE],
      ['-5', SmsGatewaySendStatus.REJECTED, SmsErrorCode.BAD_SENDER],
      ['-17', SmsGatewaySendStatus.REJECTED, SmsErrorCode.BAD_SENDER],
      ['-27', SmsGatewaySendStatus.REJECTED, SmsErrorCode.BLOCKED],
      ['-12', SmsGatewaySendStatus.REJECTED, SmsErrorCode.OTHER],
      ['-13', SmsGatewaySendStatus.RETRY, SmsErrorCode.UNAVAILABLE],
      ['-10', SmsGatewaySendStatus.RETRY, SmsErrorCode.UNAVAILABLE],
    ])('answer %s is %s %s with the code kept', async (body, status, error) => {
      answer(body);
      await expect(gateway.send(message)).resolves.toEqual({
        status,
        providerMessageId: null,
        error,
        detail: body,
      });
    });

    it('an answer that is not a number is unknown', async () => {
      answer('<html>Bad gateway</html>', 502);
      expect((await gateway.send(message)).status).toBe(
        SmsGatewaySendStatus.UNKNOWN,
      );
    });

    it.each([
      [
        Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } }),
        SmsGatewaySendStatus.RETRY,
      ],
      [
        Object.assign(new Error('x'), { name: 'TimeoutError' }),
        SmsGatewaySendStatus.UNKNOWN,
      ],
    ])('network failure %s is %s', async (error, expected) => {
      fetchMock.mockRejectedValue(error);
      expect((await gateway.send(message)).status).toBe(expected);
    });
  });

  it('statuses map the service statuses and leave out ids without an answer', async () => {
    const statuses: Record<string, string> = {
      '1': 'Queued',
      '2': 'Sent',
      '3': 'Delivered',
      '4': 'Expired',
      '5': 'Rejected',
      '6': 'Unknown',
      '7': 'Failed',
      '8': '-11',
    };
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(url);
      expect(parsed.pathname).toBe('/api/v1/statuses/plain');
      const id = parsed.searchParams.get('id') ?? '';
      if (id === '9') throw new Error('down');
      return reply(`${statuses[id]}\n`);
    });
    const found = await gateway.statuses([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);
    expect(Object.fromEntries(found)).toEqual({
      '1': 'SENT',
      '2': 'SENT',
      '3': 'DELIVERED',
      '4': 'NOT_DELIVERED',
      '5': 'NOT_DELIVERED',
      '6': 'NOT_DELIVERED',
      '7': 'NOT_DELIVERED',
    });
  });

  describe('balance', () => {
    it('keeps the raw amount of credits, no messages or money', async () => {
      answer('152.5');
      await expect(gateway.balance()).resolves.toEqual({
        sms: null,
        money: null,
        credits: '152.5',
      });
      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://sms.test/api/v1/credits/plain?user=salon&password=api-pass',
      );
    });

    it('takes the amount with spaces and a whole number', async () => {
      answer(' 99 ');
      await expect(gateway.balance()).resolves.toMatchObject({ credits: '99' });
    });

    it.each(['-2', '', 'error'])('answer "%s" is unknown', async (body) => {
      answer(body);
      await expect(gateway.balance()).resolves.toBeNull();
    });
  });
});
