import type { Api } from './api.js';
import { addMonths, monthEnd, monthOf, SalonClock } from './lib/calendar.js';
import type { Directory } from './setup.js';
import type { Business } from './schema.js';
import type { Plan } from './types.js';

const MINUTE = 60_000;

/**
 * The salon against its plan, row by row. Empty - the demo is ready. `touched` are visits changed by people: they are
 * counted, not compared.
 */
export async function differencesOf(
  owner: Api, admin: Api, business: Business, plan: Plan, directory: Directory,
): Promise<{ differences: string[]; touched: number }> {
  const differences: string[] = [];
  const say = (text: string) => differences.push(text);
  const clock = new SalonClock(business.location.timezone);
  const L = `/locations/${directory.locationId}`;
  const state = await admin.get(`/admin/brands/${directory.brandId}/history`);
  const until = new Date(state.filledTo).toISOString();
  const today = clock.dayOf(new Date(state.filledTo));

  const integrity = await admin.getOnce(`/admin/brands/${directory.brandId}/history/integrity`);
  if (!integrity.isClean) say(`Сверка базы: ${JSON.stringify(integrity)}`);
  if (state.isPlanChanged) {
    console.log('План меняли после первого заполнения: сверяется только база, без сравнения с планом');
    return { differences, touched: 0 };
  }

  const [bookings, orders] = await Promise.all([owner.all(`${L}/bookings`), owner.all(`${L}/orders`)]);
  const staffKeys = new Map([...directory.staff].map(([key, id]) => [id, key]));
  const byPlace = new Map(bookings.map((one) => [`${staffKeys.get(one.items[0].staffId)}|${Date.parse(one.startAt)}|${one.clientPhone}`, one]));
  const orderOf = new Map(orders.filter((one) => one.bookingId).map((one) => [one.bookingId, one]));
  const booked = plan.operations.filter((one) => one.kind === 'BOOK' && one.at <= until);
  const ended = new Map(plan.operations.flatMap((one) => ((one.kind === 'FINISH' || one.kind === 'CANCEL') && one.at <= until ? [[one.key, one]] : [])));
  const missing: { name: string; day: string; phone: string }[] = [];
  let touched = 0;
  let unmarked = 0;
  /** Visits of people by month: reports may differ from the plan by them. */
  const touchedIn = new Map<string, number>();
  const touch = (day: string) => {
    touched += 1;
    touchedIn.set(monthOf(day), (touchedIn.get(monthOf(day)) ?? 0) + 1);
  };

  for (const operation of booked) {
    if (operation.kind !== 'BOOK') continue;
    const { visit } = operation;
    const name = `${visit.day} ${visit.staff} ${visit.minute}`;
    const booking = byPlace.get(`${visit.staff}|${clock.moment(visit.day, visit.minute).getTime()}|${plan.clients.get(visit.client)!.phone}`);
    if (!booking) {
      missing.push({ name, day: visit.day, phone: plan.clients.get(visit.client)!.phone });
      continue;
    }
    byPlace.delete(`${visit.staff}|${Date.parse(booking.startAt)}|${booking.clientPhone}`);
    const end = ended.get(visit.key);
    const wanted = end ? [visit.fate] : ['CONFIRMED', 'PENDING'];
    if (!wanted.includes(booking.status)) {
      // The scripts leave a visit open only when they have not reached it; any other outcome is set by people.
      if (booking.version > 1) touch(visit.day);
      else say(`${name}: ${booking.status} вместо ${wanted[0]}`);
      continue;
    }
    const lag = Date.parse(booking.createdAt) - Date.parse(operation.at);
    if (lag < -1000 || lag > 5 * MINUTE) say(`${name}: создана ${booking.createdAt}, а должна ${operation.at}`);
    if ((booking.channel === 'MANUAL') !== (visit.source === null)) say(`${name}: канал ${booking.channel}`);
    if (visit.source && booking.trafficSource !== visit.source) say(`${name}: источник ${booking.trafficSource} вместо ${visit.source}`);
    if (visit.fate !== 'COMPLETED' || !end) continue;
    const order = orderOf.get(booking.id);
    if (!order) {
      say(`${name}: нет продажи`);
      continue;
    }
    if (clock.dayOf(new Date(order.createdAt)) !== visit.day) say(`${name}: продажа создана ${order.createdAt}`);
    const paid = Number(order.payment.paidAmount ?? order.payment.paid ?? NaN);
    const total = Number(order.totalAmount);
    if (!visit.paid || visit.abonement || Math.abs(paid - total) <= 0.001) continue;
    // Every run leaves its last visit without a mark, for the reminder: the plan of a later run has it paid.
    if (paid === 0) unmarked += 1;
    else say(`${name}: оплачено ${paid} из ${total}`);
  }
  const phones = new Set([...plan.clients.values()].map((client) => client.phone));
  if (unmarked > booked.length * 0.02) say(`Без отметки оплаты лишних визитов: ${unmarked}`);
  const extra = [...byPlace.values()];
  for (const { name, day, phone } of missing) {
    const moved = extra.findIndex((one) => one.clientPhone === phone && one.version > 1);
    if (moved === -1) say(`${name}: записи нет`);
    else {
      touch(day);
      extra.splice(moved, 1);
    }
  }
  for (const booking of extra)
    if (!phones.has(booking.clientPhone)) touch(clock.dayOf(new Date(booking.startAt)));
    else if (Date.parse(booking.createdAt) < Date.parse(state.filledTo)) say(`Лишняя запись №${booking.number} ${booking.startAt}`);

  const count = (kind: string) => plan.operations.filter((one) => one.kind === kind && one.at <= until).length;
  const sales = orders.filter((one) => !one.bookingId);
  const planned = count('SALE') + count('CERTIFICATE') + count('ABONEMENT');
  if (sales.length < planned) say(`Продаж ${sales.length} вместо ${planned}`);
  const documents = await owner.all(`${L}/inventory/documents`);
  for (const [type, kind] of [['RECEIPT', 'RECEIPT'], ['WRITE_OFF', 'WRITE_OFF'], ['ADJUSTMENT', 'COUNT']] as const) {
    const found = documents.filter((one) => one.type === type).length;
    if (found !== count(kind)) say(`Документов ${type}: ${found} вместо ${count(kind)}`);
  }
  if (today !== plan.from && documents.filter((one) => clock.dayOf(new Date(one.occurredAt)) === today).length > 3) say('Документы склада датированы днём запуска');
  for (let month = monthOf(plan.from); month <= monthOf(today); month = addMonths(month, 1))
    differences.push(...(await reportsOf(owner, L, business, plan, { month, today, until, clock, bookings, allowed: touchedIn.get(month) ?? 0 })));
  return { differences, touched };
}

