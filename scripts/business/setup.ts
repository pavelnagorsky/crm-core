import { readFileSync } from 'node:fs';
import { ApiError, type Api } from './api.js';
import { addMonths, clockText, monthEnd, monthOf, SalonClock } from './lib/calendar.js';
import { type Business, canDo } from './schema.js';
import type { Plan } from './types.js';

/** Ids of everything the operations name by keys. */
export interface Directory {
  brandId: string;
  locationId: string;
  items: Map<string, string>;
  staff: Map<string, string>;
  products: Map<string, string>;
  suppliers: Map<string, string>;
  certificates: Map<string, string>;
  abonements: Map<string, string>;
  pageId: string;
}

const DAY = 86_400_000;
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
type Named = { id: string; name?: string; title?: string };
/** A list comes bare or as a page. Anything else is a mistake of the script: taken for "empty" it would create twins. */
export function rowsOf<T = any>(answer: any): T[] {
  const rows = Array.isArray(answer) ? answer : answer?.items;
  if (!Array.isArray(rows)) throw new Error(`Не список: ${JSON.stringify(answer).slice(0, 200)}`);
  return rows;
}
const byName = (rows: Named[], name: string) => rows.find((row) => (row.name ?? row.title) === name);

export async function findBrand(owner: Api, business: Business): Promise<{ brandId: string; locationId: string } | null> {
  const brand = byName(rowsOf(await owner.get('/brands', { search: business.name })), business.name);
  if (!brand) return null;
  const [location] = rowsOf<Named>(await owner.get(`/brands/${brand.id}/locations`));
  return { brandId: brand.id, locationId: location.id };
}

/**
 * The salon without its history: whatever is missing is created, whatever is there stays as people left it. Everything
 * is found by its name, so the script may go on from any computer.
 */
