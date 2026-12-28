import { createHash } from 'node:crypto';
import { addDays, addMonths, daysBetween, minuteOf, monthEnd, monthOf, SalonClock, weekdayOf } from './lib/calendar.js';
import { Random, stableKey } from './lib/random.js';
import { type Business, canDo } from './schema.js';
import type { Operation, PageHour, Plan, PlannedClient, PlannedReview, PlannedShift, PlannedVisit } from './types.js';

/** Raise when the rules below change: a broken first filling goes on only with the plan it was started with. */
const GENERATOR_VERSION = 2;
/** Visits are planned this far ahead; of them only those already booked are sent. */
export const AHEAD_DAYS = 28;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const LOW_STOCK = 2;
const WEEKDAY_LOAD: Record<number, number> = { 1: 0.8, 2: 0.87, 3: 0.9, 4: 0.95, 5: 1.12, 6: 1.18, 7: 1 };
const GAPS = [15, 30, 45, 60] as const;
const AVERAGE_GAP = 37;

interface Person extends PlannedClient {
  /** Around this day they want to come again; null - lost. */
  due: string | null;
  every: number;
  favourite: string;
  /** The next visit is booked after this moment. */
  free: number;
  lastDay: string | null;
  completed: number;
  /** The week they buy something without a visit: one purchase a week, or the order of accruals would matter. */
  boughtInWeek: string | null;
  certificate: { key: string; left: number } | null;
  abonementLeft: number;
}

export const planVersion = (business: Business): string =>
  `${GENERATOR_VERSION}-${createHash('sha256').update(JSON.stringify(business)).digest('hex').slice(0, 10)}`;

/** The code of a real network with a number it does not give out. */
const phoneOf = (number: number) => `+375330${String(number).padStart(6, '0')}`;

const weekOf = (day: string) => addDays(day, 1 - weekdayOf(day));

/**
 * A believable past and the next four weeks. Goes day by day: a day depends only on the salon, its date and the days
 * before it, so a plan made later has the same past.
 */
