import { Logger } from '@nestjs/common';
import { SmsErrorCode } from '../enums/sms-error-code.enum.js';
import { SmsGatewaySendStatus } from '../enums/sms-gateway-send-status.enum.js';
import { SmsBalance } from '../interfaces/sms-balance.interface.js';
import { SmsCheckResult } from '../interfaces/sms-check-result.interface.js';
import { SmsCredentials } from '../interfaces/sms-credentials.interface.js';
import { SmsDeliveryStatus } from '../interfaces/sms-delivery-status.interface.js';
import { SmsGatewayMessage } from '../interfaces/sms-gateway-message.interface.js';
import { SmsGatewaySendResult } from '../interfaces/sms-gateway-send-result.interface.js';
import { SmsGateway } from '../interfaces/sms-gateway.interface.js';
import {
  SMS_NOT_CONNECTED,
  SMS_TIMEOUT_MS,
  smsNetworkCode,
} from '../sms-network.js';

export const ROCKET_SMS_API_URL = 'https://api.rocketsms.by/simple';

/** Status requests in flight at once. */
const STATUS_CONCURRENCY = 5;

const DELIVERY: Record<string, SmsDeliveryStatus> = {
  QUEUED: 'SENT',
  SENT: 'SENT',
  DELIVERED: 'DELIVERED',
  FAILED: 'NOT_DELIVERED',
};

interface Answer {
  httpStatus: number;
  body: unknown;
}

/**
 * RocketSMS JSON API 1.5.0 for a location's own account: form parameters signed with the login (УНП)
 * and the md5 of the password. The docs list no error codes, so they are matched by words.
 */
export class RocketSmsGateway implements SmsGateway {
  private readonly logger = new Logger(RocketSmsGateway.name);
  private readonly auth: Record<string, string>;

  constructor(
    { login, secret }: SmsCredentials,
    private readonly apiUrl = ROCKET_SMS_API_URL,
  ) {
    this.auth = { username: login, password: secret };
  }

  async check(): Promise<SmsCheckResult> {
    try {
      // The login is checked by balance: it answers `error` when it fails.
      const balance = await this.get('balance');
      const refused = this.refusal(balance);
      if (refused) return { ok: false, error: refused };
      const senders = await this.get('senders');
      if (!Array.isArray(senders.body))
        return {
          ok: false,
          error: this.refusal(senders) ?? SmsErrorCode.UNAVAILABLE,
        };
      return {
        ok: true,
        senders: senders.body
          .map((item) => item as { sender?: unknown; verified?: unknown })
          .filter((item) => typeof item.sender === 'string')
          .map((item) => ({
            name: item.sender as string,
            ready: item.verified === true,
          })),
      };
    } catch (error: unknown) {
      this.logger.warn(`check failed: ${smsNetworkCode(error)}`);
      return { ok: false, error: SmsErrorCode.UNAVAILABLE };
    }
  }

