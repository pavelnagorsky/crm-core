import { timingSafeEqual, verify } from 'node:crypto';
import { MoneyUtils } from '../../../../../../shared/money/money.utils.js';
import { PreAuthorizeCheck } from '../../../online/interfaces/pre-authorize-check.interface.js';
import { PreAuthorizeQuestion } from '../../../online/interfaces/pre-authorize-question.interface.js';
import { ProviderReply } from '../../../online/interfaces/provider-reply.interface.js';
import { ProviderRequest } from '../../../online/interfaces/provider-request.interface.js';
import { WebhookReading } from '../../../online/interfaces/webhook-reading.type.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { JsonReader } from '../mapping/json-reader.js';

const { object, text, integer } = JsonReader;

/** Requests of bePaid to us: notifications and the question before a charge. */
export class BepaidRequestsReader implements PreAuthorizeCheck {
  readonly refusal = json(401, {});

  constructor(private readonly settings: BepaidSettings) {}

  webhook(request: ProviderRequest): WebhookReading {
    if (!this.signed(request)) return { genuine: false, reply: this.refusal };
    const body = JsonReader.parse(request.body.toString('utf8'));
    // A page nobody paid on comes without a transaction.
    const transaction = object(body.transaction);
    return {
      genuine: true,
      operationId:
        text(transaction.tracking_id) ?? text(object(body.order).tracking_id),
      reply: json(200, {}),
    };
  }

  /** bePaid does not sign this question, it only sends the keys of the shop. */
  read(request: ProviderRequest): PreAuthorizeQuestion | null {
    if (!this.authorized(request)) return null;
    const raw = JsonReader.parse(request.body.toString('utf8'));
    // The documentation shows it flat; a wrapped one, as in notifications, reads the same.
    const body = { ...raw, ...object(raw.transaction) };
    const uid = text(body.uid);
    const minor = integer(body.amount);
    const currency = text(body.currency);
    if (!uid || minor === null || !currency) return null;
    return {
      operationId: text(body.tracking_id),
      uid,
      amount: MoneyUtils.fromMinor(minor),
      currency: currency.toUpperCase(),
      isTest: body.test === true,
    };
  }

  reply(
    { uid, amount }: PreAuthorizeQuestion,
    allowed: boolean,
  ): ProviderReply {
    return json(200, {
      code: allowed ? 0 : 1,
      uid,
      amount: MoneyUtils.toMinor(amount),
      created_at: new Date().toISOString(),
      ...(!allowed && {
        message: 'The payment is closed',
        friendly_message:
          'Эта оплата уже закрыта. Вернитесь в Klendo и откройте оплату ещё раз.',
      }),
    });
  }

  private signed({ body, headers }: ProviderRequest): boolean {
    const signature = headers['content-signature'];
    if (typeof signature !== 'string') return false;
    return verify(
      'RSA-SHA256',
      body,
      this.settings.publicKey,
      Buffer.from(signature, 'base64'),
    );
  }

  private authorized({ headers }: ProviderRequest): boolean {
    const { shopId, secretKey } = this.settings;
    const expected = Buffer.from(
      `Basic ${Buffer.from(`${shopId}:${secretKey}`).toString('base64')}`,
    );
    const given = Buffer.from(headers.authorization ?? '');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

function json(status: number, body: object): ProviderReply {
  return {
    status,
    body: JSON.stringify(body),
    contentType: 'application/json',
  };
}
