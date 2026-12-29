import {
  BEPAID_CHECKOUT_URL,
  BEPAID_CHECKOUT_VERSION,
  BEPAID_GATEWAY_URL,
  BEPAID_GATEWAY_VERSION,
  BEPAID_MOVE_TIMEOUT_MS,
  BEPAID_READ_TIMEOUT_MS,
} from '../constants/bepaid.constants.js';
import { BepaidAnswer } from '../interfaces/bepaid-answer.interface.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { basicAuthorization } from '../mapping/basic-authorization.js';
import { JsonObject, JsonReader } from '../mapping/json-reader.js';

/** HTTP of bePaid. Throws when there was no answer; what an answer means is decided by BepaidPaymentProvider. */
export class BepaidClient {
  constructor(private readonly settings: BepaidSettings) {}

  createPage(checkout: JsonObject): Promise<BepaidAnswer> {
    return this.ask('POST', `${BEPAID_CHECKOUT_URL}/ctp/api/checkouts`, {
      version: BEPAID_CHECKOUT_VERSION,
      body: { checkout },
    });
  }

  page(token: string): Promise<BepaidAnswer> {
    return this.ask(
      'GET',
      `${BEPAID_CHECKOUT_URL}/ctp/api/checkouts/${segment(token)}`,
      { version: BEPAID_CHECKOUT_VERSION },
    );
  }

  transaction(uid: string): Promise<BepaidAnswer> {
    return this.ask(
      'GET',
      `${BEPAID_GATEWAY_URL}/transactions/${segment(uid)}`,
      { version: BEPAID_GATEWAY_VERSION },
    );
  }

  transactionsOf(operationId: string): Promise<BepaidAnswer> {
    return this.ask(
      'GET',
      `${BEPAID_GATEWAY_URL}/v2/transactions/tracking_id/${segment(operationId)}`,
      { version: BEPAID_GATEWAY_VERSION },
    );
  }

  /** bePaid answers a repeat with the same id as the first time, for 24 hours. */
  move(
    kind: 'payments' | 'refunds',
    operationId: string,
    request: JsonObject,
  ): Promise<BepaidAnswer> {
    return this.ask('POST', `${BEPAID_GATEWAY_URL}/transactions/${kind}`, {
      version: BEPAID_GATEWAY_VERSION,
      requestId: operationId,
      body: { request },
    });
  }

  private async ask(
    method: 'GET' | 'POST',
    url: string,
    options: { version: string; requestId?: string; body?: JsonObject },
  ): Promise<BepaidAnswer> {
    const response = await fetch(url, {
      method,
      // The keys never follow a redirect.
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-API-Version': options.version,
        Authorization: basicAuthorization(this.settings),
        ...(options.requestId && { RequestID: options.requestId }),
      },
      ...(options.body && { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(
        method === 'GET' ? BEPAID_READ_TIMEOUT_MS : BEPAID_MOVE_TIMEOUT_MS,
      ),
    });
    return {
      status: response.status,
      body: JsonReader.parse(await response.text()),
    };
  }
}

/** `..` survives the encoding and would lead to another address. */
function segment(id: string): string {
  if (!id || id.startsWith('.')) throw new Error('bePaid has no such id');
  return encodeURIComponent(id);
}