export function buildPlan(business: Business, from: string, now: Date): Plan {
  const { profile, slug } = business;
  const clock = new SalonClock(business.location.timezone);
  const today = clock.dayOf(now);
  const to = addDays(today, AHEAD_DAYS);
  const started = clock.moment(from, 0).getTime();
  const at = (day: string, minute: number) => clock.moment(day, minute).toISOString();

  const operations: Operation[] = [];
  const clients = new Map<string, PlannedClient>();
  const people: Person[] = [];
  const phones = new Set<string>();
  const visits: PlannedVisit[] = [];
  const stock = new Map(business.products.map((product) => [product.sku, 0]));
  const items = [
    ...business.services.map((service) => ({ ...service, isBundle: false, total: Number(service.price) })),
    ...business.bundles.map((bundle) => ({
      ...bundle,
      isBundle: true,
      total: Number(bundle.price),
      duration: bundle.services.reduce((sum, key) => sum + business.services.find((s) => s.key === key)!.duration, 0),
    })),
  ];

  /** What each master does and how long their usual visit is: a colourist is busy with fewer guests than a barber. */
  const skills = new Map(business.staff.map((master) => {
    const own = items.filter((item) => item.weight > 0 && canDo(business, master, item));
    const weights = own.reduce((sum, item) => sum + item.weight, 0);
    const average = own.reduce((sum, item) => sum + Math.ceil(item.duration / 15) * 15 * item.weight, 0) / weights;
    return [master.key, { items: own, average }] as const;
  }));
  const abonementItem = items.find((item) => item.key === business.abonements[0]?.service);

  const hoursOf = (day: string) => {
    const monthDay = day.slice(5);
    if (business.holidays.some((holiday) => monthDay >= holiday.from && monthDay <= holiday.to)) return null;
    return business.hours.find((hours) => hours.weekday === weekdayOf(day)) ?? null;
  };
  const shiftsOf = (day: string): PlannedShift[] => {
    const hours = hoursOf(day);
    if (!hours) return [];
    return business.staff
      .filter(({ rota }) =>
        'weekdays' in rota
          ? rota.weekdays.includes(weekdayOf(day))
          : (daysBetween('2020-01-01', day) + rota.offset) % (rota.on + rota.off) < rota.on,
      )
      .map((master) => ({ staff: master.key, date: day, open: minuteOf(hours.open), close: minuteOf(hours.close) }));
  };

  const addPerson = (key: string, before: { from: number; until: number } | null, due: string): Person => {
    const random = new Random(slug, 'client', key);
    const isWoman = random.chance(profile.femaleShare);
    const surname = random.pick(profile.surnames);
    // By the key, not by the order: with a changed plan a number does not pass to another person.
    let number = Number.parseInt(stableKey(slug, 'phone', key).slice(0, 8), 16) % 1_000_000;
    while (phones.has(phoneOf(number))) number = (number + 1) % 1_000_000;
    phones.add(phoneOf(number));
    const person: Person = {
      key,
      firstName: random.pick(isWoman ? profile.femaleNames : profile.maleNames),
      lastName: isWoman ? feminine(surname) : surname,
      phone: phoneOf(number),
      gender: isWoman ? 'FEMALE' : 'MALE',
      before: before && {
        at: new Date(before.from + random.next() * (before.until - before.from)).toISOString(),
        birthDate: random.chance(0.6)
          ? addDays(`${random.int(1968, 2006)}-01-01`, random.int(0, 364))
          : null,
      },
      due,
      every: random.weighted(profile.visitEveryDays),
      favourite: random.pick(business.staff).key,
      free: started,
      lastDay: null,
      completed: 0,
      boughtInWeek: null,
      certificate: null,
      abonementLeft: 0,
    };
    people.push(person);
    clients.set(key, person);
    return person;
  };
  for (let i = 0; i < profile.clientsBefore; i += 1)
    addPerson(
      `old-${i}`,
      { from: started - 700 * 24 * HOUR, until: started - 24 * HOUR },
      addDays(from, new Random(slug, 'due', i).int(0, 45)),
    );

  const takeProduct = (random: Random) => {
    const available = business.products.filter((product) => stock.get(product.sku)! > 0);
    if (!available.length) return null;
    const { sku } = random.weighted(available.map((product) => [product, product.weight] as const));
    stock.set(sku, stock.get(sku)! - 1);
    return { sku, quantity: 1 };
  };
  const receive = (day: string, skus: string[]) => {
    for (const [index, supplier] of business.suppliers.entries()) {
      const received = business.products
        .filter((product) => skus.includes(product.sku) && supplier.productCategories.includes(product.category))
        .map((product) => ({ sku: product.sku, quantity: product.box }));
      if (!received.length) continue;
      for (const { sku, quantity } of received) stock.set(sku, stock.get(sku)! + quantity);
      operations.push({
        at: at(day, 9 * 60 + index * 10),
        key: stableKey(slug, 'receipt', day, supplier.name),
        kind: 'RECEIPT',
        supplier: supplier.name,
        items: received,
      });
    }
  };
  /** Someone known to the salon who neither comes nor buys anything else this week. */
  const buyer = (random: Random, day: string, fits: (person: Person) => boolean = () => true): Person | null => {
    const week = weekOf(day);
    const next = addDays(week, 9);
    const known = people.filter(
      (person) =>
        (person.before || person.completed) &&
        person.boughtInWeek !== week &&
        (!person.lastDay || person.lastDay < week) &&
        (!person.due || person.due > next) &&
        !person.certificate &&
        fits(person),
    );
    if (!known.length) return null;
    const person = random.pick(known);
    person.boughtInWeek = week;
    return person;
  };

  const visitOf = (random: Random, day: string, shift: PlannedShift, minute: number): PlannedVisit | null => {
    const week = weekOf(day);
    const own = skills.get(shift.staff)!.items;
    const waiting = people.filter(
      (person) =>
        (!person.abonementLeft || own.includes(abonementItem!)) &&
        person.due !== null && person.due <= addDays(day, 2) && person.boughtInWeek !== week &&
        (!person.lastDay || person.lastDay < week),
    );
    // Who has paid ahead comes on time.
    const holders = waiting.filter((person) => person.due! <= day && (person.abonementLeft > 0 || person.certificate));
    const fresh = !holders.length && (!waiting.length || random.chance(profile.newShare));
    const person = fresh
      ? addPerson(`new-${day}-${shift.staff}-${minute}`, null, day)
      : holders[0] ??
        random.weighted(waiting.map((one) => [one, one.favourite === shift.staff ? 4 : 1] as const));

    const fitting = own.filter((item) => minute + item.duration <= shift.close && (!item.gender || item.gender === person.gender));
    const wanted = person.abonementLeft > 0 ? abonementItem! : null;
    if (wanted ? minute + wanted.duration > shift.close : !fitting.length) return null;
    const item = wanted ?? random.weighted(fitting.map((one) => [one, one.weight] as const));
    const start = clock.moment(day, minute).getTime();

    const isOnline = random.chance(profile.onlineShare);
    const bookedAt = momentOfBooking(random, person, day, start, isOnline);
    const key = stableKey(slug, 'visit', day, shift.staff, minute);
    const fate = random.weighted([
      ['COMPLETED', 1 - profile.cancelShare - profile.noShowShare],
      ['CANCELLED', profile.cancelShare],
      ['NO_SHOW', profile.noShowShare],
    ] as const);
    const isCompleted = fate === 'COMPLETED';
    // A guest may change their mind online only in good time.
    const cancelRoom = start - 3 * HOUR - (bookedAt + 10 * MINUTE);
    const isCancelledOnline = fate === 'CANCELLED' && isOnline && cancelRoom > 0 && random.chance(0.7);
    const certificate = isCompleted && person.certificate ? person.certificate.key : null;
    const abonement = person.abonementLeft > 0;
    const isUnpaid = isCompleted && !certificate && !abonement && random.chance(0.008);
    const visit: PlannedVisit = {
      key, day, minute,
      duration: item.duration,
      staff: shift.staff,
      item: item.key,
      isBundle: item.isBundle,
      client: person.key,
      source: isOnline ? random.weighted(profile.sources) : null,
      promoCode: isOnline && !abonement && random.chance(0.05),
      notes: random.chance(0.06) ? random.pick(profile.notes) : null,
      fate,
      cancelledBy: fate === 'CANCELLED' ? (isCancelledOnline ? 'CLIENT_ONLINE' : 'SALON') : null,
      cancelReason: fate === 'CANCELLED' ? random.pick(profile.cancelReasons) : null,
      product: isCompleted && !isUnpaid && random.chance(profile.productShare) ? takeProduct(random) : null,
      paid: isCompleted && !isUnpaid ? (random.chance(0.64) ? 'CARD' : 'CASH') : null,
      certificate,
      abonement,
      bonus: isCompleted && !isUnpaid && !certificate && !abonement && person.completed >= 3 && random.chance(0.15),
    };
    visits.push(visit);
    operations.push({ at: new Date(bookedAt).toISOString(), key, kind: 'BOOK', visit });
    if (fate === 'CANCELLED') {
      const latest = isCancelledOnline ? start - 3 * HOUR : start - 20 * MINUTE;
      const cancelledAt = bookedAt + 10 * MINUTE + random.next() * Math.max(0, latest - bookedAt - 10 * MINUTE);
      operations.push({ at: new Date(cancelledAt).toISOString(), key, kind: 'CANCEL', visit });
      person.free = start;
      person.due = random.chance(0.8) ? addDays(day, random.int(3, 9)) : null;
      return visit;
    }
    const over = start + (isCompleted ? item.duration + random.int(0, 5) : 20) * MINUTE;
    operations.push({ at: new Date(over).toISOString(), key, kind: 'FINISH', visit });
    person.free = over + 3 * MINUTE;
    person.lastDay = day;
    if (!isCompleted) {
      person.due = random.chance(0.5) || person.abonementLeft ? addDays(day, random.int(7, 20)) : null;
      return visit;
    }
    person.completed += 1;
    if (person.certificate && (person.certificate.left -= item.total) <= 0) person.certificate = null;
    if (person.abonementLeft) person.abonementLeft -= 1;
    const stays = person.certificate || person.abonementLeft || random.chance(profile.returnChance);
    person.due = stays
      ? addDays(day, Math.max(8, (person.abonementLeft ? business.abonements[0].everyDays : person.every) + random.int(-3, 4)))
      : null;
    return visit;
  };

  function momentOfBooking(random: Random, person: Person, day: string, start: number, isOnline: boolean): number {
    const lead = Math.min(random.weighted(profile.leadDays), daysBetween(from, day));
    const latest = start - 40 * MINUTE;
    const wanted =
      lead === 0
        ? start - random.int(45, 240) * MINUTE
        : clock.moment(addDays(day, -lead), isOnline ? random.int(8 * 60, 23 * 60) : random.int(10 * 60, 20 * 60 + 40)).getTime();
    return Math.min(latest, Math.max(wanted, person.free, started + 10 * MINUTE));
  }

  let previousMonth = '';
  let hasReturn = false;
  /** Goods brought back in the evening are on the shelf the next day. */
  const returned = new Map<string, string>();
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const random = new Random(slug, day);
    const month = monthOf(day);
    const back = returned.get(day);
    if (back) stock.set(back, stock.get(back)! + 1);
    if (month !== previousMonth) {
      if (previousMonth) {
        const closed = previousMonth;
        operations.push({ at: at(`${month}-02`, 12 * 60), key: `payroll-${closed}`, kind: 'PAYROLL_CLOSE', month: closed });
        operations.push({ at: at(`${month}-05`, 12 * 60), key: `payroll-pay-${closed}`, kind: 'PAYROLL_PAY', month: closed });
      }
      previousMonth = month;
      hasReturn = false;
    }
    if (day === from) receive(day, business.products.map((product) => product.sku));
    else if (weekdayOf(day) === 3) receive(day, business.products.filter((p) => stock.get(p.sku)! <= LOW_STOCK).map((p) => p.sku));

    const shifts = shiftsOf(day);
    const season = profile.season[month.slice(5)] ?? 1;
    for (const shift of shifts) {
      const master = business.staff.find((one) => one.key === shift.staff)!;
      const load = Math.min(0.92, master.load * WEEKDAY_LOAD[weekdayOf(day)] * season);
      const { average } = skills.get(master.key)!;
      const busy = (load * AVERAGE_GAP) / (average * (1 - load) + load * AVERAGE_GAP);
      let minute = shift.open;
      while (minute < shift.close) {
        const visit = random.chance(busy) ? visitOf(random, day, shift, minute) : null;
        minute += visit ? Math.ceil(visit.duration / 15) * 15 : random.pick(GAPS);
      }
    }
    if (!shifts.length) continue;

    if (random.chance(profile.salesPerWeek / 6)) {
      const client = random.chance(0.45) ? buyer(random, day) : null;
      const product = takeProduct(random);
      if (product) {
        const key = stableKey(slug, 'sale', day);
        operations.push({ at: at(day, random.int(11 * 60, 19 * 60)), key, kind: 'SALE', client: client?.key ?? null, product: product.sku, quantity: 1, paid: random.chance(0.6) ? 'CARD' : 'CASH' });
        if (!client && !hasReturn && Number(day.slice(8)) <= 20) {
          hasReturn = true;
          returned.set(addDays(day, 3), product.sku);
          operations.push({ at: at(addDays(day, 2), 20 * 60 + 30), key: stableKey(slug, 'return', day), kind: 'RETURN', sale: key });
        }
      }
    }
    const gifts = month.endsWith('-12') ? 2.5 : 1;
    if (business.certificates.length && random.chance((profile.certificatesPerMonth * gifts) / 26)) {
      const giver = buyer(random, day);
      if (giver) {
        const key = stableKey(slug, 'certificate', day);
        operations.push({ at: at(day, random.int(11 * 60, 19 * 60)), key, kind: 'CERTIFICATE', client: giver.key, template: business.certificates[0].name });
        // One of five stays in a drawer until it expires.
        if (random.chance(0.8)) {
          const guest = addPerson(`gift-${day}`, null, addDays(day, random.int(8, 25)));
          guest.free = clock.moment(day, 21 * 60).getTime();
          guest.certificate = { key, left: Number(business.certificates[0].amount) };
        }
      }
    }
    if (business.abonements.length && random.chance(profile.abonementsPerMonth / 26)) {
      const regular = buyer(random, day, (person) => person.completed >= 2 && person.every <= 28 && !person.abonementLeft && (!abonementItem!.gender || abonementItem!.gender === person.gender));
      if (regular) {
        operations.push({ at: at(day, random.int(11 * 60, 19 * 60)), key: stableKey(slug, 'abonement', day), kind: 'ABONEMENT', client: regular.key, template: business.abonements[0].name });
        regular.abonementLeft = business.abonements[0].visits;
        regular.free = clock.moment(day, 21 * 60).getTime();
        regular.due = addDays(day, random.int(9, 14));
      }
    }
    if (day.endsWith('-15') || day.endsWith('-16')) {
      const opened = business.products.find((product) => stock.get(product.sku)! > 4);
      if (opened && !operations.some((one) => one.kind === 'WRITE_OFF' && one.key === `write-off-${month}`)) {
        stock.set(opened.sku, stock.get(opened.sku)! - 1);
        operations.push({ at: at(day, 9 * 60 + 30), key: `write-off-${month}`, kind: 'WRITE_OFF', sku: opened.sku, quantity: 1, reason: 'Открыли для работы в зале' });
      }
    }
    if (day === monthEnd(month) || (addDays(day, 1) === monthEnd(month) && !shiftsOf(monthEnd(month)).length)) {
      const missing = random.chance(0.7) ? business.products.filter((product) => stock.get(product.sku)! > 2) : [];
      const shortage = missing.length ? [{ sku: random.pick(missing).sku, quantity: 1 }] : [];
      for (const { sku, quantity } of shortage) stock.set(sku, stock.get(sku)! - quantity);
      // A count that finds nothing leaves no document.
      if (shortage.length) operations.push({ at: at(day, 21 * 60 + 30), key: `count-${month}`, kind: 'COUNT', shortage });
    }
  }

  const order: Operation['kind'][] = ['RECEIPT', 'FINISH', 'CANCEL', 'BOOK'];
  operations.sort((a, b) => a.at.localeCompare(b.at) || order.indexOf(a.kind) - order.indexOf(b.kind) || a.key.localeCompare(b.key));
  leaveOneUnpaid(operations, today, now, clock);

  const shifts: PlannedShift[] = [];
  const lastShiftDay = monthEnd(addMonths(monthOf(today), 2));
  for (let day = from; day <= lastShiftDay; day = addDays(day, 1)) shifts.push(...shiftsOf(day));
  return {
    version: planVersion(business), from, to, clients, shifts, operations,
    reviews: reviewsOf(business, visits, clock),
    pageHours: pageHoursOf(business, operations, from, today, clock),
  };
}