export async function setUp(owner: Api, admin: Api, business: Business, hasHistory: boolean): Promise<Directory> {
  const found = await findBrand(owner, business);
  if (!found) await owner.post('/brands', { name: business.name, location: business.location });
  const { brandId, locationId } = found ?? (await findBrand(owner, business))!;
  const B = `/brands/${brandId}`;
  const L = `/locations/${locationId}`;
  /** Creates what is missing by name; answers the ids by the keys. */
  const ensure = async <T>(
    path: string, list: readonly T[], nameOf: (one: T) => string, bodyOf: (one: T) => unknown, keyOf = nameOf,
  ): Promise<Map<string, string>> => {
    const present = rowsOf<Named>(await owner.get(path));
    const ids = new Map<string, string>();
    for (const one of list) ids.set(keyOf(one), byName(present, nameOf(one))?.id ?? (await owner.post(path, bodyOf(one))).id);
    return ids;
  };

  /** Uploads a picture of the salon; answers the id of the file. */
  const upload = async (image?: string): Promise<string | undefined> => {
    if (!image) return undefined;
    const content = new Uint8Array(readFileSync(new URL(`salons/${business.slug}/images/${image}`, import.meta.url)));
    return (await owner.upload(`${B}/files`, image, content, IMAGE_TYPES[image.split('.').pop()!])).id;
  };

  const { accessEndsAt } = await admin.get(`/admin/billing/subscriptions/${brandId}`);
  if (!accessEndsAt || Date.parse(accessEndsAt) < Date.now() + 180 * DAY)
    await admin.post(`/admin/billing/subscriptions/${brandId}/prolong`, {
      knownAccessEndsAt: accessEndsAt,
      until: new Date(Date.now() + 365 * DAY).toISOString().slice(0, 10),
      reason: 'Демо-салон',
    });
  // Later these belong to people.
  if (!hasHistory) {
    const logoFileId = await upload(business.logo);
    if (logoFileId) await owner.put(B, { logoFileId });
    await muteNotices(owner, L);
    await removeStarters(owner, L, business);
    await owner.put(`${L}/hours`, { week: business.hours });
  }

  const levels = await ensure(`${L}/price-levels`, business.priceLevels, (name) => name, (name) => ({ name }));
  const defaultLevel = levels.get(business.priceLevels[0])!;
  if (!hasHistory) await owner.patch(`${L}/price-levels/${defaultLevel}`, { isDefault: true });

  const categories = await ensure(`${L}/service-categories`, business.serviceCategories, (name) => name, (name) => ({
    name, sortOrder: business.serviceCategories.indexOf(name),
  }));
  /** The booking page shows services in the order of the file, category by category. */
  const orderOf = (one: { category: string }, index: number) => business.serviceCategories.indexOf(one.category) * 100 + index;
  const catalog = rowsOf(await owner.get(`${L}/service-catalog`, { pageSize: 100 }));
  const items = new Map<string, string>();
  for (const [index, service] of business.services.entries()) {
    let id = byName(catalog, service.title)?.id;
    if (!id) {
      ({ id } = await owner.post(`${L}/services`, {
        performerKind: 'PERSON', durationMode: 'FIXED', status: 'ACTIVE', bufferMinutes: 0,
        title: service.title, description: service.description, categoryId: categories.get(service.category),
        sortOrder: orderOf(service, index),
        price: service.price, durationMinutes: service.duration, imageFileId: await upload(service.image),
      }));
      if (service.levelPrices)
        await owner.put(`${L}/services/${id}/level-prices`, {
          items: Object.entries(service.levelPrices).map(([level, price]) => ({ levelId: levels.get(level), price })),
        });
    }
    items.set(service.key, id!);
  }
  for (const [index, bundle] of business.bundles.entries()) {
    const id =
      byName(catalog, bundle.title)?.id ??
      (await owner.post(`${L}/service-bundles`, {
        title: bundle.title, description: bundle.description, categoryId: categories.get(bundle.category),
        sortOrder: orderOf(bundle, index),
        executionMode: 'SEQUENTIAL', pricingMode: 'FIXED', fixedPrice: bundle.price, status: 'ACTIVE',
        items: bundle.services.map((key, sortOrder) => ({ serviceId: items.get(key), sortOrder })),
      })).id;
    items.set(bundle.key, id);
  }

  const team = rowsOf<Named>(await owner.get(`${L}/staff/directory`, { kind: 'PERSON' }));
  const staff = new Map<string, string>();
  for (const master of business.staff) {
    let id = byName(team, master.name)?.id;
    if (!id) {
      ({ ids: [id] } = await owner.post<{ ids: string[] }>(`${L}/staff`, {
        kind: 'PERSON', name: master.name, roleTitle: master.roleTitle, description: master.description,
        serviceIds: business.services.filter((service) => canDo(business, master, service)).map((service) => items.get(service.key)), priceLevelId: levels.get(master.level),
        onlineBooking: true, employmentType: master.employmentType, payoutMethod: master.payoutMethod,
      }));
    }
    staff.set(master.key, id!);
  }

  const productCategories = await ensure(`${B}/product-categories`, business.productCategories, (name) => name, (name) => ({ name }));
  const present = await owner.all(`${B}/products`);
  const products = new Map<string, string>();
  for (const product of business.products) {
    let id = present.find((one) => one.sku === product.sku)?.id;
    if (!id) {
      ({ id } = await owner.post(`${B}/products`, {
        name: product.name, sku: product.sku, description: product.description, unit: 'PIECE', isForSale: true,
        categoryId: productCategories.get(product.category), imageFileId: await upload(product.image),
      }));
      await owner.put(`${L}/products/${id}`, { retailPrice: product.price, status: 'ACTIVE', trackInventory: true, reorderLevel: '4' });
    }
    products.set(product.sku, id);
  }
  const suppliers = await ensure(`${B}/suppliers`, business.suppliers, (one) => one.name, (one) => ({ name: one.name }));

  const certificates = await ensure(`${B}/certificate-templates`, business.certificates, (one) => one.name, (one) => one);
  const abonements = await ensure(
    `${B}/abonement-templates`, business.abonements, (one) => one.name,
    ({ service, everyDays: _everyDays, ...one }) => ({
      ...one, priceLevelIds: [...levels.values()],
      lines: [{ title: business.services.find((s) => s.key === service)!.title, serviceIds: [items.get(service)] }],
    }),
  );
  const pages = rowsOf(await owner.get(`${L}/booking-pages`));
  const { paletteId, headline, caption, ...page } = business.page;
  // The draft of a new salon may already have our address: it is still not our page.
  let pageId = pages.find((one) => one.slug === business.page.slug && one.status !== 'DRAFT')?.id;
  if (!pageId) {
    const body = {
      ...page, html: '', coverFileId: (await upload(business.cover)) ?? null,
      form: { paletteId, customPalette: null, headline, caption, showStaff: true, showResources: false, showBranding: true },
    };
    const draft = pages.find((one) => one.status === 'DRAFT');
    pageId = (draft ? await owner.put(`${L}/booking-pages/${draft.id}`, body) : await owner.post(`${L}/booking-pages`, body)).id ?? draft?.id;
  }
  return { brandId, locationId, items, staff, products, suppliers, certificates, abonements, pageId };
}

/** A new salon comes with sample categories, inactive sample services, some under our own names, and a card of its owner. */
async function removeStarters(owner: Api, L: string, business: Business): Promise<void> {
  const catalog = rowsOf(await owner.get(`${L}/service-catalog`, { pageSize: 100 }));
  for (const one of catalog) if (one.kind === 'SERVICE' && one.status === 'INACTIVE') await owner.delete(`${L}/services/${one.id}`);
  for (const one of rowsOf<Named>(await owner.get(`${L}/service-categories`))) if (!business.serviceCategories.includes(one.name!)) await owner.delete(`${L}/service-categories/${one.id}`);
  const team = rowsOf<Named>(await owner.get(`${L}/staff/directory`, { kind: 'PERSON' }));
  for (const one of team) if (!byName(business.staff.map(({ key, name }) => ({ id: key, name })), one.name!)) await owner.delete(`${L}/staff/${one.id}`);
}

