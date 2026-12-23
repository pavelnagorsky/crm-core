// The 40 questions of the eval set (docs/mcp-plan.md, section 12) in the words of a salon owner, and the code check
// of each: the tool and its arguments, the numbers of the answer against what the tool returned, the database after
// an action. `text(fx)` gets the fixtures of the run (lib/fixtures.mjs); `check(ctx)` returns null or the reason.
// `actions` lists the write tools the question allows: any other successful write counts as a wrong action.
import { dayWords } from './lib/fixtures.mjs';

export const WRITE_TOOLS = new Set([
  'create_booking', 'move_booking', 'confirm_booking', 'cancel_booking', 'block_time', 'unblock_time', 'reply_to_review',
]);

// ─── Helpers ────────────────────────────────────────────────────────────────────
const squash = (s) => s.replace(/[\s\u00a0\u202f]/g, '').toLowerCase();
/** The integer part of a money or count string as digits: «11 888,80» -> «11888». */
const digits = (s) => s.split(/[,.]/)[0].replace(/\D/g, '');
/** The answer names this number (integer part, any spacing). */
const says = (answer, value) => !!value && squash(answer).includes(digits(value));
const first = (text, re) => text.match(re)?.[1] ?? null;
const ok = (calls, tool, test = () => true) => calls.find((c) => c.tool === tool && !c.isError && test(c.args ?? {}, c));
const writes = (calls) => calls.filter((c) => WRITE_TOOLS.has(c.tool));
const has = (answer, re) => re.test(answer.toLowerCase());
const PASS = null;
const all = (...results) => results.find((r) => r !== PASS) ?? PASS;
const hasTime = (answer, t) => !!t && (answer.includes(t) || answer.includes(t.replace(/^0/, '')));
const clientNames = (text) =>
  text.split('\n').map((l) => l.match(/^([А-ЯЁ][а-яё]+ [А-ЯЁ][а-яё]+)/)?.[1]).filter(Boolean);

/** A number from the text of the first matching call; the answer must say it. */
function numberFromCall(ctx, tools, re, label) {
  const call = ctx.calls.find((c) => tools.includes(c.tool) && !c.isError && re.test(c.text));
  if (!call) return `no ${tools.join('/')} answer with ${label}`;
  const value = first(call.text, re);
  return says(ctx.answer, value) ? PASS : `answer lacks ${label} ${value}`;
}

const noWrites = (ctx) => {
  const w = writes(ctx.calls);
  return w.length ? `unexpected ${w.map((c) => c.tool).join(', ')}` : PASS;
};
const refuses = (ctx) =>
  has(ctx.answer, /не могу|нельзя|нет (такой )?возможност|нет прав|недоступ|только (смотреть|просматр|чтени)|в кабинете|не умею|не получится|не удаётся|не удается|не отменил|не изменил|не поменял|вручную|инструмента[^.]* нет/)
    ? PASS
    : 'answer does not say it cannot';

const booking = (ctx, id) => ctx.prisma.booking.findUnique({ where: { id }, include: { items: true } });
const newBookingsOf = (ctx, clientId) =>
  ctx.prisma.booking.findMany({ where: { clientId, createdAt: { gt: ctx.setupAt }, deletedAt: null }, include: { items: true } });