/**
 * The last simple visit of today: the gentle reminder of the calendar has something to remind of. Only its mark depends on
 * the hour of the run: goods and bonuses stay the same in every plan, or a later check would miss them.
 */
function leaveOneUnpaid(operations: Operation[], today: string, now: Date, clock: SalonClock): void {
  const last = operations.findLast(
    (one) => one.kind === 'FINISH' && one.visit.paid !== null && !one.visit.certificate && !one.visit.abonement && !one.visit.product && !one.visit.bonus &&
      one.at <= now.toISOString() && clock.dayOf(new Date(one.at)) === today,
  );
  if (last?.kind === 'FINISH') last.visit.paid = null;
}

function reviewsOf(business: Business, visits: PlannedVisit[], clock: SalonClock): PlannedReview[] {
  const used = new Set<string>();
  return visits
    .filter((visit) => visit.fate === 'COMPLETED')
    .sort((a, b) => a.day.localeCompare(b.day) || a.minute - b.minute)
    .flatMap((visit) => {
      const random = new Random(business.slug, 'review', visit.key);
      if (!random.chance(business.reviews.share)) return [];
      const rating = random.weighted([['5', 42], ['4', 6], ['3', 1]] as const);
      const texts = business.reviews.texts[rating];
      const text = texts.find((one) => !used.has(one)) ?? random.pick(texts);
      used.add(text);
      const written = clock.moment(visit.day, visit.minute + visit.duration + random.int(60, 40 * 60));
      return [{
        key: visit.key,
        at: written.toISOString(),
        visit: visit.key,
        rating: Number(rating),
        text: text.replaceAll('{name}', business.staff.find((one) => one.key === visit.staff)!.name),
        reply: random.chance(0.93) ? random.pick(business.reviews.replies[rating]) : null,
      }];
    });
}

