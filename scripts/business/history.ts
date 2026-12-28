import ExcelJS from 'exceljs';
import { ApiError, type Api, type HistoryMoment } from './api.js';
import { addDays, monthEnd, SalonClock, wallText, weekdayOf } from './lib/calendar.js';
import { pause } from './lib/pause.js';
import { stableKey } from './lib/random.js';
import type { Directory } from './setup.js';
import type { Business } from './schema.js';
import type { Operation, Plan, PlannedVisit } from './types.js';

const BATCH = 50;
const CLIENTS_BATCH = 200;
/** Accruals further behind than this are waited for before more is sent. */
const BACKLOG_PAUSE = 400;
const MINUTE = 60_000;

type PayrollPeriod = { id: string; status: string };
type Of<K extends Operation['kind']> = Extract<Operation, { kind: K }>;
type Step = { type: 'BOOK' | 'FINISH' | 'CANCEL'; at: string; locationId: string; key: string; book?: object; finish?: any; cancel?: object };

export interface Report {
  counts: Record<string, number>;
  /** Rows the salon did not take, in words. */
  skipped: string[];
}

/** Sends the plan in the order of time, week by week. */
export class HistorySender {
  readonly report: Report = { counts: {}, skipped: [] };
  private readonly clock: SalonClock;
  private readonly admin: string;
  private readonly location: string;
  private readonly brand: string;
  private steps: { step: Step; operation: Operation }[] = [];

  private readonly ownerApi: Api;
  private readonly adminApi: Api;
  private readonly business: Business;
  private readonly plan: Plan;
  private readonly directory: Directory;
  private readonly runId: string;
  /** The first filling stops at the first refusal, a refresh passes it over: people work in the salon. */
  private readonly isStrict: boolean;

  constructor(ownerApi: Api, adminApi: Api, business: Business, plan: Plan, directory: Directory, runId: string, isStrict: boolean) {
    this.ownerApi = ownerApi;
    this.adminApi = adminApi;
    this.business = business;
    this.plan = plan;
    this.directory = directory;
    this.runId = runId;
    this.isStrict = isStrict;
    this.clock = new SalonClock(business.location.timezone);
    this.admin = `/admin/brands/${directory.brandId}/history`;
    this.location = `/locations/${directory.locationId}`;
    this.brand = `/brands/${directory.brandId}`;
  }

  async addClients(): Promise<void> {
    const before = [...this.plan.clients.values()].filter((client) => client.before);
    for (let i = 0; i < before.length; i += CLIENTS_BATCH) {
      const { created } = await this.adminApi.post(`${this.admin}/clients`, {
        runId: this.runId,
        clients: before.slice(i, i + CLIENTS_BATCH).map(({ firstName, lastName, phone, gender, before: known }) => ({
          at: known!.at, firstName, lastName, phone, gender, ...(known!.birthDate && { birthDate: known!.birthDate }),
        })),
      });
      this.count('CLIENT', created);
    }
  }

  /** Everything planned after `filledTo` and up to now, except `held`; returns the moment it is sent up to. */
  async send(filledTo: string, held: ReadonlySet<Operation>): Promise<void> {
    let from = filledTo;
    for (;;) {
      const until = new Date().toISOString();
      const due = this.plan.operations.filter(
        (one) => one.at >= from && (from === filledTo || one.at > from) && one.at <= until && !held.has(one),
      );
      const weeks = new Map<string, Operation[]>();
      for (const one of due) weeks.set(this.weekOf(one.at), [...(weeks.get(this.weekOf(one.at)) ?? []), one]);
      for (const [week, operations] of weeks) {
        const started = Date.now();
        for (const operation of operations) await this.sendOne(operation);
        await this.flush();
        await this.sendPageHours(week, until);
        await this.settle();
        const end = this.clock.moment(addDays(week, 7), 0).toISOString();
        if (end < until) await this.adminApi.post(`${this.admin}/advance`, { runId: this.runId, to: end });
        console.log(`неделя с ${week}: ${operations.length} операций, ${((Date.now() - started) / 1000).toFixed(0)} с`);
      }
      from = until;
      // What was planned while the rest was being sent.
      if (Date.now() - Date.parse(until) < MINUTE) return;
    }
  }

