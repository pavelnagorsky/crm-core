import { verify } from 'node:crypto';
import { ProviderRequest } from '../../../online/interfaces/provider-request.interface.js';
import { WebhookReading } from '../../../online/interfaces/webhook-reading.type.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { JsonReader } from '../mapping/json-reader.js';
import { jsonReply } from '../mapping/json-reply.js';

const { object, text } = JsonReader;

/** Notifications of bePaid, signed with the key of the shop. */
export class BepaidWebhookReader {
  constructor(private readonly settings: BepaidSettings) {}

  read(request: ProviderRequest): WebhookReading {
    if (!this.signed(request))
      return { genuine: false, reply: jsonReply(401, {}) };
    const body = object(JsonReader.parse(request.body.toString('utf8')));
    const transaction = object(body.transaction);
    return {
      genuine: true,
      operationId:
        text(transaction.tracking_id) ??
        // Of a dispute.
        text(object(transaction.parent_transaction).tracking_id) ??
        // Of a page nobody paid on.
        text(object(body.order).tracking_id),
      transactionUid: text(transaction.uid),
      reply: jsonReply(200, {}),
    };
  }

  private signed({ body, headers }: ProviderRequest): boolean {
    const signature = headers['content-signature'];
    return (
      typeof signature === 'string' &&
      verify(
        'RSA-SHA256',
        body,
        this.settings.publicKey,
        Buffer.from(signature, 'base64'),
      )
    );
  }
}