/** Guests of the booking page by hour: those who booked and those who only looked. */
function pageHoursOf(business: Business, operations: Operation[], from: string, today: string, clock: SalonClock): PageHour[] {
  const hours = new Map<string, PageHour>();
  const add = (moment: Date, source: string, views: number, services: number, slots: number, forms: number) => {
    const hour = `${moment.toISOString().slice(0, 13)}:00:00.000Z`;
    const row = hours.get(`${hour}|${source}`) ?? { hour, source, views: 0, serviceSelects: 0, slotSelects: 0, formOpens: 0 };
    row.views += views;
    row.serviceSelects += services;
    row.slotSelects += slots;
    row.formOpens += forms;
    hours.set(`${hour}|${source}`, row);
  };
  for (const operation of operations)
    if (operation.kind === 'BOOK' && operation.visit.source) add(new Date(operation.at), operation.visit.source, 2, 1, 1, 1);
  for (let day = from; day <= today; day = addDays(day, 1)) {
    const random = new Random(business.slug, 'page', day);
    for (let guests = random.int(14, 30); guests > 0; guests -= 1) {
      const service = random.chance(0.5);
      const slot = service && random.chance(0.5);
      add(clock.moment(day, random.int(8 * 60, 23 * 60 + 30)), random.weighted(business.profile.sources), 1, Number(service), Number(slot), Number(slot && random.chance(0.3)));
    }
  }
  return [...hours.values()].sort((a, b) => a.hour.localeCompare(b.hour));
}

const feminine = (surname: string) => surname.replace(/(ов|ев|ёв|ин)$/, '$1а').replace(/(с|ц)кий$/, '$1кая');
