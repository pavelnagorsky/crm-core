import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { OnlineSale } from '../../../online/interfaces/online-sale.interface.js';
import { OpenedPage } from '../../../online/interfaces/opened-page.interface.js';
import { ProviderRequest } from '../../../online/interfaces/provider-request.interface.js';
import { ProviderStand } from '../../../online/testing/provider-stand.interface.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { JsonObject, JsonReader } from '../mapping/json-reader.js';
import { BepaidPaymentProvider } from '../services/bepaid-payment.provider.js';

const { object, text } = JsonReader;
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});

export const BEPAID_TEST_SETTINGS: BepaidSettings = {
  shopId: '1000',
  secretKey: 'test-secret',
  publicKey,
  isTest: true,
  sells: true,
};

interface StandPage {
  checkout: JsonObject;
  uid: string | null;
  expired: boolean;
}

/** bePaid in memory behind `fetch`: shapes of the answers are from docs.bepaid.by, read 2026-12-29. */
export class BepaidStand implements ProviderStand {
  readonly provider = new BepaidPaymentProvider(BEPAID_TEST_SETTINGS);
  readonly sale: OnlineSale = { countryCode: 'BY', currency: 'BYN' };
  readonly requests: { url: string; headers: Headers; body: JsonObject }[] = [];

  private readonly pages = new Map<string, StandPage>();
  private readonly rows = new Map<string, JsonObject>();
  private silent = false;
  private losesNext = false;

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const body = object(JsonReader.parse(String(init?.body ?? '')));
    this.requests.push({ url: url.href, headers, body });
    if (this.silent) throw new TypeError('fetch failed');
    const answer = this.route(init?.method ?? 'GET', url, headers, body);
    if (this.losesNext) {
      this.losesNext = false;
      throw new DOMException('timeout', 'TimeoutError');
    }
    return Response.json(answer.body, { status: answer.status });
  };

  pay({ ref }: OpenedPage, card: 'good' | 'empty'): void {
    const page = this.pages.get(ref)!;
    const order = object(page.checkout.order);
    const saves = Boolean(object(order.additional_data).contract);
    const row = this.transaction('payment', order, card === 'good');
    row.credit_card = {
      ...object(row.credit_card),
      token: saves && card === 'good' ? randomUUID() : null,
    };
    page.uid = row.uid as string;
  }

  expire({ ref }: OpenedPage): void {
    this.pages.get(ref)!.expired = true;
  }

  goSilent(): void {
    this.silent = true;
  }

  loseNextAnswer(): void {
    this.losesNext = true;
  }

  settle(): void {
    for (const row of this.rows.values())
      if (row.status === 'incomplete') row.status = 'successful';
  }

  moved(kind: 'payment' | 'refund'): number {
    return [...this.rows.values()].filter(
      ({ type, status }) => type === kind && status !== 'failed',
    ).length;
  }

  webhook({ ref }: OpenedPage): ProviderRequest {
    const { uid } = this.pages.get(ref)!;
    return BepaidStand.signed({ transaction: this.rows.get(uid!) });
  }

  /** As in the documentation: no `tracking_id` of its own, sent to the address of the whole shop. */
  dispute({ ref }: OpenedPage): ProviderRequest {
    const parent = this.rows.get(this.pages.get(ref)!.uid!)!;
    const row = this.transaction(
      'chargeback',
      { ...parent, tracking_id: null, parent_uid: parent.uid },
      true,
    );
    return BepaidStand.signed({
      transaction: {
        ...row,
        parent_transaction: {
          uid: parent.uid,
          tracking_id: parent.tracking_id,
        },
      },
    });
  }

  static signed(payload: object): ProviderRequest {
    const body = Buffer.from(JSON.stringify(payload));
    return {
      body,
      headers: {
        'content-signature': sign('RSA-SHA256', body, privateKey).toString(
          'base64',
        ),
      },
    };
  }

  private route(
    method: string,
    { host, pathname }: URL,
    headers: Headers,
    body: JsonObject,
  ): { status: number; body: object } {
    const id = decodeURIComponent(pathname.split('/').at(-1)!);
    if (host === 'checkout.bepaid.by')
      return method === 'POST' ? this.open(body) : this.show(id);
    if (method === 'POST')
      return this.move(id, object(body.request), headers.get('RequestID')!);
    if (pathname.includes('/tracking_id/')) {
      const rows = [...this.rows.values()].filter(
        (row) => row.tracking_id === id,
      );
      return rows.length
        ? { status: 200, body: { transactions: rows } }
        : { status: 404, body: { message: 'Record not found' } };
    }
    const row = this.rows.get(id);
    return row
      ? { status: 200, body: { transaction: row } }
      : { status: 404, body: { message: 'Record not found' } };
  }

  private open(body: JsonObject): { status: number; body: object } {
    const token = randomUUID();
    this.pages.set(token, {
      checkout: object(body.checkout),
      uid: null,
      expired: false,
    });
    return {
      status: 201,
      body: {
        checkout: {
          token,
          redirect_url: `https://checkout.bepaid.by/v2/checkout?token=${token}`,
        },
      },
    };
  }

  private show(token: string): { status: number; body: object } {
    const page = this.pages.get(token);
    if (!page) return { status: 404, body: {} };
    const row = page.uid ? this.rows.get(page.uid) : null;
    return {
      status: 200,
      body: {
        checkout: {
          token,
          shop_id: Number(BEPAID_TEST_SETTINGS.shopId),
          order: page.checkout.order,
          gateway_response: row
            ? { payment: { uid: row.uid, status: row.status } }
            : null,
          finished: Boolean(row),
          expired: page.expired,
          test: true,
          status: page.expired ? 'error' : (row?.status ?? null),
        },
      },
    };
  }

  private move(
    kind: string,
    request: JsonObject,
    requestId: string,
  ): { status: number; body: object } {
    const known = [...this.rows.values()].find(
      ({ request_id }) => request_id === requestId,
    );
    if (known) return { status: 200, body: { transaction: known } };
    if (kind === 'refunds') {
      const parent = this.rows.get(text(request.parent_uid)!)!;
      const returned = [...this.rows.values()]
        .filter(({ parent_uid }) => parent_uid === parent.uid)
        .reduce((sum, { amount }) => sum + Number(amount), 0);
      if (returned + Number(request.amount) > Number(parent.amount))
        return {
          status: 422,
          body: { message: "transaction can't be refunded" },
        };
      request = { ...request, currency: parent.currency };
    }
    const row = this.transaction(kind.slice(0, -1), request, true);
    row.request_id = requestId;
    // A refund may take days.
    if (kind === 'refunds') row.status = 'incomplete';
    return { status: 201, body: { transaction: row } };
  }

  private transaction(
    type: string,
    source: JsonObject,
    good: boolean,
  ): JsonObject {
    const uid = randomUUID();
    const row: JsonObject = {
      uid,
      type,
      status: good ? 'successful' : 'failed',
      code: good ? 'S.0000' : 'F.0114',
      amount: source.amount,
      currency: source.currency,
      tracking_id: source.tracking_id,
      parent_uid: source.parent_uid,
      test: true,
      // Of every transaction, paid ones too.
      redirect_url: `https://gateway.bepaid.by/process/${uid}`,
      paid_at: good ? new Date().toISOString() : null,
      credit_card: {
        brand: 'visa',
        last_4: '0000',
        exp_month: 9,
        exp_year: 2030,
        token: object(source.credit_card).token ?? null,
      },
      receipt_url: `https://merchant.bepaid.by/customer/transactions/${uid}/hash`,
    };
    this.rows.set(uid, row);
    return row;
  }
}
