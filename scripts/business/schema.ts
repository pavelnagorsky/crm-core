import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { CANCEL_REASONS, FEMALE_NAMES, HOLIDAYS_BY, MALE_NAMES, SURNAMES } from './defaults.js';

/** What a business is: facts found by the link and what was made up. `salons/<slug>/business.json`. */
const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'сумма строкой: "35.00"');
const time = z.string().regex(/^([01]\d|2[0-4]):[0-5]\d$/, 'время как 10:00');
const monthDay = z.string().regex(/^\d\d-\d\d$/, 'день как 12-25');
const weekday = z.int().min(1).max(7);
const share = z.number().min(0).max(1);
const weight = z.number().min(0);
const text = z.string().trim().min(1);
/** Pairs of a value and its weight. */
const weighted = z.array(z.tuple([z.number(), weight])).min(1);
/** A client of the other gender does not book it. */
const gender = z.enum(['MALE', 'FEMALE']).optional();

const service = z.strictObject({
  key: text, title: text, category: text, description: text, price: money,
  /** Prices of the levels above the default one. */
  levelPrices: z.record(z.string(), money).optional(),
  duration: z.int().min(5).multipleOf(5),
  /** How often it is taken, relative to the others; 0 - only in the price list. */
  weight, gender, image: text.optional(),
});
const bundle = z.strictObject({
  key: text, title: text, category: text, description: text, services: z.array(text).min(2), price: money, weight, gender,
});
const staff = z.strictObject({
  key: text, name: text, roleTitle: text, level: text, description: text,
  /** Categories of services the master does; without it - all of them. */
  categories: z.array(text).min(1).optional(),
  employmentType: text.default('SELF_EMPLOYED'),
  payoutMethod: text.default('CARD'),
  serviceCommissionPercent: money.default('40.00'),
  productCommissionPercent: money.default('10.00'),
  load: share,
  /** Days on and off with a shift of the circle, or fixed weekdays. */
  rota: z.union([
    z.strictObject({ on: z.int().min(1), off: z.int().min(0), offset: z.int().min(0) }),
    z.strictObject({ weekdays: z.array(weekday).min(1) }),
  ]),
});
const product = z.strictObject({
  sku: text, name: text, category: text, description: text, price: money, cost: money,
  box: z.int().min(1), weight, image: text.optional(),
});

/** How people of such a business behave. The defaults fit a salon where people come once in 3-7 weeks. */
const profile = z.strictObject({
  clientsBefore: z.int().min(0),
  newShare: share.default(0.24),
  returnChance: share.default(0.78),
  visitEveryDays: weighted.default([[21, 5], [28, 7], [35, 4], [49, 2]]),
  leadDays: weighted.default([[0, 20], [1, 20], [2, 14], [3, 11], [5, 10], [7, 11], [14, 9], [21, 6], [26, 4]]),
  onlineShare: share.default(0.55),
  sources: z.array(z.tuple([z.string(), weight])).default([
    ['INSTAGRAM', 9], ['YANDEX_MAPS', 6], ['GOOGLE_MAPS', 4], ['DIRECT', 5], ['SEARCH', 3], ['TWO_GIS', 1],
  ]),
  cancelShare: share.default(0.07),
  noShowShare: share.default(0.025),
  productShare: share.default(0.1),
  salesPerWeek: weight.default(3),
  certificatesPerMonth: weight.default(1.7),
  abonementsPerMonth: weight.default(2),
  promoCode: text,
  /** Load of the month, 1 - usual. */
  season: z.record(z.string().regex(/^\d\d$/), z.number()).default({ '01': 0.75, '02': 0.95, '05': 1.05, '07': 0.93, '08': 0.93, '12': 1.12 }),
  femaleShare: share,
  maleNames: z.array(text).default(MALE_NAMES),
  femaleNames: z.array(text).default(FEMALE_NAMES),
  surnames: z.array(text).default(SURNAMES),
  cancelReasons: z.array(text).default(CANCEL_REASONS),
  notes: z.array(text).min(3),
});
const byRating = (least: number) => z.strictObject({ '5': z.array(text).min(least), '4': z.array(text).min(1), '3': z.array(text).min(1) });

const businessSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9-]{3,}$/),
  name: text,
  /** Pictures are names of files in `salons/<slug>/images`. No portraits of real masters next to made-up names. */
  logo: text.optional(),
  cover: text.optional(),
  /** The page the facts were taken from; none - all is made up. */
  source: z.url().optional(),
  /** Parts of this file that were made up, to show the user before filling. */
  invented: z.array(text).min(1),
  location: z.looseObject({
    name: text, timezone: text, countryCode: text, currency: text, businessType: text, city: text, addressLine: text,
    slotIntervalMinutes: z.int(),
  }),
  hours: z.array(z.strictObject({ weekday, open: time, close: time })).min(1),
  /** Days off besides the week: every year. */
  holidays: z.array(z.strictObject({ from: monthDay, to: monthDay, label: text })).default(HOLIDAYS_BY),
  /** The first level is the default one. */
  priceLevels: z.array(text).min(1),
  serviceCategories: z.array(text).min(1),
  services: z.array(service).min(1),
  bundles: z.array(bundle).default([]),
  staff: z.array(staff).min(1),
  suppliers: z.array(z.strictObject({ name: text, productCategories: z.array(text) })),
  productCategories: z.array(text),
  products: z.array(product),
  /** Bodies of `price-rules`; `months` turns into dates of the period counted from the start of the history. */
  promotions: z.array(z.looseObject({
    name: text, services: z.array(text).optional(), months: z.strictObject({ from: z.int(), to: z.int() }).optional(),
  })),
  certificates: z.array(z.looseObject({ name: text, amount: money })).default([]),
  abonements: z.array(z.looseObject({ name: text, price: money, visits: z.int(), service: text, everyDays: z.int() })).default([]),
  bonusProgram: z.looseObject({}),
  profile,
  page: z.looseObject({ slug: text }),
  /** `share` - of completed visits; `{name}` in a text is the master. */
  reviews: z.strictObject({ share, texts: byRating(8), replies: byRating(1) }),
});

export type Business = z.infer<typeof businessSchema>;
export type BusinessStaff = Business['staff'][number];
type BusinessItem = Business['services'][number] | Business['bundles'][number];

/** Whether the master does the service, or every service of the bundle. */
export function canDo(business: Business, master: BusinessStaff, item: BusinessItem): boolean {
  if (!master.categories) return true;
  const parts = 'services' in item ? item.services.map((key) => business.services.find((one) => one.key === key)!) : [item];
  return parts.every((part) => master.categories!.includes(part.category));
}

/** Reads the description of a salon. Every mistake is told at once: the file is written by hand or by an AI. */
export function readBusiness(folder: URL): Business {
  const parsed = businessSchema.safeParse(JSON.parse(readFileSync(new URL('business.json', folder), 'utf8')));
  if (!parsed.success) throw new Error(`Ошибки в business.json:\n${z.prettifyError(parsed.error)}`);
  const mistakes = brokenLinksOf(parsed.data, folder);
  if (mistakes.length) throw new Error(`Ошибки в business.json:\n${mistakes.join('\n')}`);
  return parsed.data;
}

function brokenLinksOf(business: Business, folder: URL): string[] {
  const mistakes: string[] = [];
  const known = (list: readonly string[], value: string, where: string) => {
    if (!list.includes(value)) mistakes.push(`${where}: нет «${value}»`);
  };
  const unique = (list: readonly string[], what: string) => {
    for (const one of new Set(list.filter((value, index) => list.indexOf(value) !== index))) mistakes.push(`${what}: повторяется «${one}»`);
  };
  const serviceKeys = business.services.map((one) => one.key);
  const items = [...business.services, ...business.bundles];
  unique(items.map((one) => one.key), 'ключи услуг');
  unique(items.map((one) => one.title), 'названия услуг');
  unique(business.staff.map((one) => one.key), 'ключи мастеров');
  unique(business.staff.map((one) => one.name), 'имена мастеров');
  unique(business.products.map((one) => one.sku), 'артикулы');
  for (const one of items) known(business.serviceCategories, one.category, one.title);
  for (const one of business.services) for (const level of Object.keys(one.levelPrices ?? {})) known(business.priceLevels, level, one.title);
  for (const one of business.bundles) for (const key of one.services) known(serviceKeys, key, one.title);
  for (const one of business.staff) {
    known(business.priceLevels, one.level, one.name);
    for (const category of one.categories ?? []) known(business.serviceCategories, category, one.name);
  }
  for (const one of business.products) {
    known(business.productCategories, one.category, one.name);
    if (!business.suppliers.some((supplier) => supplier.productCategories.includes(one.category))) mistakes.push(`${one.name}: никто не поставляет «${one.category}»`);
  }
  for (const one of business.promotions) for (const key of one.services ?? []) known(serviceKeys, key, one.name);
  for (const one of business.abonements) known(serviceKeys, one.service, one.name);
  if (!business.promotions.some((one) => one.promoCode === business.profile.promoCode)) mistakes.push('profile.promoCode: нет акции с таким промокодом');
  if (!mistakes.length)
    for (const one of items) if (!business.staff.some((master) => canDo(business, master, one))) mistakes.push(`${one.title}: никто не делает`);
  for (const image of [business.logo, business.cover, ...business.services.map((one) => one.image), ...business.products.map((one) => one.image)])
    if (image && !existsSync(new URL(`images/${image}`, folder))) mistakes.push(`нет файла images/${image}`);
  return mistakes;
}