  /**
   * Requests that wait for an answer: booked online after the salon turned the confirmation on. It is turned on even
   * when there is nothing to send: a filled salon always asks for it.
   */
  async sendHeld(held: ReadonlySet<Operation>): Promise<void> {
    await this.ownerApi.put(this.location, { isBookingConfirmationRequired: true });
    for (const operation of held) await this.sendOne(operation);
    await this.flush();
  }

  async close(): Promise<void> {
    await this.settle();
    await this.adminApi.post(`${this.admin}/close`, { runId: this.runId });
  }

  async addReviews(): Promise<void> {
    const now = new Date().toISOString();
    const visits = new Map(this.plan.operations.flatMap((one) => (one.kind === 'BOOK' ? [[one.key, one.visit] as const] : [])));
    const reviews = this.plan.reviews.filter((review) => review.at <= now);
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Отзывы');
    sheet.addRow(['ID', 'Оценка', 'Дата', 'Текст', 'Имя', 'Фамилия', 'Мастер', 'Ответ']);
    for (const review of reviews) {
      const visit = visits.get(review.visit)!;
      const client = this.plan.clients.get(visit.client)!;
      const written = new Date(review.at);
      const day = this.clock.dayOf(written);
      const minute = Math.round((written.getTime() - this.clock.moment(day, 0).getTime()) / MINUTE);
      sheet.addRow([
        review.key, review.rating, new Date(`${wallText(day, minute)}Z`), review.text, client.firstName, client.lastName,
        this.business.staff.find((one) => one.key === visit.staff)!.name, review.reply ?? '',
      ]);
    }
    const content = new Uint8Array(await book.xlsx.writeBuffer());
    const answer = await this.ownerApi.upload(`${this.location}/reviews/import`, 'reviews.xlsx', content, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    this.count('REVIEW', answer.importedCount);
    if (answer.errorCount) this.skip(`отзывы: ${JSON.stringify(answer.errorsByCode)}`);
  }

  private async sendOne(operation: Operation): Promise<void> {
    if (operation.kind === 'BOOK' || operation.kind === 'CANCEL' || operation.kind === 'FINISH') {
      if (operation.kind === 'FINISH' && (operation.visit.certificate || operation.visit.bonus)) {
        // What it is paid with is known only when everything before it is written.
        await this.flush();
        this.steps.push({ operation, step: await this.finishWithBalance(operation) });
        return this.flush();
      }
      this.steps.push({ operation, step: this.stepOf(operation) });
      if (this.steps.length === BATCH) await this.flush();
      return;
    }
    await this.flush();
    try {
      await this.sendAlone(operation);
      this.count(operation.kind);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      this.refuse(operation, error.message);
    }
  }

  private async flush(): Promise<void> {
    if (!this.steps.length) return;
    const batch = this.steps;
    this.steps = [];
    const results = await this.adminApi.post<{ status: string; code: string | null; details: unknown }[]>(
      `${this.admin}/visits`, { runId: this.runId, steps: batch.map((one) => one.step) },
    );
    for (const [index, { status, code, details }] of results.entries()) {
      const { step, operation } = batch[index];
      if (status === 'DONE' || status === 'EXISTS') {
        this.count(`${operation.kind}${status === 'EXISTS' ? ' (уже было)' : ''}`);
        continue;
      }
      // A person has sold the last one: the visit itself still took place.
      if (status === 'REFUSED' && !this.isStrict && step.finish?.products) {
        const { products: _, ...finish } = step.finish;
        this.skip(`${this.wordsOf(operation)}: товар не продан, ${code}`);
        const [again] = await this.adminApi.post(`${this.admin}/visits`, { runId: this.runId, steps: [{ ...step, finish }] });
        if (again.status === 'DONE') { this.count(operation.kind); continue; }
      }
      this.refuse(operation, status === 'REFUSED' ? `${code} ${JSON.stringify(details ?? '')}` : status);
    }
  }

  private stepOf(operation: Of<'BOOK'> | Of<'FINISH'> | Of<'CANCEL'>): Step {
    const { at, key, visit } = operation;
    const step = { at, key, locationId: this.directory.locationId, type: operation.kind };
    switch (operation.kind) {
      case 'BOOK':
        return { ...step, book: this.bookOf(visit) };
      case 'CANCEL':
        return { ...step, cancel: visit.cancelledBy === 'CLIENT_ONLINE' ? { online: true, reason: visit.cancelReason } : { reason: visit.cancelReason } };
      case 'FINISH':
        return {
          ...step,
          finish: {
            status: visit.fate,
            ...(visit.product && {
              products: [{ productId: this.directory.products.get(visit.product.sku), quantity: String(visit.product.quantity), sellerStaffId: this.directory.staff.get(visit.staff) }],
            }),
            ...(visit.paid && { payment: { method: visit.paid } }),
          },
        };
    }
  }

  private bookOf(visit: PlannedVisit): object {
    const { firstName, lastName, phone } = this.plan.clients.get(visit.client)!;
    const item = this.directory.items.get(visit.item);
    return {
      firstName, lastName, phone,
      ...(visit.isBundle ? { bundleId: item } : { serviceIds: [item] }),
      staffId: this.directory.staff.get(visit.staff),
      startAt: wallText(visit.day, visit.minute),
      ...(visit.notes && { notes: visit.notes }),
      ...(visit.promoCode && { promoCode: this.business.profile.promoCode }),
      ...(visit.source && { online: { bookingPageId: this.directory.pageId, ...sourceOf(visit.source) } }),
    };
  }

  /** The certificate or the bonuses pay what they can, the rest goes by card or cash. */
  private async finishWithBalance(operation: Of<'FINISH'>): Promise<Step> {
    const step = this.stepOf(operation);
    const { visit } = operation;
    const [booking] = await this.bookingsOf(visit);
    if (!booking) return step;
    if (visit.bonus) {
      const { available, maxAmount } = await this.ownerApi.get(`${this.location}/loyalty/bonus-payment`, { bookingId: booking.id });
      if (available && maxAmount >= 1) step.finish.payment.bonus = Math.floor(maxAmount);
      return step;
    }
    const sale = this.plan.operations.find((one) => one.key === visit.certificate)!;
    const certificate = await this.certificateSoldAt(sale.at);
    const product = visit.product && this.business.products.find((one) => one.sku === visit.product!.sku)!;
    const due = Number(booking.totalChargedPrice) + (product ? Number(product.price) * visit.product!.quantity : 0);
    const amount = Math.min(Number(certificate?.balance ?? 0), due);
    if (amount > 0)
      step.finish.payment = {
        ...(amount < due && { method: visit.paid }),
        certificates: [{ accountId: certificate.id, amount: amount.toFixed(2) }],
      };
    return step;
  }

  private async sendAlone(operation: Exclude<Operation, { kind: 'BOOK' | 'FINISH' | 'CANCEL' }>): Promise<unknown> {
    const { at } = operation;
    const history: HistoryMoment = { at, runId: this.runId };
    const key = stableKey(this.directory.locationId, operation.key);
    const document = (body: object) =>
      this.ownerApi.post(`${this.location}/inventory/documents`, { occurredAt: at, post: true, idempotencyKey: key, ...body }, history);
    const productOf = (sku: string) => this.business.products.find((one) => one.sku === sku)!;
    switch (operation.kind) {
      case 'RECEIPT':
        return document({
          type: 'RECEIPT', supplierId: this.directory.suppliers.get(operation.supplier),
          items: operation.items.map(({ sku, quantity }) => ({ productId: this.directory.products.get(sku), quantity: String(quantity), unitCost: productOf(sku).cost })),
        });
      case 'WRITE_OFF':
        return document({ type: 'WRITE_OFF', reason: operation.reason, items: [{ productId: this.directory.products.get(operation.sku), quantity: String(operation.quantity) }] });
      case 'COUNT': {
        // People may have moved the goods: the shortage is counted from what is there.
        const rows = await this.ownerApi.all(`${this.location}/inventory`);
        const missing = new Map(operation.shortage.map((one) => [this.directory.products.get(one.sku), one.quantity]));
        return document({
          type: 'ADJUSTMENT', reason: 'Инвентаризация',
          items: rows.map((row) => {
            const { productId } = row;
            return { productId, countedQuantity: String(Math.max(0, Number(row.quantityOnHand) - (missing.get(productId) ?? 0))) };
          }),
        });
      }
      case 'SALE':
        return this.order(operation, history, key, {
          clientId: operation.client && (await this.clientId(operation.client)),
          expectedTotal: (Number(productOf(operation.product).price) * operation.quantity).toFixed(2),
          items: [{ productId: this.directory.products.get(operation.product), quantity: String(operation.quantity) }],
          payment: { method: operation.paid },
        });
      case 'CERTIFICATE':
        return this.order(operation, history, key, {
          clientId: await this.clientId(operation.client),
          expectedTotal: Number(this.business.certificates.find((one) => one.name === operation.template)!.amount).toFixed(2),
          items: [], certificates: [{ templateId: this.directory.certificates.get(operation.template) }], payment: { method: 'CARD' },
        });
      case 'ABONEMENT':
        return this.order(operation, history, key, {
          clientId: await this.clientId(operation.client),
          expectedTotal: Number(this.business.abonements.find((one) => one.name === operation.template)!.price).toFixed(2),
          items: [], abonements: [{ templateId: this.directory.abonements.get(operation.template) }], payment: { method: 'CARD' },
        });
      case 'RETURN': {
        const sale = this.plan.operations.find((one) => one.key === operation.sale)!;
        const day = this.clock.dayOf(new Date(sale.at));
        const orders = await this.ownerApi.all(`${this.location}/orders`, { dateFrom: day, dateTo: day });
        const order = orders.find((one) => !one.bookingId && Math.abs(Date.parse(one.occurredAt) - Date.parse(sale.at)) < 5 * MINUTE);
        if (!order) throw new ApiError(404, 'SALE_NOT_FOUND', `возврат продажи ${day}`, null);
        const { items } = await this.ownerApi.get(`${this.location}/orders/${order.id}`);
        return this.ownerApi.post(
          `${this.location}/orders/${order.id}/returns`,
          { idempotencyKey: key, reason: 'Не подошло', occurredAt: at, items: [{ orderItemId: items[0].id, quantity: '1' }] },
          history,
        );
      }
      case 'PAYROLL_CLOSE': {
        await this.settle();
        const path = `${this.location}/payroll/periods`;
        const period: PayrollPeriod = (await this.payrollPeriod(operation.month)) ??
          (await this.ownerApi.post(path, { startDate: `${operation.month}-01`, endDate: monthEnd(operation.month) }, history));
        // Closed before a break, or by people.
        if (period.status === 'APPROVED' || period.status === 'PAID') return;
        await this.whenSynced(() => this.ownerApi.post(`${path}/${period.id}/calculate`, {}, history));
        return this.whenSynced(() => this.ownerApi.post(`${path}/${period.id}/approve`, {}, history));
      }
      case 'PAYROLL_PAY': {
        const period = await this.payrollPeriod(operation.month);
        if (!period) throw new ApiError(404, 'PAYROLL_PERIOD_NOT_FOUND', `зарплата за ${operation.month}`, null);
        if (period.status === 'PAID') return;
        return this.ownerApi.post(`${this.location}/payroll/periods/${period.id}/pay`, {}, history);
      }
    }
  }

  private async order(operation: Operation, history: HistoryMoment, idempotencyKey: string, body: { expectedTotal: string; [field: string]: unknown }): Promise<unknown> {
    const send = (expectedTotal: string) =>
      this.ownerApi.post(`${this.location}/orders`, { ...body, expectedTotal, occurredAt: operation.at, confirmImmediately: true, idempotencyKey }, history);
    return send(body.expectedTotal).catch((error: unknown) => {
      // A promotion of people changed the price.
      if (error instanceof ApiError && error.code === 'PRICE_CHANGED') return send((error.payload as { total: string }).total);
      throw error;
    });
  }

  /** Commissions are written a moment after the change, the creation of a period is such a change too. */
  private async whenSynced(action: () => Promise<unknown>): Promise<unknown> {
    for (let attempt = 1; ; attempt += 1)
      try {
        return await action();
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'PAYROLL_SYNC_PENDING') || attempt === 30) throw error;
        await pause(1000);
      }
  }

  private async payrollPeriod(month: string): Promise<PayrollPeriod | undefined> {
    const periods = await this.ownerApi.all(`${this.location}/payroll/periods`);
    return periods.find((one) => String(one.startDate).slice(0, 10) === `${month}-01`);
  }

  private async clientId(key: string): Promise<string> {
    const { phone } = this.plan.clients.get(key)!;
    const { items } = await this.ownerApi.get(`${this.brand}/clients/lookup`, { phone });
    if (!items[0]) throw new ApiError(404, 'CLIENT_NOT_FOUND', `клиент ${phone}`, null);
    return items[0].id;
  }

  private async certificateSoldAt(at: string): Promise<any> {
    const certificates = await this.ownerApi.all(`${this.brand}/certificates`);
    return certificates.find((one) => Math.abs(Date.parse(one.issuedAt) - Date.parse(at)) < 5 * MINUTE);
  }

  private async bookingsOf(visit: PlannedVisit): Promise<any[]> {
    const { phone } = this.plan.clients.get(visit.client)!;
    const start = this.clock.moment(visit.day, visit.minute).toISOString();
    const bookings = await this.ownerApi.all(`${this.location}/bookings`, { search: phone, startDateFrom: visit.day, startDateTo: visit.day });
    return bookings.filter((one) => new Date(one.startAt).toISOString() === start);
  }

  private async sendPageHours(week: string, until: string): Promise<void> {
    const [from, to] = [this.clock.moment(week, 0).toISOString(), this.clock.moment(addDays(week, 7), 0).toISOString()];
    const stats = this.plan.pageHours
      .filter((row) => row.hour >= from && row.hour < to && row.hour <= until)
      .map((row) => ({ ...row, locationId: this.directory.locationId, bookingPageId: this.directory.pageId }));
    if (stats.length) await this.adminApi.post(`${this.admin}/page-stats`, { runId: this.runId, stats });
  }

  /** Waits until the subscribers have handled everything sent. */
  private async settle(): Promise<void> {
    for (let wait = 200; ; wait = Math.min(wait * 1.5, 3000)) {
      const { pendingEvents, failedEvents } = await this.adminApi.get(this.admin);
      if (failedEvents) throw new Error(`Потеряно фоновых начислений: ${failedEvents}. Посмотрите журнал сервера и запустите снова`);
      if (!pendingEvents) return;
      if (pendingEvents > BACKLOG_PAUSE) await pause(1000);
      await pause(wait);
    }
  }

  private refuse(operation: Operation, why: string): void {
    const words = `${this.wordsOf(operation)}: ${why}`;
    if (this.isStrict) throw new Error(`Салон не принял операцию. ${words}`);
    this.skip(words);
  }

  private wordsOf(operation: Operation): string {
    const visit = 'visit' in operation ? ` ${operation.visit.day} ${operation.visit.staff} ${operation.visit.minute} ${operation.visit.item}` : '';
    return `${operation.kind} ${operation.at}${visit} (${operation.key})`;
  }

  private skip(words: string): void {
    this.report.skipped.push(words);
  }

  private count(kind: string, number = 1): void {
    this.report.counts[kind] = (this.report.counts[kind] ?? 0) + number;
  }

  private weekOf(at: string): string {
    const day = this.clock.dayOf(new Date(at));
    return addDays(day, 1 - weekdayOf(day));
  }
}

/** What the booking page knows about where a guest came from. */
function sourceOf(source: string): object {
  const hosts: Record<string, string> = { YANDEX_MAPS: 'yandex.by', GOOGLE_MAPS: 'maps.google.com', SEARCH: 'www.google.com', TWO_GIS: '2gis.by' };
  if (source === 'DIRECT') return {};
  if (source === 'INSTAGRAM') return { utmSource: 'instagram', utmMedium: 'social' };
  if (source === 'YANDEX_MAPS') return { utmSource: 'yandex_maps', utmMedium: 'maps' };
  if (source === 'GOOGLE_MAPS') return { utmSource: 'google_maps', utmMedium: 'maps' };
  return { referrerHost: hosts[source] };
}
