/**
 * Fills a salon with a believable past through the API (crm-frontend docs/demo-seeding-plan.md):
 *   yarn business <check|apply|refresh|verify|reset> <salon> [--env local]
 *   yarn business guest <salon> [--env local]
 *   yarn business mcp <salon> [tool] ['{"json":"input"}'] [--env local]
 *   yarn business photos <salon> "back massage" "massage oil"
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Api, ApiError } from './api.js';
import { mistakesOf, printPlan } from './check.js';
import { buildPlan, planVersion } from './generator.js';
import { type Account, letGuestIn } from './guest.js';
import { HistorySender } from './history.js';
import { addDays, addMonths, monthOf, SalonClock, weekdayOf } from './lib/calendar.js';
import { callMcp } from './mcp.js';
import { findPhotos } from './photos.js';
import { dismissHints, findBrand, publishPage, rowsOf, setUp, setUpHistory, setUpPromotions } from './setup.js';
import { type Business, readBusiness } from './schema.js';
import type { Operation, Plan } from './types.js';
import { differencesOf } from './verify.js';

/** The history starts with the first day of the month this many months ago: seven months with the current one. */
const MONTHS_BACK = 6;
const HELD_REQUESTS = 2;

interface Environment {
  origin: string;
  /** Where AI agents connect. */
  mcp: string;
  owner: Account;
  admin: Account;
  /** The shared login given to people who look at the demo. */
  guest?: Account;
}

const [command, slug, ...rest] = process.argv.slice(2).filter((one, index, all) => one !== '--env' && all[index - 1] !== '--env');
const envName = process.argv.includes('--env') ? process.argv[process.argv.indexOf('--env') + 1] : 'local';
const folder = new URL('./', import.meta.url);
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, folder), 'utf8')) as T;
/** The run that writes now, to go on with it after a break without waiting for its time to pass. */
const runFile = new URL(`.local/run-${slug}-${envName}.json`, folder);

const commands: Record<string, () => Promise<void> | void> = {
  check: () => {
    const business = businessOf();
    preparePlan(business, defaultStart(business));
  },
  apply: () => fill(false),
  refresh: () => fill(true),
  verify,
  mcp: askMcp,
  guest: () => invite(),
  photos: () => findPhotos(new URL(`.local/photos/${slug}/`, folder), rest),
  reset: async () => {
    await remove();
    await fill(false);
  },
};
if (!commands[command] || !slug) {
  console.error('yarn business <check|apply|refresh|verify|reset|guest|mcp|photos> <салон> [--env local]');
  process.exit(1);
}
if (['apply', 'refresh', 'reset'].includes(command) && existsSync(runFile)) {
  const { pid } = JSON.parse(readFileSync(runFile, 'utf8'));
  if (pid && isRunning(pid)) throw new Error('Этот салон уже заполняется в другом окне');
}
await commands[command]();

function businessOf(): Business {
  return readBusiness(new URL(`salons/${slug}/`, folder));
}

function connect(): { owner: Api; admin: Api; mcp: string } {
  const environment = read<Record<string, Environment>>('.local/environments.json')[envName];
  if (!environment) throw new Error(`В scripts/business/.local/environments.json нет окружения ${envName}`);
  if (envName === 'production') throw new Error('На продакшен скрипт не идёт');
  const { origin, mcp, owner, admin } = environment;
  return { mcp, owner: new Api(origin, owner.email, owner.password), admin: new Api(origin, admin.email, admin.password) };
}

function defaultStart(business: Business): string {
  const today = new SalonClock(business.location.timezone).dayOf(new Date());
  return `${addMonths(monthOf(today), -MONTHS_BACK)}-01`;
}

function preparePlan(business: Business, from: string): Plan {
  const now = new Date();
  const plan = buildPlan(business, from, now);
  printPlan(business, plan, now);
  const mistakes = mistakesOf(business, plan);
  if (mistakes.length) throw new Error(`Ошибки в плане:\n${mistakes.join('\n')}`);
  return plan;
}

async function stateOf(admin: Api, brandId: string): Promise<any> {
  return admin.get(`/admin/brands/${brandId}/history`).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
}

