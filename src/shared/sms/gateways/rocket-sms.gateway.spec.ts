import { SmsErrorCode } from '../enums/sms-error-code.enum.js';
import { SmsGatewaySendStatus } from '../enums/sms-gateway-send-status.enum.js';
import { RocketSmsGateway } from './rocket-sms.gateway.js';

describe('RocketSmsGateway', () => {
  const fetchMock = vi.fn();
  const gateway = new RocketSmsGateway(
    { login: '190000000', secret: 'hash' },
    'https://sms.test',
  );
  const message = {
    phone: '+375291112233',
    text: 'Салон: ждём вас',
    sender: 'SALON',
  };
  const reply = (body: unknown, status = 200) => ({
    status,
    json: async () => body,
  });
  const answer = (body: unknown, status = 200) =>
    fetchMock.mockResolvedValueOnce(reply(body, status));

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterAll(() => vi.unstubAllGlobals());

  describe('check', () => {
    it('checks the login by balance and returns senders, verified ones ready', async () => {
      answer({ credits: 10, balance: 2 });
      answer([
        { sender: 'SALON', verified: true, checked: true, registered: true },
        { sender: 'NEW', verified: false, checked: true, registered: false },
      ]);
      await expect(gateway.check()).resolves.toEqual({
        ok: true,
        senders: [
          { name: 'SALON', ready: true },
          { name: 'NEW', ready: false },
        ],
      });
      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://sms.test/balance?username=190000000&password=hash',
      );
      expect(fetchMock.mock.calls[1][0]).toBe(
        'https://sms.test/senders?username=190000000&password=hash',
      );
    });

    it.each([
      [{ error: 'WRONG_LOGIN_OR_PASSWORD' }, 200, SmsErrorCode.AUTH_FAILED],
      [{}, 401, SmsErrorCode.AUTH_FAILED],
      [{}, 503, SmsErrorCode.UNAVAILABLE],
      [null, 200, SmsErrorCode.UNAVAILABLE],
    ])('balance %j with HTTP %i fails with %s', async (body, status, error) => {
      answer(body, status);
      await expect(gateway.check()).resolves.toEqual({ ok: false, error });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('a network failure is unavailable', async () => {
      fetchMock.mockRejectedValue(
        Object.assign(new Error('x'), { name: 'TimeoutError' }),
      );
      await expect(gateway.check()).resolves.toEqual({
        ok: false,
        error: SmsErrorCode.UNAVAILABLE,
      });
    });
  });

  describe('send', () => {
    it('sends form parameters with the sender, the phone without a plus, not past the queue', async () => {
      answer({ id: 8767, status: 'SENT', cost: { credits: 1, money: 0.2 } });
      await expect(gateway.send(message)).resolves.toEqual({
        status: SmsGatewaySendStatus.SENT,
        providerMessageId: '8767',
        error: null,
        detail: null,
      });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://sms.test/send');
      expect(init.method).toBe('POST');
      expect(Object.fromEntries(init.body)).toEqual({
        username: '190000000',
        password: 'hash',
        phone: '375291112233',
        text: 'Салон: ждём вас',
        sender: 'SALON',
      });
    });

    it.each([
      [
        { error: 'NO_MONEY' },
        200,
        SmsGatewaySendStatus.REJECTED,
        SmsErrorCode.NO_MONEY,
      ],
      [
        { error: 'BAD_PHONE' },
        200,
        SmsGatewaySendStatus.REJECTED,
        SmsErrorCode.BAD_PHONE,
      ],
      [
        { error: 'WRONG_SENDER' },
        200,
        SmsGatewaySendStatus.REJECTED,
        SmsErrorCode.BAD_SENDER,
      ],
      [
        { error: 'NO_MESSAGE' },
        200,
        SmsGatewaySendStatus.REJECTED,
        SmsErrorCode.OTHER,
      ],
      [
        { id: 1, status: 'FAILED' },
        200,
        SmsGatewaySendStatus.REJECTED,
        SmsErrorCode.OTHER,
      ],
      [{}, 401, SmsGatewaySendStatus.REJECTED, SmsErrorCode.AUTH_FAILED],
      [{}, 502, SmsGatewaySendStatus.UNKNOWN, null],
    ])(
      'answer %j with HTTP %i is %s %s',
      async (body, status, expected, error) => {
        answer(body, status);
        const result = await gateway.send(message);
        expect(result.status).toBe(expected);
        expect(result.error).toBe(error);
        expect(result.providerMessageId).toBeNull();
      },
    );

    it.each([
      ['ENOTFOUND', SmsGatewaySendStatus.RETRY, SmsErrorCode.UNAVAILABLE],
      ['ECONNRESET', SmsGatewaySendStatus.UNKNOWN, null],
    ])('network failure %s is %s', async (code, expected, error) => {
      fetchMock.mockRejectedValue(
        Object.assign(new Error('x'), { cause: { code } }),
      );
      await expect(gateway.send(message)).resolves.toEqual({
        status: expected,
        providerMessageId: null,
        error,
        detail: code,
      });
    });

    it('a timeout is unknown: the message may have gone out', async () => {
      fetchMock.mockRejectedValue(
        Object.assign(new Error('x'), { name: 'TimeoutError' }),
      );
      expect((await gateway.send(message)).status).toBe(
        SmsGatewaySendStatus.UNKNOWN,
      );
    });
  });

  it('statuses map the service statuses and leave out ids without an answer', async () => {
    const statuses: Record<string, string> = {
      '1': 'QUEUED',
      '2': 'DELIVERED',
      '3': 'FAILED',
      '5': 'SENT',
    };
    fetchMock.mockImplementation(async (url: string) => {
      const id = new URL(url).searchParams.get('id') ?? '';
      if (id === '4') throw new Error('down');
      return reply({ id: Number(id), status: statuses[id] });
    });
    const found = await gateway.statuses(['1', '2', '3', '4', '5', '6']);
    expect(Object.fromEntries(found)).toEqual({
      '1': 'SENT',
      '2': 'DELIVERED',
      '3': 'NOT_DELIVERED',
      '5': 'SENT',
    });
  });

  describe('balance', () => {
    it('credits are messages, balance is money', async () => {
      answer({ credits: 4400, balance: 22 });
      await expect(gateway.balance()).resolves.toEqual({
        sms: 4400,
        money: '22.00',
        credits: '22.00',
      });
    });

    it.each([[{ error: 'WRONG_LOGIN' }], [null]])(
      '%j is unknown',
      async (body) => {
        answer(body);
        await expect(gateway.balance()).resolves.toBeNull();
      },
    );

    it('a network failure is unknown', async () => {
      fetchMock.mockRejectedValue(new Error('down'));
      await expect(gateway.balance()).resolves.toBeNull();
    });
  });
});
