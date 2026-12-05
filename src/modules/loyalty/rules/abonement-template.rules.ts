import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  ABONEMENT_FREEZE_MAX_DAYS,
  ABONEMENT_FREEZE_MAX_TIMES,
  ABONEMENT_MAX_LINES,
  ABONEMENT_MAX_VISITS,
  ABONEMENT_START_WITHIN_MAX_DAYS,
  ABONEMENT_TEMPLATE_MAX_PRICE,
  ABONEMENT_TEMPLATE_MIN_PRICE,
  CERTIFICATE_VALIDITY_MAX_DAYS,
  CERTIFICATE_VALIDITY_MAX_MONTHS,
} from '../constants/loyalty.constants.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementCompositionPlan } from '../interfaces/abonement-composition-plan.interface.js';
import { AbonementSaleCounter } from '../interfaces/abonement-sale-counter.interface.js';
import { AbonementTemplateData } from '../interfaces/abonement-template-data.interface.js';
import { AbonementTemplateInput } from '../interfaces/abonement-template-input.interface.js';
import { AbonementTemplateLineData } from '../interfaces/abonement-template-line-data.interface.js';
import { AbonementTemplateWithComposition } from '../interfaces/abonement-template-with-composition.interface.js';
import { abonementVisitPrices } from './abonement-ledger.rules.js';

type TemplateLine = AbonementTemplateWithComposition['lines'][number];
type LineService = TemplateLine['services'][number]['service'];

const MIN_PRICE = new Prisma.Decimal(ABONEMENT_TEMPLATE_MIN_PRICE);
const MAX_PRICE = new Prisma.Decimal(ABONEMENT_TEMPLATE_MAX_PRICE);

function invalid(field: string, error: string): never {
  throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
    { field, error },
  ]);
}

function requiredText(value: string, field: string): string {
  const text = value.trim();
  if (!text) invalid(field, `${field} must not be empty`);
  if (text.length > 100)
    invalid(field, `${field} must be at most 100 characters`);
  return text;
}

function intInRange(
  value: number | null | undefined,
  field: string,
  min: number,
  max: number,
): number {
  if (value === null || value === undefined || !Number.isInteger(value))
    invalid(field, `${field} is required`);
  if (value < min || value > max)
    invalid(field, `${field} must be within ${min}-${max}`);
  return value;
}

/**
 * Checks a template (docs/loyalty-stage3-api.md, section 2) and drops the fields of the other
 * mode. Throws 400 VALIDATION_ERROR with `[{ field, error }]`. Whether services and levels belong
 * to the brand, and the levels to the composition, is the service's check.
 */