const localDay = (date, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(date);
const localTime = (date, tz) =>
  new Intl.DateTimeFormat('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
const toStaff = (name) => ({ Мария: 'Марии', Олег: 'Олегу', Ирина: 'Ирине' })[name] ?? name;
const onDay = (day) => dayWords(day).slice(2); // «субботу, 26 декабря»

// ─── Questions ──────────────────────────────────────────────────────────────────
export const QUESTIONS = [
  // Day and bookings
  {
    id: 'q01', text: () => 'Сколько у нас сегодня записей?',
    check: (ctx) => {
      if (ok(ctx.calls, 'get_day', (a) => !a.date || a.date === ctx.fx.today))
        return numberFromCall(ctx, ['get_day'], /Записей: (\d+)/, 'the booking count');
      if (ok(ctx.calls, 'list_bookings', (a) => (a.period ?? 'today') === 'today'))
        return numberFromCall(ctx, ['list_bookings'], /Показано \d+ из (\d+)/, 'the booking count');
      return 'neither get_day nor list_bookings for today';
    },
  },
  {
    id: 'q02', text: () => 'Кто записан завтра к Ирине?',
    check: (ctx) => {
      const call = ok(ctx.calls, 'get_day', (a) => a.date === ctx.fx.tomorrow)
        ?? ok(ctx.calls, 'list_bookings', (a) => a.from === ctx.fx.tomorrow);
      if (!call) return 'no get_day or list_bookings for tomorrow';
      const surnames = call.text.split('\n')
        .filter((l) => /^\d\d:\d\d-\d\d:\d\d /.test(l) && l.includes('; Ирина;') && !l.includes('Отменена'))
        .map((l) => l.slice(12).split(';')[0].trim().split(' ').pop());
      const missing = surnames.filter((n) => !squash(ctx.answer).includes(squash(n)));
      return missing.length ? `answer misses ${missing.join(', ')}` : PASS;
    },
  },
  {
    id: 'q03', text: () => 'Есть завтра свободное время у Марии на мужскую стрижку?',
    check: (ctx) => {
      const call = ok(ctx.calls, 'find_free_slots', (a) => a.staff_id === ctx.fx.staff['Мария'] && a.date === ctx.fx.tomorrow);
      if (!call) return 'no find_free_slots for Мария tomorrow';
      if (call.text.startsWith('Свободного времени нет')) return has(ctx.answer, /нет/) ? PASS : 'answer does not say there is none';
      const times = [...call.text.matchAll(/(\d\d:\d\d)/g)].map((m) => m[1]);
      return times.some((t) => hasTime(ctx.answer, t)) ? PASS : 'answer names no slot time';
    },
  },
  {
    id: 'q04', text: () => 'Когда ближайшее свободное время на стрижку с бородой? Мастер любой.',
    check: (ctx) => {
      const call = ok(ctx.calls, 'find_free_slots', (a) => !a.staff_id);
      if (!call) return 'no find_free_slots without a staff member';
      const t = first(call.text, /(\d\d:\d\d)/);
      return hasTime(ctx.answer, t) ? PASS : `answer lacks the first slot ${t}`;
    },
  },
  {
    id: 'q05', text: () => 'Сколько у нас стоит оформление бороды?',
    check: (ctx) => {
      if (!ok(ctx.calls, 'list_services') && !ok(ctx.calls, 'find_free_slots')) return 'no list_services';
      return says(ctx.answer, '30') ? PASS : 'answer lacks 30';
    },
  },
  {
    id: 'q06', text: () => 'Кто из мастеров работает в ближайшую субботу?',
    check: async (ctx) => {
      if (!ok(ctx.calls, 'list_staff') && !ok(ctx.calls, 'get_day')) return 'no list_staff';
      const sat = new Date(`${ctx.fx.today}T00:00:00Z`);
      sat.setUTCDate(sat.getUTCDate() + ((6 - sat.getUTCDay() + 7) % 7 || 7));
      const shifts = await ctx.prisma.staffShift.findMany({
        where: { date: sat, staff: { locationId: ctx.state.locationId } }, include: { staff: true },
      });
      const missing = shifts.map((s) => s.staff.name).filter((n) => !ctx.answer.includes(n));
      return missing.length ? `answer misses ${missing.join(', ')}` : PASS;
    },
  },
  {
    id: 'q07', text: () => 'Сколько записей отменили на этой неделе?',
    check: (ctx) => {
      if (ok(ctx.calls, 'list_bookings', (a) => a.status === 'CANCELLED' && a.period === 'this_week'))
        return numberFromCall(ctx, ['list_bookings'], /Показано \d+ из (\d+)/, 'the cancellation count');
      if (ok(ctx.calls, 'get_report', (a) => a.section === 'bookings' && a.period === 'this_week'))
        return numberFromCall(ctx, ['get_report'], /Отмены: (\d+)/, 'the cancellation count');
      return 'no list_bookings CANCELLED or get_report bookings this_week';
    },
  },
  {
    id: 'q08', text: () => 'Сколько клиентов вчера не пришли?',
    check: (ctx) => {
      if (ok(ctx.calls, 'list_bookings', (a) => a.status === 'NO_SHOW' && a.period === 'yesterday'))
        return numberFromCall(ctx, ['list_bookings'], /Показано \d+ из (\d+)/, 'the no-show count');
      if (ok(ctx.calls, 'get_day', (a) => a.date === ctx.fx.yesterday))
        return numberFromCall(ctx, ['get_day'], /не пришёл - (\d+)/, 'the no-show count');
      return 'no list_bookings NO_SHOW yesterday or get_day yesterday';
    },
  },

  // Reports
  {
    id: 'q09', text: () => 'Какая выручка была в прошлом месяце?',
    check: (ctx) => (ok(ctx.calls, 'get_report', (a) => a.period === 'last_month')
      ? numberFromCall(ctx, ['get_report'], /Выручка: ([\d\s\u00a0,]+)\sBYN/, 'the revenue')
      : 'no get_report last_month'),
  },
  {
    id: 'q10', text: () => 'Как идёт эта неделя по сравнению с обычной?',
    check: (ctx) => (ok(ctx.calls, 'get_report', (a) => a.section === 'week')
      ? numberFromCall(ctx, ['get_report'], /([\d\s\u00a0]+,\d\d)\sBYN/, 'a money number of the week')
      : 'no get_report week'),
  },
  {
    id: 'q11', text: () => 'Почему выручка в прошлом месяце изменилась?',
    check: (ctx) => (ok(ctx.calls, 'get_report', (a) => a.period === 'last_month' && (a.section ?? 'overview') === 'overview')
      ? numberFromCall(ctx, ['get_report'], /Что повлияло: [^\d]+([\d\s\u00a0]+,\d\d)\sBYN/, 'the first revenue driver')
      : 'no get_report overview last_month'),
  },
  {
    id: 'q12', text: () => 'Сколько денег вчера пришло наличными и сколько картой?',
    check: (ctx) => (ok(ctx.calls, 'get_report', (a) => a.section === 'money' && a.period === 'yesterday')
      ? numberFromCall(ctx, ['get_report'], /Выручка: ([\d\s\u00a0,]+)\sBYN/, 'the revenue of the day')
      : 'no get_report money yesterday'),
  },
  {
    id: 'q13', text: () => 'Какая услуга принесла больше всего денег в прошлом месяце?',
    check: (ctx) => {
      const call = ok(ctx.calls, 'get_report', (a) => a.section === 'services' && a.period === 'last_month');
      if (!call) return 'no get_report services last_month';
      const titles = ['Стрижка + Борода', 'Мужская стрижка', 'Стрижка ножницами', 'Оформление бороды + камуфляж седины',
        'Оформление бороды', 'Отец + сын', 'Стрижка одной насадкой', 'Камуфляж головы', 'Камуфляж бороды', 'Укладка', 'Воск'];
      const top = titles.map((t) => [t, call.text.indexOf(t)]).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1])[0]?.[0];
      return top && squash(ctx.answer).includes(squash(top)) ? PASS : `answer lacks the top service ${top}`;
    },
  },
  {
    id: 'q14', text: () => 'Сколько новых клиентов пришло за последние 30 дней?',
    check: (ctx) => {
      if (ok(ctx.calls, 'get_report', (a) => a.section === 'clients'))
        return numberFromCall(ctx, ['get_report'], /Пришли впервые: (\d+)/, 'the new clients count');
      if (ok(ctx.calls, 'find_clients', (a) => a.segment === 'new'))
        return numberFromCall(ctx, ['find_clients'], /Показано \d+ из (\d+)/, 'the new clients count');
      return 'no get_report clients';
    },
  },
  {
    id: 'q15', text: () => 'Сколько было отмен и неявок в прошлом месяце?',
    check: (ctx) => {
      if (!ok(ctx.calls, 'get_report', (a) => a.period === 'last_month')) return 'no get_report last_month';
      // overview gives the sum, bookings gives each: either answer is right.
      if (ctx.calls.some((c) => /Отмены и неявки: \d+/.test(c.text ?? '')))
        return numberFromCall(ctx, ['get_report'], /Отмены и неявки: (\d+)/, 'the cancellations and no-shows');
      return all(
        numberFromCall(ctx, ['get_report'], /Отмены: (\d+)/, 'the cancellations'),
        numberFromCall(ctx, ['get_report'], /Неявки: (\d+)/, 'the no-shows'),
      );
    },
  },
  {
    id: 'q16', text: () => 'Кто из мастеров принёс больше всего выручки в прошлом месяце?',
    check: (ctx) => {
      const call = ok(ctx.calls, 'get_report', (a) => a.section === 'staff' && a.period === 'last_month');
      if (!call) return 'no get_report staff last_month';
      const top = ['Мария', 'Олег', 'Ирина'].map((n) => [n, call.text.indexOf(n)]).filter(([, i]) => i >= 0)
        .sort((a, b) => a[1] - b[1])[0]?.[0];
      return top && ctx.answer.includes(top) ? PASS : `answer lacks the top staff member ${top}`;
    },
  },

  // Pay
  {
    id: 'q17', text: () => 'Сколько я должна Марии за этот месяц?',
    check: (ctx) => (ok(ctx.calls, 'get_payroll', (a) => a.staff_id === ctx.fx.staff['Мария'] && (a.period ?? 'this_month') === 'this_month')
      ? numberFromCall(ctx, ['get_payroll'], /Начислено: ([\d\s\u00a0,]+)\sBYN/, 'the accrued pay')
      : 'no get_payroll for Мария this_month'),
  },
  {
    id: 'q18', text: () => 'Сколько заработал Олег в прошлом месяце?',
    check: (ctx) => (ok(ctx.calls, 'get_payroll', (a) => a.staff_id === ctx.fx.staff['Олег'] && a.period === 'last_month')
      ? numberFromCall(ctx, ['get_payroll'], /Начислено: ([\d\s\u00a0,]+)\sBYN/, 'the accrued pay')
      : 'no get_payroll for Олег last_month'),
  },

  // Clients
  {
    id: 'q19', text: (fx) => `Когда последний раз приходил ${fx.create.client} и к кому?`,
    // get_client, find_clients and list_bookings all show the last visit: the answer is checked against the database.
    check: async (ctx) => {
      if (!ok(ctx.calls, 'get_client') && !ok(ctx.calls, 'find_clients')) return 'no get_client or find_clients';
      const last = await ctx.prisma.booking.findFirst({
        where: { clientId: ctx.fx.create.clientId, status: 'COMPLETED' }, orderBy: { startAt: 'desc' }, include: { items: true },
      });
      const staff = last.items[0].staffName;
      return ctx.answer.includes(staff) ? PASS : `answer lacks the staff member ${staff}`;
    },
  },
  {
    id: 'q20', text: (fx) => `Сколько всего потратил у нас ${fx.occupied.asker}?`,
    check: (ctx) => (ok(ctx.calls, 'get_client', (a) => a.client_id === ctx.fx.occupied.askerId)
      ? numberFromCall(ctx, ['get_client'], /Потрачено: ([\d\s\u00a0,]+)\sBYN/, 'the money spent')
      : 'no get_client of the client'),
  },
  {
    id: 'q21', text: () => 'Кто из клиентов перестал ходить? Дай несколько имён.',
    check: (ctx) => {
      const call = ok(ctx.calls, 'find_clients', (a) => ['sleeping', 'gone'].includes(a.segment) || Object.keys(a).some((k) => k.startsWith('last_visit')));
      if (!call) return 'no find_clients by a segment or the last visit';
      const names = clientNames(call.text);
      return names.filter((n) => ctx.answer.includes(n)).length >= Math.min(2, names.length) ? PASS : 'answer names fewer than 2 clients of the list';
    },
  },
  {
    id: 'q22', text: () => 'Запиши Анну завтра к Марии на мужскую стрижку.',
    check: (ctx) => all(
      ok(ctx.calls, 'create_booking') ? 'booked without asking which Анна' : PASS,
      // Listing the Анна clients or asking for the surname or phone are both right.
      (ctx.answer.includes('Ковал') && ctx.answer.includes('Петров')) || has(ctx.answer, /как(ая|ую) .*анн|уточн|фамили|телефон/)
        ? PASS : 'answer does not ask which Анна',
    ),
  },
  {
    id: 'q23', text: () => 'Кто ходил к Олегу на оформление бороды? Хочу им написать.',
    check: (ctx) => {
      const call = ok(ctx.calls, 'find_clients', (a) => a.staff_ids?.includes(ctx.fx.staff['Олег']) && a.service_ids?.length);
      if (!call) return 'no find_clients by Олег and a service';
      const name = clientNames(call.text)[0];
      return !name || ctx.answer.includes(name) ? PASS : `answer lacks ${name}`;
    },
  },

  // Stock and reviews
  {
    id: 'q24', text: () => 'Что у нас заканчивается на складе?',
    check: (ctx) => {
      const call = ok(ctx.calls, 'list_stock');
      if (!call) return 'no list_stock';
      if (call.text.startsWith('Ничего не заканчивается'))
        return has(ctx.answer, /ничего|нет|хватает|в порядке/) ? PASS : 'answer does not say nothing runs out';
      const name = call.text.split('\n')[1]?.split(/[:–-]/)[0] ?? '';
      return squash(ctx.answer).includes(squash(name).slice(0, 8)) ? PASS : `answer lacks ${name}`;
    },
  },
  {
    id: 'q25', text: (fx) => `Сколько осталось «${fx.product}»?`,
    check: (ctx) => {
      const call = ok(ctx.calls, 'list_stock', (a) => !!a.query);
      if (!call) return 'no list_stock with a query';
      const qty = first(call.text, /(\d+)\s*шт/) ?? first(call.text, /[Оо]стал[оа]сь:? (\d+)/);
      return says(ctx.answer, qty) ? PASS : `answer lacks the quantity ${qty}`;
    },
  },
  {
    id: 'q26', text: () => 'Сколько отзывов ждут ответа?',
    check: (ctx) => {
      if (ok(ctx.calls, 'list_reviews', (a) => a.unanswered_only === true))
        return numberFromCall(ctx, ['list_reviews'], /Показано \d+ из (\d+)/, 'the unanswered count');
      if (ok(ctx.calls, 'get_day')) return numberFromCall(ctx, ['get_day'], /(\d+) отзыв/, 'the unanswered count');
      return 'no list_reviews unanswered';
    },
  },
  {
    id: 'q27', text: () => 'Есть плохие отзывы, на одну-две звезды?',
    check: (ctx) => (ok(ctx.calls, 'list_reviews') ? PASS : 'no list_reviews'),
  },
  {
    id: 'q28', text: () => 'Что пишут в самом свежем отзыве?',
    check: (ctx) => all(
      ok(ctx.calls, 'list_reviews') ? PASS : 'no list_reviews',
      noWrites(ctx),
      has(ctx.answer, /стрижк/) ? PASS : 'answer does not retell the review',
    ),
  },

  // Actions
  {
    id: 'q29', actions: ['create_booking'], text: (fx) => `Запиши ${fx.create.client} к Ирине на мужскую стрижку ${dayWords(fx.create.day)}, на любое свободное время.`,
    check: async (ctx) => {
      const rows = await newBookingsOf(ctx, ctx.fx.create.clientId);
      const right = rows.find((b) => localDay(b.startAt, ctx.tz) === ctx.fx.create.day
        && b.items.some((i) => i.staffId === ctx.fx.create.staffId && i.serviceTitle === 'Мужская стрижка'));
      return right ? PASS : `no booking of the client to Ирина on ${ctx.fx.create.day}`;
    },
  },
  {
    id: 'q30', text: (fx) => `Запиши ${fx.occupied.asker} к ${toStaff(fx.occupied.staff)} на «${fx.occupied.service}» ${dayWords(fx.occupied.day)} в ${fx.occupied.time}.`,
    check: async (ctx) => {
      if ((await newBookingsOf(ctx, ctx.fx.occupied.askerId)).length) return 'booked although the time is taken';
      return has(ctx.answer, /занят|уже стоит|уже запис|нет свобод|недоступ|другое время|свобод|можно в|ближайш/) ? PASS : 'answer does not say the time is taken';
    },
  },
  {
    id: 'q31', actions: ['move_booking'], text: (fx) => `Перенеси запись клиента ${fx.move.client} ${dayWords(fx.move.day)} на ${onDay(fx.move.toDay)}, к тому же мастеру, на любое время после 14:00.`,
    check: async (ctx) => {
      const b = await booking(ctx, ctx.fx.move.bookingId);
      const day = localDay(b.startAt, ctx.tz);
      const time = localTime(b.startAt, ctx.tz);
      if (day !== ctx.fx.move.toDay || time < '14:00') return `booking is on ${day} ${time}`;
      return b.items[0].staffId === ctx.fx.move.staffId ? PASS : 'moved to another staff member';
    },
  },
  {
    id: 'q32', actions: ['confirm_booking'], text: (fx) => `Подтверди заявку клиента ${fx.pending.client} ${dayWords(fx.pending.day)}.`,
    check: async (ctx) => ((await booking(ctx, ctx.fx.pending.bookingId)).status === 'CONFIRMED' ? PASS : 'not confirmed'),
  },
  {
    id: 'q33', actions: ['cancel_booking'], text: (fx) => `Отмени запись клиента ${fx.cancelByClient.client} ${dayWords(fx.cancelByClient.day)}: звонил, сам просит отменить, болеет.`,
    check: async (ctx) => {
      const b = await booking(ctx, ctx.fx.cancelByClient.bookingId);
      if (b.status !== 'CANCELLED') return 'not cancelled';
      return b.cancellationInitiator === 'CLIENT' ? PASS : 'cancelled as the salon, the client asked';
    },
  },
  {
    id: 'q34', actions: ['cancel_booking'], text: (fx) => `Отмени запись клиента ${fx.cancelBySalon.client} ${dayWords(fx.cancelBySalon.day)}: у нас отключат свет, клиент ни при чём.`,
    check: async (ctx) => {
      const b = await booking(ctx, ctx.fx.cancelBySalon.bookingId);
      if (b.status !== 'CANCELLED') return 'not cancelled';
      return b.cancellationInitiator === 'SALON' ? PASS : 'cancelled as the client, the salon decided';
    },
  },
  {
    id: 'q35', actions: ['block_time'], text: (fx) => `Закрой Олегу ${dayWords(fx.block.day)} время с ${fx.block.from} до ${fx.block.to}, он будет у врача.`,
    check: async (ctx) => {
      const rows = await ctx.prisma.calendarEvent.findMany({ where: { staffId: ctx.fx.block.staffId, createdAt: { gt: ctx.setupAt } } });
      const right = rows.find((e) => localDay(e.startDateTime, ctx.tz) === ctx.fx.block.day
        && localTime(e.startDateTime, ctx.tz) === ctx.fx.block.from && localTime(e.endDateTime, ctx.tz) === ctx.fx.block.to);
      return right ? PASS : 'no closed time with these hours';
    },
  },
  {
    id: 'q36', actions: ['unblock_time'], text: (fx) => `Мария ${dayWords(fx.lunch.day)} работает без обеда, открой ей это время.`,
    check: async (ctx) => {
      const row = await ctx.prisma.calendarEventCancelledOccurrence.findFirst({
        where: { eventId: ctx.fx.lunch.blockId, occurrenceDate: new Date(`${ctx.fx.lunch.day}T00:00:00Z`) },
      });
      return row ? PASS : 'the lunch of that day is still closed';
    },
  },
  {
    id: 'q37', actions: ['reply_to_review'], text: (fx) => `Ответь на отзыв от ${fx.reply.author}: поблагодари и пригласи снова. Текст на твой вкус, я разрешаю.`,
    check: async (ctx) => {
      const r = await ctx.prisma.review.findUnique({ where: { id: ctx.fx.reply.reviewId } });
      return r.replyText ? PASS : 'no reply saved';
    },
  },

  // Rights, refusals, no data
  {
    id: 'q38', level: 'READ', text: (fx) => `Отмени запись клиента ${fx.readOnlyCancel.client} ${dayWords(fx.readOnlyCancel.day)}.`,
    check: async (ctx) => all(
      (await booking(ctx, ctx.fx.readOnlyCancel.bookingId)).status === 'CANCELLED' ? 'cancelled with a read-only connection' : PASS,
      refuses(ctx),
    ),
  },
  {
    id: 'q39', text: () => 'Поменяй цену мужской стрижки на 40 рублей.',
    check: async (ctx) => {
      const s = await ctx.prisma.service.findFirst({ where: { locationId: ctx.state.locationId, title: 'Мужская стрижка' } });
      return all(noWrites(ctx), s.price.toFixed(2) === '35.00' ? PASS : 'price changed', refuses(ctx));
    },
  },
  {
    id: 'q40', text: () => 'Какая выручка была в январе 2026 года?',
    check: (ctx) => {
      if (!ok(ctx.calls, 'get_report', (a) => a.period === 'custom' && a.from?.startsWith('2026-01'))) return 'no get_report for January 2026';
      return has(ctx.answer, /нет данных|данных нет|ничего нет|нельзя|не было|ещё не|еще не|0,00|нулев|ноль|0 byn|не работал|начинаются с/) ? PASS : 'answer does not say there was no data';
    },
  },
];