/** What depends on the start of the history: days off, shifts, pay of the masters, bonuses. */
export async function setUpHistory(owner: Api, business: Business, plan: Plan, directory: Directory, isFirst: boolean): Promise<void> {
  const L = `/locations/${directory.locationId}`;
  const clock = new SalonClock(business.location.timezone);
  const { overrides } = await owner.get(`${L}/hours`);
  // Special hours are taken from today on; the past holidays show as days without shifts.
  const today = clock.dayOf(new Date());
  for (const year of new Set([plan.from.slice(0, 4), plan.to.slice(0, 4)]))
    for (const { from, to, label } of business.holidays) {
      const dateFrom = `${year}-${from}`;
      if (dateFrom < today || overrides.some((one: any) => one.dateFrom === dateFrom)) continue;
      await owner.post(`${L}/hours/overrides`, { dateFrom, dateTo: `${year}-${to}`, label, days: [] });
    }
  if (isFirst) {
    for (const master of business.staff)
      await owner.put(`${L}/staff/${directory.staff.get(master.key)}/compensation`, {
        effectiveFrom: plan.from, salaryMode: 'ADDITIVE',
        serviceCommissionPercent: master.serviceCommissionPercent, productCommissionPercent: master.productCommissionPercent,
      }).catch((error: unknown) => {
        // Set before a break.
        if (!(error instanceof ApiError && error.code === 'COMPENSATION_PLAN_EFFECTIVE_FROM_INVALID')) throw error;
      });
    await owner.put(`/brands/${directory.brandId}/loyalty/bonus-program`, { ...business.bonusProgram, countPurchasesFrom: plan.from });
  }
  // Whole months; a month that has shifts already belongs to people.
  const last = plan.shifts[plan.shifts.length - 1].date;
  for (const [key, staffId] of directory.staff)
    for (let month = monthOf(plan.from); month <= monthOf(last); month = addMonths(month, 1)) {
      const range = { from: `${month}-01`, to: monthEnd(month) };
      const { shifts: known } = await owner.get(`${L}/staff/${staffId}/shifts`, range);
      if (known.length) continue;
      await owner.put(`${L}/staff-shifts`, {
        ...range, staffIds: [staffId],
        shifts: plan.shifts
          .filter((shift) => shift.staff === key && monthOf(shift.date) === month)
          .map((shift) => ({ date: shift.date, startTime: clockText(shift.open), endTime: clockText(shift.close) })),
      });
    }
}

/** Promotions start with the history: their reports count from the day they were created. */
export async function setUpPromotions(owner: Api, business: Business, plan: Plan, directory: Directory, runId: string): Promise<void> {
  const path = `/locations/${directory.locationId}/price-rules`;
  const present = (await Promise.all(['PROMOTION', 'SURCHARGE'].map((kind) => owner.get(path, { kind })))).flatMap(rowsOf<Named>);
  for (const { months, services, ...rule } of business.promotions) {
    if (byName(present, rule.name)) continue;
    await owner.post(
      path,
      {
        ...rule,
        ...(months && {
          visitFrom: `${addMonths(monthOf(plan.from), months.from)}-01`,
          visitTo: monthEnd(addMonths(monthOf(plan.from), months.to)),
        }),
        ...(Array.isArray(services) && { targets: services.map((key: string) => ({ type: 'SERVICE', id: directory.items.get(key) })) }),
      },
      { at: new Date(Date.parse(plan.operations[0].at) - 60_000).toISOString(), runId },
    );
  }
}

/** Online bookings of the past are taken only for a published page. */
export async function publishPage(owner: Api, directory: Directory): Promise<void> {
  await owner.patch(`/locations/${directory.locationId}/booking-pages/${directory.pageId}/status`, { status: 'PUBLISHED' }).catch((error: unknown) => {
    // Published before a break.
    if (!(error instanceof ApiError && error.code === 'BOOKING_CHANNEL_STATUS_ALREADY_SET')) throw error;
  });
}

/** Hints of the first steps are not for a salon that has worked for half a year. */
export async function dismissHints(owner: Api, directory: Directory): Promise<void> {
  const { recommendations } = await owner.get(`/locations/${directory.locationId}/setup`);
  for (const one of recommendations)
    if (one.status === 'OPEN') await owner.post(`/locations/${directory.locationId}/setup/dismissals/${one.key}`);
}

async function muteNotices(owner: Api, L: string): Promise<void> {
  const { topics } = await owner.get(`${L}/staff-notification-settings`);
  await owner.put(`${L}/staff-notification-settings`, {
    tomorrowSchedule: false, daySummary: false, weekSummary: false,
    topics: topics.map(({ topic, email }: any) => ({ topic, inApp: false, email: email === null ? null : false })),
  });
}