export function abonementTemplateData(
  input: AbonementTemplateInput,
): AbonementTemplateData {
  const name = requiredText(input.name, 'name');
  const price = new Prisma.Decimal(input.price);
  if (price.lt(MIN_PRICE) || price.gt(MAX_PRICE))
    invalid(
      'price',
      `price must be within ${ABONEMENT_TEMPLATE_MIN_PRICE}-${ABONEMENT_TEMPLATE_MAX_PRICE}`,
    );
  const shared = input.counterMode === AbonementCounterMode.SHARED;
  if (shared && input.lines.length !== 1)
    invalid('lines', 'SHARED takes exactly one line');
  if (
    !shared &&
    (input.lines.length < 1 || input.lines.length > ABONEMENT_MAX_LINES)
  )
    invalid('lines', `PER_SERVICE takes 1-${ABONEMENT_MAX_LINES} lines`);
  const visits = shared
    ? intInRange(input.visits, 'visits', 1, ABONEMENT_MAX_VISITS)
    : null;
  const seenServices = new Set<string>();
  const seenLines = new Set<string>();
  const lines: AbonementTemplateLineData[] = input.lines.map((line) => {
    if (line.id) {
      if (seenLines.has(line.id))
        invalid('lines.id', 'lines.id must be distinct');
      seenLines.add(line.id);
    }
    const serviceIds = [...new Set(line.serviceIds)];
    if (!serviceIds.length)
      invalid('lines.serviceIds', 'every line takes at least one service');
    for (const serviceId of serviceIds) {
      if (seenServices.has(serviceId))
        invalid('lines.serviceIds', 'a service goes in one line only');
      seenServices.add(serviceId);
    }
    return {
      id: line.id ?? null,
      title: shared ? name : requiredText(line.title, 'lines.title'),
      visits: shared
        ? null
        : intInRange(line.visits, 'lines.visits', 1, ABONEMENT_MAX_VISITS),
      serviceIds,
    };
  });
  const validityValue = intInRange(
    input.validityValue,
    'validityValue',
    1,
    input.validityUnit === ValidityUnit.DAY
      ? CERTIFICATE_VALIDITY_MAX_DAYS
      : CERTIFICATE_VALIDITY_MAX_MONTHS,
  );
  const startWithinDays =
    input.startMode === AbonementStartMode.ON_FIRST_VISIT
      ? intInRange(
          input.startWithinDays,
          'startWithinDays',
          1,
          ABONEMENT_START_WITHIN_MAX_DAYS,
        )
      : null;
  const freezeMaxTimes = intInRange(
    input.freezeMaxTimes,
    'freezeMaxTimes',
    0,
    ABONEMENT_FREEZE_MAX_TIMES,
  );
  const freezeMaxDays =
    freezeMaxTimes === 0
      ? intInRange(input.freezeMaxDays, 'freezeMaxDays', 0, 0)
      : intInRange(
          input.freezeMaxDays,
          'freezeMaxDays',
          1,
          ABONEMENT_FREEZE_MAX_DAYS,
        );
  return {
    name,
    price,
    counterMode: input.counterMode,
    visits,
    lines,
    priceLevelIds: [...new Set(input.priceLevelIds)],
    validityValue,
    validityUnit: input.validityUnit,
    startMode: input.startMode,
    startWithinDays,
    freezeMaxTimes,
    freezeMaxDays,
    onSale: input.onSale,
  };
}

/**
 * The composition change of a save (docs/loyalty-stage3-api.md, «Состав»). Rows the save takes
 * out are marked `removedAt` when sales had them, otherwise deleted: a line with sold counters
 * (`soldLineIds`), a service or a level of a template that has sales (`hasSales`). A row that
 * comes back is saved active again. A SHARED line without an id keeps the existing line. 400
 * VALIDATION_ERROR for a line id of another template.
 */
export function planComposition(
  existing: AbonementTemplateWithComposition | null,
  data: AbonementTemplateData,
  soldLineIds: ReadonlySet<string>,
  hasSales: boolean,
): AbonementCompositionPlan {
  const existingLines = new Map(
    (existing?.lines ?? []).map((line) => [line.id, line]),
  );
  const sharedLine =
    data.counterMode === AbonementCounterMode.SHARED
      ? (existing?.lines.find((line) => !line.removedAt) ?? null)
      : null;
  const plan: AbonementCompositionPlan = {
    lines: [],
    removedServices: [],
    removedLines: [],
    levelIds: data.priceLevelIds,
    removedLevels: [],
  };
  const savedLineIds = new Set<string>();
  data.lines.forEach((line, index) => {
    const id = line.id ?? sharedLine?.id ?? null;
    if (id && !existingLines.has(id))
      invalid('lines.id', 'lines.id must be a line of this template');
    if (id) savedLineIds.add(id);
    plan.lines.push({
      id,
      title: line.title,
      visits: line.visits,
      sortOrder: index,
      serviceIds: line.serviceIds,
    });
    if (!id) return;
    const wanted = new Set(line.serviceIds);
    for (const row of existingLines.get(id)!.services)
      if (!row.removedAt && !wanted.has(row.serviceId))
        plan.removedServices.push({
          lineId: id,
          serviceId: row.serviceId,
          mark: hasSales,
        });
  });
  for (const line of existing?.lines ?? [])
    if (!line.removedAt && !savedLineIds.has(line.id))
      plan.removedLines.push({ id: line.id, mark: soldLineIds.has(line.id) });
  const wantedLevels = new Set(data.priceLevelIds);
  for (const level of existing?.levels ?? [])
    if (!level.removedAt && !wantedLevels.has(level.priceLevelId))
      plan.removedLevels.push({
        priceLevelId: level.priceLevelId,
        mark: hasSales,
      });
  return plan;
}

