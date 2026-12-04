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

export const SMS_ASSISTENT_API_URL = 'https://userarea.sms-assistent.by/api/v1';

/** Status requests in flight at once. */
const STATUS_CONCURRENCY = 5;

/** Error codes of dev.sms-assistent.by/kodi-oshibok. */
const ERRORS: Record<number, SmsErrorCode> = {
  [-1]: SmsErrorCode.NO_MONEY,
  [-2]: SmsErrorCode.AUTH_FAILED,
  [-4]: SmsErrorCode.BAD_PHONE,
  [-5]: SmsErrorCode.BAD_SENDER,
  [-17]: SmsErrorCode.BAD_SENDER,
  [-27]: SmsErrorCode.BLOCKED,
};
/** -10: unavailable, mostly API not enabled; -13: too many requests a minute. Nothing was sent. */
const COME_BACK_LATER = new Set([-10, -13]);
/** -17 on get_senders: the account has no sender names yet, still a valid login. */
const NO_SENDERS = -17;
/** -10 on login: the API is not enabled in the cabinet, the hint of the form explains it. */
const API_DISABLED = -10;

const DELIVERY: Record<string, SmsDeliveryStatus> = {
  Queued: 'SENT',
  Sent: 'SENT',
  Delivered: 'DELIVERED',
  Expired: 'NOT_DELIVERED',
  Rejected: 'NOT_DELIVERED',
  Unknown: 'NOT_DELIVERED',
  Failed: 'NOT_DELIVERED',
};

/**
 * SMS-Assistent: API PLAIN (send, statuses, credits) and JSON API (sender names). The password is a separate
 * API password from the cabinet. Every name get_senders returns can be used.
 */
export class SmsAssistentGateway implements SmsGateway {
  private readonly logger = new Logger(SmsAssistentGateway.name);

  constructor(
    private readonly credentials: SmsCredentials,
    private readonly apiUrl = SMS_ASSISTENT_API_URL,
  ) {}

  async check(): Promise<SmsCheckResult> {
    try {
      // JSON API endpoint from dev.sms-assistent.by/j_son-api-osnovnye-pravila: POST, UTF-8 JSON.
      const response = await fetch(`${this.apiUrl}/json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          login: this.credentials.login,
          password: this.credentials.secret,
          command: 'get_senders',
        }),
        signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
      });
      if (response.status >= 500)
        return { ok: false, error: SmsErrorCode.UNAVAILABLE };
      const body = (await this.json(response)) as {
        senders?: unknown;
        error?: unknown;
      } | null;
      if (Array.isArray(body?.senders))
        return {
          ok: true,
          senders: body.senders
            .filter((name): name is string => typeof name === 'string')
            .map((name) => ({ name, ready: true })),
        };
      const code = Number(body?.error);
      if (code === NO_SENDERS) return { ok: true, senders: [] };
      if (code === API_DISABLED)
        return { ok: false, error: SmsErrorCode.AUTH_FAILED };
      if (COME_BACK_LATER.has(code))
        return { ok: false, error: SmsErrorCode.UNAVAILABLE };
      if (Number.isInteger(code) && code < 0)
        return { ok: false, error: ERRORS[code] ?? SmsErrorCode.OTHER };
      return { ok: false, error: SmsErrorCode.UNAVAILABLE };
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
    let answer: { httpStatus: number; text: string };
    try {
      answer = await this.plain('send_sms', {
        recipient: phone.replace(/^\+/, ''),
        message: text,
        sender,
      });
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
    const value = this.integer(answer.text);
    if (value !== null && value > 0)
      return {
        status: SmsGatewaySendStatus.SENT,
        providerMessageId: String(value),
        error: null,
        detail: null,
      };
    if (value !== null && COME_BACK_LATER.has(value))
      return this.result(
        SmsGatewaySendStatus.RETRY,
        SmsErrorCode.UNAVAILABLE,
        String(value),
      );
    if (value !== null && value < 0)
      return this.result(
        SmsGatewaySendStatus.REJECTED,
        ERRORS[value] ?? SmsErrorCode.OTHER,
        String(value),
      );
    return this.result(
      SmsGatewaySendStatus.UNKNOWN,
      null,
      `HTTP ${answer.httpStatus}`,
    );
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

  /**
   * What a credit is worth is not documented, so only the raw amount is kept: the use per day is
   * read from how it falls.
   */
  async balance(): Promise<SmsBalance | null> {
    try {
      const { text } = await this.plain('credits', {});
      const value = Number(text.trim());
      if (text.trim() === '' || !Number.isFinite(value) || value < 0)
        return null;
      return { sms: null, money: null, credits: String(value) };
    } catch (error: unknown) {
      this.logger.warn(`balance unknown: ${smsNetworkCode(error)}`);
      return null;
    }
  }

  private async status(id: string): Promise<SmsDeliveryStatus | null> {
    try {
      const { text } = await this.plain('statuses', { id });
      return DELIVERY[text.trim()] ?? null;
    } catch (error: unknown) {
      this.logger.warn(`status unknown: ${smsNetworkCode(error)}`);
      return null;
    }
  }

  private result(
    status: SmsGatewaySendStatus,
    error: SmsErrorCode | null,
    detail: string,
  ): SmsGatewaySendResult {
    return { status, providerMessageId: null, error, detail };
  }

  private integer(text: string): number | null {
    const value = Number(text.trim());
    return text.trim() !== '' && Number.isInteger(value) ? value : null;
  }

  /** GET as in the docs. Throws on network errors. */
  private async plain(
    command: string,
    params: Record<string, string>,
  ): Promise<{ httpStatus: number; text: string }> {
    const query = new URLSearchParams({
      user: this.credentials.login,
      password: this.credentials.secret,
      ...params,
    });
    const response = await fetch(`${this.apiUrl}/${command}/plain?${query}`, {
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
    });
    return { httpStatus: response.status, text: await response.text() };
  }

  private async json(response: Response): Promise<unknown> {
    try {
      return (await response.json()) as unknown;
    } catch {
      return null;
    }
  }
}
