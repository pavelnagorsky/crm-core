import { MoneyUtils } from '../../../../../../shared/money/money.utils.js';
import { sameSecret } from '../../../../../../shared/http/same-secret.js';
import { PreAuthorizeCheck } from '../../../online/interfaces/pre-authorize-check.interface.js';
import { PreAuthorizeQuestion } from '../../../online/interfaces/pre-authorize-question.interface.js';
import { PreAuthorizeReading } from '../../../online/interfaces/pre-authorize-reading.type.js';
import { ProviderReply } from '../../../online/interfaces/provider-reply.interface.js';
import { ProviderRequest } from '../../../online/interfaces/provider-request.interface.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { basicAuthorization } from '../mapping/basic-authorization.js';
import { JsonReader } from '../mapping/json-reader.js';
import { jsonReply } from '../mapping/json-reply.js';

const { object, text, integer } = JsonReader;

/** The question before a charge. bePaid does not sign it, it only sends the keys of the shop. */
export class BepaidPreAuthorizeCheck implements PreAuthorizeCheck {
  constructor(private readonly settings: BepaidSettings) {}

  read({ headers, body }: ProviderRequest): PreAuthorizeReading {
    return sameSecret(headers.authorization, basicAuthorization(this.settings))
      ? { genuine: true, question: questionOf(body) }
      : { genuine: false, reply: jsonReply(401, {}) };
  }

  reply(
    question: PreAuthorizeQuestion | null,
    allowed: boolean,
  ): ProviderReply {
    return jsonReply(200, {
      code: allowed ? 0 : 1,
      created_at: new Date().toISOString(),
      ...(question && {
        uid: question.uid,
        amount: MoneyUtils.toMinor(question.amount),
      }),
      ...(!allowed && {
        message: 'The payment is closed',
        // Also for a bill that is paid already: never call to pay again.
        friendly_message:
          'Деньги не списаны. Вернитесь на страницу оплаты: там видно, прошла ли она раньше.',
      }),
    });
  }
}

function questionOf(raw: Buffer): PreAuthorizeQuestion | null {
  const outer = object(JsonReader.parse(raw.toString('utf8')));
  // The documentation shows it flat; a wrapped one, as in notifications, reads the same.
  const body = { ...outer, ...object(outer.transaction) };
  const uid = text(body.uid);
  const minor = integer(body.amount);
  const currency = text(body.currency);
  if (!uid || minor === null || !currency || typeof body.test !== 'boolean')
    return null;
  return {
    operationId: text(body.tracking_id),
    uid,
    amount: MoneyUtils.fromMinor(minor),
    currency: currency.toUpperCase(),
    isTest: body.test,
  };
}