async function fill(isRefresh: boolean): Promise<void> {
  const started = Date.now();
  const business = businessOf();
  const { owner, admin } = connect();
  const brand = await findBrand(owner, business);
  const state = brand && (await stateOf(admin, brand.brandId));
  if (isRefresh && !state) throw new Error('Салон ещё не заполнен, сначала apply');
  if (state && !state.closedAt && state.planVersion !== planVersion(business))
    throw new Error('Прошлый запуск оборвался, а план с тех пор изменили. Верните прежний план или сделайте reset');
  if (state?.closedAt && !isRefresh) return console.log('Салон уже заполнен. Обновить до сегодня - refresh');

  const clock = new SalonClock(business.location.timezone);
  const from = state ? clock.dayOf(new Date(state.startedFrom)) : defaultStart(business);
  const plan = preparePlan(business, from);
  const directory = await setUp(owner, admin, business, !!state);
  const isFirst = !state || state.filledTo === state.startedFrom;
  await setUpHistory(owner, business, plan, directory, isFirst);
  // Online bookings of the history are confirmed at once; the last ones wait for an answer (`sendHeld`).
  await owner.put(`/locations/${directory.locationId}`, { isBookingConfirmationRequired: false });

  const path = `/admin/brands/${directory.brandId}/history`;
  const known = existsSync(runFile) ? JSON.parse(readFileSync(runFile, 'utf8')) : {};
  const run = await admin.post(`${path}/open`, {
    from: clock.moment(from, 0).toISOString(), planVersion: plan.version,
    ...(known.brandId === directory.brandId && { runId: known.runId }),
  });
  mkdirSync(new URL('.local/', folder), { recursive: true });
  writeFileSync(runFile, JSON.stringify({ brandId: directory.brandId, runId: run.runId, pid: process.pid }));

  const sender = new HistorySender(owner, admin, business, plan, directory, run.runId, !isRefresh);
  if (isFirst) {
    await publishPage(owner, directory);
    await setUpPromotions(owner, business, plan, directory, run.runId);
    await sender.addClients();
  }
  console.log(`салон готов за ${seconds(started)} с, отправляю историю с ${run.filledTo}`);
  const waiting = await owner.all(`/locations/${directory.locationId}/bookings`, { status: 'PENDING', startFrom: new Date().toISOString() });
  // They are sent last, when the weeks before this one are already closed.
  const today = clock.dayOf(new Date());
  const monday = clock.moment(addDays(today, 1 - weekdayOf(today)), 0).getTime();
  const held = heldRequests(plan, new Date(Math.max(Date.parse(run.filledTo), monday)).toISOString(), HELD_REQUESTS - waiting.length);
  await sender.send(new Date(run.filledTo).toISOString(), held);
  await sender.addReviews();
  await sender.sendHeld(held);
  await sender.close();
  rmSync(runFile);
  await dismissHints(owner, directory);
  console.log(JSON.stringify(sender.report.counts));
  if (sender.report.skipped.length) console.log(`Пропущено ${sender.report.skipped.length}:\n${sender.report.skipped.join('\n')}`);
  console.log(`заполнено за ${seconds(started)} с`);
  if (isFirst) await invite();
  await verify();
}

async function verify(): Promise<void> {
  const business = businessOf();
  const { owner, admin } = connect();
  const brand = await findBrand(owner, business);
  const state = brand && (await stateOf(admin, brand.brandId));
  if (!brand || !state) throw new Error('Салон ещё не заполнен');
  const from = new SalonClock(business.location.timezone).dayOf(new Date(state.startedFrom));
  const plan = buildPlan(business, from, new Date(state.filledTo));
  const directory = await setUp(owner, admin, business, true);
  const { differences, touched } = await differencesOf(owner, admin, business, plan, directory);
  if (touched) console.log(`Записей, которые меняли люди: ${touched}`);
  if (!differences.length) return console.log('Сверка чистая');
  console.log(`Расхождений ${differences.length}:\n${differences.slice(0, 60).join('\n')}`);
  process.exitCode = 1;
}

async function invite(): Promise<void> {
  const { owner } = connect();
  const { origin, guest } = read<Record<string, Environment>>('.local/environments.json')[envName];
  if (!guest) return console.log('Гостя в environments.json нет, вход не выдан');
  const brand = await findBrand(owner, businessOf());
  if (!brand) throw new Error('Салон ещё не заполнен');
  console.log(await letGuestIn(owner, origin, guest, brand.brandId));
}

/** Looks at the salon and corrects it with the eyes and hands of an AI agent. */
async function askMcp(): Promise<void> {
  const { owner, mcp } = connect();
  const brand = await findBrand(owner, businessOf());
  if (!brand) throw new Error('Салон ещё не заполнен');
  console.log(await callMcp(owner, mcp, brand, new URL(`.local/mcp-${slug}-${envName}.json`, folder), rest[0], rest[1]));
}

/** Usual removal of a business; the address of the page is freed first, the next filling takes it again. */
async function remove(): Promise<void> {
  const business = businessOf();
  const { owner } = connect();
  const brand = await findBrand(owner, business);
  if (!brand) return;
  const L = `/locations/${brand.locationId}`;
  // Also the visits of this very hour.
  const open = [...(await owner.all(`${L}/bookings`, { status: 'CONFIRMED' })), ...(await owner.all(`${L}/bookings`, { status: 'PENDING' }))];
  for (const one of open) await owner.post(`${L}/bookings/${one.id}/cancel`, { reason: 'Демо обновляется', expectedVersion: one.version });
  for (const page of rowsOf(await owner.get(`${L}/booking-pages`))) if (page.slug === business.page.slug) await owner.delete(`${L}/booking-pages/${page.id}`);
  await owner.delete(`/brands/${brand.brandId}`);
  if (existsSync(runFile)) rmSync(runFile);
  console.log(`прежний салон удалён, отменено открытых записей: ${open.length}`);
}

/** The last online requests for the coming days are left without an answer of the salon, `count` of them. */
function heldRequests(plan: Plan, since: string, count: number): Set<Operation> {
  if (count <= 0) return new Set();
  const now = new Date();
  const later = new Date(now.getTime() + 12 * 3_600_000).toISOString();
  const ended = new Set(plan.operations.filter((one) => one.kind === 'CANCEL' && one.at <= later).map((one) => one.key));
  return new Set(
    plan.operations
      .filter((one) => one.kind === 'BOOK' && one.at >= since && one.at <= now.toISOString() && one.visit.source !== null && !ended.has(one.key) &&
        new SalonClock('UTC').moment(one.visit.day, one.visit.minute).toISOString() > later)
      .slice(-count),
  );
}

function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

function seconds(from: number): string {
  return ((Date.now() - from) / 1000).toFixed(0);
}
