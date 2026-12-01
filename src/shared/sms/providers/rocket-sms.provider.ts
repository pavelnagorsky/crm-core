import { Logger } from '@nestjs/common';
import { SmsSendStatus } from '../enums/sms-send-status.enum.js';
import { SmsMessage } from '../interfaces/sms-message.interface.js';
import { SmsProvider } from '../interfaces/sms-provider.interface.js';
import { SmsSendResult } from '../interfaces/sms-send-result.interface.js';

const TIMEOUT_MS = 8_000;
/** The request never reached the provider, so nothing was sent. */
const NOT_CONNECTED = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** RocketSMS JSON API 1.5.0: form parameters signed with the login and the md5 of the password. */
export class RocketSmsProvider implements SmsProvider {
  private readonly logger = new Logger(RocketSmsProvider.name);
  private readonly auth: Record<string, string>;

  constructor(
    private readonly apiUrl: string,
    username: string,
    passwordMd5: string,
    private readonly sender: string | undefined,
  ) {
    this.auth = { username, password: passwordMd5 };
  }

  async send({ phone, text }: SmsMessage): Promise<SmsSendResult> {
    const body = new URLSearchParams({
      ...this.auth,
      phone: phone.slice(1),
      text,
      // Past the queue: meant for codes only.
      priority: 'true',
    });
    if (this.sender) body.set('sender', this.sender);
    try {
      const response = await fetch(`${this.apiUrl}/send`, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const answer: unknown = await response.json();
      return this.result(answer, response.status);
    } catch (error: unknown) {
      const code = this.networkCode(error);
      return {
        status: NOT_CONNECTED.has(code)
          ? SmsSendStatus.REJECTED
          : SmsSendStatus.UNKNOWN,
        providerId: null,
        error: code,
      };
    }
  }

  async credits(): Promise<number | null> {
    try {
      const query = new URLSearchParams(this.auth);
      const response = await fetch(`${this.apiUrl}/balance?${query}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const { credits } = (await response.json()) as { credits?: unknown };
      return typeof credits === 'number' ? credits : null;
    } catch (error: unknown) {
      this.logger.warn(`balance unknown: ${this.networkCode(error)}`);
      return null;
    }
  }

  private result(answer: unknown, httpStatus: number): SmsSendResult {
    const { id, status, error } = (answer ?? {}) as {
      id?: unknown;
      status?: unknown;
      error?: unknown;
    };
    const failure = error ?? (status === 'FAILED' ? status : null);
    if (failure !== null)
      return {
        status: SmsSendStatus.REJECTED,
        providerId: null,
        error:
          typeof failure === 'string'
            ? failure.slice(0, 100)
            : JSON.stringify(failure).slice(0, 100),
      };
    if (typeof id === 'number' || typeof id === 'string')
      return {
        status: SmsSendStatus.SENT,
        providerId: String(id).slice(0, 64),
      };
    return {
      status:
        httpStatus >= 400 && httpStatus < 500
          ? SmsSendStatus.REJECTED
          : SmsSendStatus.UNKNOWN,
      providerId: null,
      error: `HTTP ${httpStatus}`,
    };
  }

  private networkCode(error: unknown): string {
    const { name, cause } = error as {
      name?: string;
      cause?: { code?: string };
    };
    return cause?.code ?? name ?? 'unknown';
  }
}