/** The reports people will look at against the plan, one month. */
async function reportsOf(
  owner: Api, L: string, business: Business, plan: Plan,
  { month, today, until, clock, bookings, allowed }: { month: string; today: string; until: string; clock: SalonClock; bookings: any[]; allowed: number },
): Promise<string[]> {
  const isIn = (at: string) => monthOf(clock.dayOf(new Date(at))) === month;
  const happened = plan.operations.filter((one) => one.at <= until);
  const visits = happened.flatMap((one) => (one.kind === 'FINISH' || one.kind === 'CANCEL' ? [one.visit] : []));
  // A visit of the coming days that is already cancelled is not in the report yet.
  const ofMonth = visits.filter((visit) => monthOf(visit.day) === month && visit.day <= today);
  const known = new Set([...plan.clients].filter(([, client]) => client.before).map(([key]) => key));
  let newClients = 0;
  for (const visit of [...visits].sort((a, b) => a.day.localeCompare(b.day)))
    if (visit.fate === 'COMPLETED' && !known.has(visit.client)) {
      known.add(visit.client);
      newClients += Number(monthOf(visit.day) === month);
    }
  const sales = new Map(happened.flatMap((one) => (one.kind === 'SALE' ? [[one.key, one] as const] : [])));
  const goods = [
    ...ofMonth.flatMap(({ fate, product }) => (fate === 'COMPLETED' && product ? [product] : [])),
    ...happened.flatMap((one) => {
      if (one.kind === 'SALE' && isIn(one.at)) return [{ sku: one.product, quantity: one.quantity }];
      // A return is one piece.
      return one.kind === 'RETURN' && isIn(one.at) ? [{ sku: sales.get(one.sale)!.product, quantity: -1 }] : [];
    }),
  ];
  const priceOf = (sku: string) => Number(business.products.find((one) => one.sku === sku)!.price);
  const charged = bookings.filter((one) => one.status === 'COMPLETED' && isIn(one.startAt));

  const period = { period: 'CUSTOM', from: `${month}-01`, to: monthEnd(month) < today ? monthEnd(month) : today };
  const [visitsReport, clientsReport, itemsReport, sourcesReport] = await Promise.all(
    ['bookings', 'clients', 'services', 'sources'].map((name) => owner.get(`${L}/analytics/${name}`, period)),
  );
  const rows: [string, number, number, number][] = [
    ['завершено', visitsReport.tiles.completed.kpi.value, ofMonth.filter((one) => one.fate === 'COMPLETED').length, allowed],
    ['неявок', visitsReport.tiles.noShow.kpi.value, ofMonth.filter((one) => one.fate === 'NO_SHOW').length, allowed],
    ['отмен', visitsReport.tiles.cancelled.kpi.value, ofMonth.filter((one) => one.fate === 'CANCELLED').length, allowed],
    ['новых клиентов', clientsReport.tiles.newClients.value, newClients, allowed],
    ['выручка услуг', itemsReport.tiles.servicesRevenue.value, charged.reduce((sum, one) => sum + Number(one.totalChargedPrice), 0), 0.01],
  ];
  // Goods sold by people are not in the plan.
  if (!allowed)
    rows.push(
      ['продано товаров', itemsReport.tiles.productsQty.value, goods.reduce((sum, one) => sum + one.quantity, 0), 0],
      ['выручка товаров', itemsReport.tiles.productsRevenue.value, goods.reduce((sum, one) => sum + one.quantity * priceOf(one.sku), 0), 0.01],
    );
  const answer = rows.filter(([, got, wanted, gap]) => Math.abs(got - wanted) > gap).map(([name, got, wanted]) => `${month}, ${name}: в отчёте ${got}, должно быть ${wanted}`);
  const { views, onlineBookings } = sourcesReport.tiles;
  if (views.value < onlineBookings.kpi.value) answer.push(`${month}: просмотров страницы ${views.value}, а онлайн-записей ${onlineBookings.kpi.value}`);
  return answer;
}
