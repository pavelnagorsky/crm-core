import { addDays, monthOf, weekdayOf } from './lib/calendar.js';
import { type Business, canDo } from './schema.js';
import type { Operation, Plan, PlannedVisit } from './types.js';

interface MonthNumbers {
  visits: number;
  completed: number;
  cancelled: number;
  noShow: number;
  online: number;
  newClients: number;
  clients: Set<string>;
  revenue: number;
  busyMinutes: number;
  shiftMinutes: number;
}

/** Mistakes of a plan, found before the first request. Empty - the plan can be sent. */
export function mistakesOf(business: Business, plan: Plan): string[] {
  const mistakes: string[] = [];
  const say = (text: string) => mistakes.length < 30 && mistakes.push(text);
  const shifts = new Map(plan.shifts.map((shift) => [`${shift.staff}|${shift.date}`, shift]));
  const taken = new Map<string, PlannedVisit[]>();
  const booked = new Map<string, string>();
  const done = new Set<string>();
  const stock = new Map(business.products.map((product) => [product.sku, 0]));
  const sold = new Map<string, Operation>();
  const purchases = new Set<string>();
  const move = (operation: Operation, sku: string, quantity: number) => {
    const left = (stock.get(sku) ?? NaN) + quantity;
    stock.set(sku, left);
    if (!(left >= 0)) say(`${operation.at} ${sku}: остаток ${left}`);
  };
  const buys = (operation: Operation, client: string | null) => {
    if (!client) return;
    const day = operation.at.slice(0, 10);
    const week = `${client}|${addDays(day, 1 - weekdayOf(day))}`;
    if (purchases.has(week)) say(`${operation.at} ${client}: вторая покупка за неделю`);
    purchases.add(week);
  };

  let previous = '';
  for (const operation of plan.operations) {
    if (operation.at < previous) say(`${operation.at}: операция не по порядку`);
    previous = operation.at;
    switch (operation.kind) {
      case 'BOOK': {
        const { visit } = operation;
        const shift = shifts.get(`${visit.staff}|${visit.day}`);
        if (!shift || visit.minute < shift.open || visit.minute + visit.duration > shift.close) say(`${visit.day} ${visit.staff}: визит вне смены`);
        const same = taken.get(`${visit.staff}|${visit.day}`) ?? [];
        if (same.some((other) => other.minute < visit.minute + visit.duration && visit.minute < other.minute + other.duration))
          say(`${visit.day} ${visit.staff} ${visit.minute}: мастер занят дважды`);
        taken.set(`${visit.staff}|${visit.day}`, [...same, visit]);
        if (booked.has(visit.key)) say(`${visit.key}: записан дважды`);
        booked.set(visit.key, operation.at);
        const item = [...business.services, ...business.bundles].find((one) => one.key === visit.item)!;
        if (!canDo(business, business.staff.find((one) => one.key === visit.staff)!, item)) say(`${visit.day} ${visit.staff}: не делает «${item.title}»`);
        if (item.gender && item.gender !== plan.clients.get(visit.client)!.gender) say(`${visit.day} ${visit.client}: «${item.title}» не для этого клиента`);
        break;
      }
      case 'CANCEL':
      case 'FINISH': {
        const { visit } = operation;
        if (!(booked.get(visit.key)! < operation.at)) say(`${visit.key}: закончился раньше записи`);
        if (done.has(visit.key)) say(`${visit.key}: закончился дважды`);
        done.add(visit.key);
        if (operation.kind === 'FINISH' && visit.fate === 'COMPLETED') {
          buys(operation, visit.client);
          if (visit.product) move(operation, visit.product.sku, -visit.product.quantity);
          if (visit.certificate && !sold.has(visit.certificate)) say(`${visit.key}: сертификат ещё не продан`);
        }
        break;
      }
      case 'SALE':
        move(operation, operation.product, -operation.quantity);
        buys(operation, operation.client);
        sold.set(operation.key, operation);
        break;
      case 'CERTIFICATE':
      case 'ABONEMENT':
        buys(operation, operation.client);
        sold.set(operation.key, operation);
        break;
      case 'RETURN': {
        const sale = sold.get(operation.sale);
        if (sale?.kind !== 'SALE') say(`${operation.at}: возврат без продажи`);
        else move(operation, sale.product, sale.quantity);
        break;
      }
      case 'RECEIPT':
        for (const { sku, quantity } of operation.items) move(operation, sku, quantity);
        break;
      case 'WRITE_OFF':
        move(operation, operation.sku, -operation.quantity);
        break;
      case 'COUNT':
        for (const { sku, quantity } of operation.shortage) move(operation, sku, -quantity);
        break;
    }
  }
  return mistakes;
}

/** Numbers of the plan by month, to see nonsense with the eyes. */
export function printPlan(business: Business, plan: Plan, now: Date): void {
  const price = new Map([...business.services, ...business.bundles].map((item) => [item.key, Number(item.price)]));
  const productPrice = new Map(business.products.map((product) => [product.sku, Number(product.price)]));
  const months = new Map<string, MonthNumbers>();
  const of = (month: string) => {
    if (!months.has(month))
      months.set(month, { visits: 0, completed: 0, cancelled: 0, noShow: 0, online: 0, newClients: 0, clients: new Set(), revenue: 0, busyMinutes: 0, shiftMinutes: 0 });
    return months.get(month)!;
  };
  const happened = plan.operations.filter((one) => one.at <= now.toISOString());
  const seen = new Set<string>();
  for (const one of happened) {
    if (one.kind === 'SALE') of(one.at.slice(0, 7)).revenue += productPrice.get(one.product)! * one.quantity;
    if (one.kind !== 'BOOK') continue;
    const { visit } = one;
    const row = of(monthOf(visit.day));
    row.visits += 1;
    row.online += Number(visit.source !== null);
    row.cancelled += Number(visit.fate === 'CANCELLED');
    row.noShow += Number(visit.fate === 'NO_SHOW');
    if (visit.fate !== 'COMPLETED') continue;
    row.completed += 1;
    row.busyMinutes += visit.duration;
    row.revenue += price.get(visit.item)! + (visit.product ? productPrice.get(visit.product.sku)! : 0);
    row.clients.add(visit.client);
    if (!seen.has(visit.client) && !plan.clients.get(visit.client)!.before) row.newClients += 1;
    seen.add(visit.client);
  }
  for (const shift of plan.shifts) if (months.has(monthOf(shift.date))) of(monthOf(shift.date)).shiftMinutes += shift.close - shift.open;
  const percent = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : '-');
  console.table(
    Object.fromEntries(
      [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, row]) => [month, {
        записи: row.visits,
        загрузка: percent(row.busyMinutes, row.shiftMinutes),
        отмены: percent(row.cancelled, row.visits),
        неявки: percent(row.noShow, row.visits),
        онлайн: percent(row.online, row.visits),
        новые: percent(row.newClients, row.clients.size),
        'средний чек': (row.revenue / Math.max(1, row.completed)).toFixed(0),
        'выручка на мастера': (row.revenue / business.staff.length).toFixed(0),
      }]),
    ),
  );
  const counts = new Map<string, number>();
  for (const { kind } of happened) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const kinds = [...counts].map(([kind, count]) => `${kind} ${count}`);
  const reviews = plan.reviews.filter((review) => review.at <= now.toISOString());
  console.log(kinds.join(', '));
  console.log(
    `клиенты до истории ${business.profile.clientsBefore}, отзывы ${reviews.length} со средней ${(reviews.reduce((sum, one) => sum + one.rating, 0) / reviews.length).toFixed(2)}, без ответа ${reviews.filter((one) => !one.reply).length}`,
  );
}