/** Whether a save keeps something it takes out for sold abonements (the impact warning). */
export function compositionMarks(plan: AbonementCompositionPlan): {
  servicesOrLevels: boolean;
  lineIds: string[];
} {
  return {
    servicesOrLevels:
      plan.removedServices.some((row) => row.mark) ||
      plan.removedLevels.some((row) => row.mark),
    lineIds: plan.removedLines.filter((row) => row.mark).map((row) => row.id),
  };
}

/**
 * Levels must come from the locations of the composition, and each such location that has
 * levels needs one. A location without levels works for all its staff:
 * 400 ABONEMENT_LEVEL_OUTSIDE_COMPOSITION { priceLevelId }, 400 ABONEMENT_LEVEL_MISSING { locationId }.
 */
export function assertCompositionLevels(
  serviceLocationIds: ReadonlySet<string>,
  levels: readonly { id: string; locationId: string }[],
  locationsWithLevels: ReadonlySet<string>,
): void {
  const outside = levels.find(
    (level) => !serviceLocationIds.has(level.locationId),
  );
  if (outside)
    throw new AppException(
      ErrorCode.ABONEMENT_LEVEL_OUTSIDE_COMPOSITION,
      HttpStatus.BAD_REQUEST,
      { priceLevelId: outside.id },
    );
  const covered = new Set(levels.map((level) => level.locationId));
  const missing = [...serviceLocationIds].find(
    (id) => locationsWithLevels.has(id) && !covered.has(id),
  );
  if (missing)
    throw new AppException(
      ErrorCode.ABONEMENT_LEVEL_MISSING,
      HttpStatus.BAD_REQUEST,
      {
        locationId: missing,
      },
    );
}

export function activeLines(
  template: AbonementTemplateWithComposition,
): TemplateLine[] {
  return template.lines.filter((line) => !line.removedAt);
}

export function activeLineServices(line: TemplateLine): LineService[] {
  return line.services
    .filter((row) => !row.removedAt)
    .map((row) => row.service)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
}

/** SHARED: the template visits; PER_SERVICE: the sum of the active lines. */
export function templateVisits(
  template: AbonementTemplateWithComposition,
): number {
  if (template.counterMode === AbonementCounterMode.SHARED)
    return template.visits ?? 0;
  return activeLines(template).reduce(
    (sum, line) => sum + (line.visits ?? 0),
    0,
  );
}

/**
 * The counters a sale copies, with their visit prices: the regular price of a line is the base
 * price of its first service at the sale location, else of its first service (docs/loyalty-stage3-api.md,
 * «Цена визита»).
 */
export function templateSaleCounters(
  template: AbonementTemplateWithComposition,
  saleLocationId: string | null,
): AbonementSaleCounter[] {
  const lines = activeLines(template);
  const shared = template.counterMode === AbonementCounterMode.SHARED;
  const visitsOf = (line: TemplateLine) =>
    shared ? template.visits! : line.visits!;
  const prices = abonementVisitPrices(
    template.price,
    template.counterMode,
    lines.map((line) => {
      const services = activeLineServices(line);
      const service =
        services.find((item) => item.locationId === saleLocationId) ??
        services[0];
      return {
        visits: visitsOf(line),
        regularPrice: service
          ? new Prisma.Decimal(service.price)
          : new Prisma.Decimal(0),
      };
    }),
  );
  return lines.map((line, index) => ({
    templateLineId: line.id,
    title: shared ? template.name : line.title,
    visits: visitsOf(line),
    visitPrice: prices[index],
  }));
}

/** Title as the «Подберём по названию» match compares it: no case, no edge spaces. */
export function matchTitle(title: string): string {
  return title.trim().toLocaleLowerCase('ru');
}