  async send({
    phone,
    text,
    sender,
  }: SmsGatewayMessage): Promise<SmsGatewaySendResult> {
    const body = new URLSearchParams({
      ...this.auth,
      phone: phone.replace(/^\+/, ''),
      text,
      sender,
    });
    let answer: Answer;
    try {
      const response = await fetch(`${this.apiUrl}/send`, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
      });
      answer = { httpStatus: response.status, body: await this.json(response) };
    } catch (error: unknown) {
      const code = smsNetworkCode(error);
      return SMS_NOT_CONNECTED.has(code)
        ? this.result(
            SmsGatewaySendStatus.RETRY,
            SmsErrorCode.UNAVAILABLE,
            code,
          )
        : this.result(SmsGatewaySendStatus.UNKNOWN, null, code);
    }
    return this.sendResult(answer);
  }

  async statuses(ids: string[]): Promise<Map<string, SmsDeliveryStatus>> {
    const found = new Map<string, SmsDeliveryStatus>();
    for (let i = 0; i < ids.length; i += STATUS_CONCURRENCY) {
      await Promise.all(
        ids.slice(i, i + STATUS_CONCURRENCY).map(async (id) => {
          const status = await this.status(id);
          if (status) found.set(id, status);
        }),
      );
    }
    return found;
  }

  async balance(): Promise<SmsBalance | null> {
    try {
      const { body } = await this.get('balance');
      const { credits, balance } = (body ?? {}) as {
        credits?: unknown;
        balance?: unknown;
      };
      if (typeof credits !== 'number' && typeof balance !== 'number')
        return null;
      const money = typeof balance === 'number' ? balance.toFixed(2) : null;
      return {
        sms: typeof credits === 'number' ? credits : null,
        money,
        credits:
          money ?? (typeof credits === 'number' ? String(credits) : null),
      };
    } catch (error: unknown) {
      this.logger.warn(`balance unknown: ${smsNetworkCode(error)}`);
      return null;
    }
  }

  private async status(id: string): Promise<SmsDeliveryStatus | null> {
    try {
      const { body } = await this.get('status', { id });
      const { status } = (body ?? {}) as { status?: unknown };
      return typeof status === 'string' ? (DELIVERY[status] ?? null) : null;
    } catch (error: unknown) {
      this.logger.warn(`status unknown: ${smsNetworkCode(error)}`);
      return null;
    }
  }

  private sendResult({ httpStatus, body }: Answer): SmsGatewaySendResult {
    const { id, status, error } = (body ?? {}) as {
      id?: unknown;
      status?: unknown;
      error?: unknown;
    };
    if (error !== undefined && error !== null)
      return this.result(
        SmsGatewaySendStatus.REJECTED,
        this.errorCode(error, httpStatus),
        this.detail(error),
      );
    if (status === 'FAILED')
      return this.result(
        SmsGatewaySendStatus.REJECTED,
        SmsErrorCode.OTHER,
        'FAILED',
      );
    if (typeof id === 'number' || typeof id === 'string')
      return {
        status: SmsGatewaySendStatus.SENT,
        providerMessageId: String(id).slice(0, 64),
        error: null,
        detail: null,
      };
    if (httpStatus >= 400 && httpStatus < 500)
      return this.result(
        SmsGatewaySendStatus.REJECTED,
        this.errorCode(null, httpStatus),
        `HTTP ${httpStatus}`,
      );
    return this.result(
      SmsGatewaySendStatus.UNKNOWN,
      null,
      `HTTP ${httpStatus}`,
    );
  }

  /** Null when the answer is not an error. */
  private refusal({ httpStatus, body }: Answer): SmsErrorCode | null {
    const { error } = (body ?? {}) as { error?: unknown };
    if (error !== undefined && error !== null)
      return this.errorCode(error, httpStatus);
    if (httpStatus === 401 || httpStatus === 403)
      return SmsErrorCode.AUTH_FAILED;
    if (httpStatus >= 500 || body === null) return SmsErrorCode.UNAVAILABLE;
    return null;
  }

  private errorCode(error: unknown, httpStatus: number): SmsErrorCode {
    if (httpStatus === 401 || httpStatus === 403)
      return SmsErrorCode.AUTH_FAILED;
    const text = this.detail(error).toUpperCase();
    if (/AUTH|LOGIN|PASSWORD|USER|CREDENTIAL/.test(text))
      return SmsErrorCode.AUTH_FAILED;
    if (/BALANCE|MONEY|CREDIT|FUNDS/.test(text)) return SmsErrorCode.NO_MONEY;
    if (/SENDER/.test(text)) return SmsErrorCode.BAD_SENDER;
    if (/PHONE|NUMBER|RECIPIENT/.test(text)) return SmsErrorCode.BAD_PHONE;
    if (/BLOCK|BAN/.test(text)) return SmsErrorCode.BLOCKED;
    return SmsErrorCode.OTHER;
  }

  private detail(error: unknown): string {
    return (
      typeof error === 'string' ? error : JSON.stringify(error ?? '')
    ).slice(0, 50);
  }

  private result(
    status: SmsGatewaySendStatus,
    error: SmsErrorCode | null,
    detail: string,
  ): SmsGatewaySendResult {
    return { status, providerMessageId: null, error, detail };
  }

  /** Throws on network errors; a body that is not JSON is null. */
  private async get(
    path: string,
    params: Record<string, string> = {},
  ): Promise<Answer> {
    const query = new URLSearchParams({ ...this.auth, ...params });
    const response = await fetch(`${this.apiUrl}/${path}?${query}`, {
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
    });
    return { httpStatus: response.status, body: await this.json(response) };
  }

  private async json(response: Response): Promise<unknown> {
    try {
      return (await response.json()) as unknown;
    } catch {
      return null;
    }
  }
}
