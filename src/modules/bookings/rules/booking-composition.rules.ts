import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { normalizeStages } from '../../calendar/rules/stage-layout.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingServiceSnapshot } from '../interfaces/booking-service-snapshot.interface.js';

type Item = BookingWithItems['items'][number];

/** Id of an item the edit adds, until the transaction stores it. */
export const NEW_ITEM_ID_PREFIX = 'new:';

export function isNewItem(item: Pick<Item, 'id'>): boolean {
  return item.id.startsWith(NEW_ITEM_ID_PREFIX);
}

/** A service the edit adds, with the staff member who performs it. */
export interface ComposedAddition {
  service: BookingServiceSnapshot;
  staffId: string;
  staffName: string;
}

/** The services of a booking after an edit adds and removes some (R13). */
export interface BookingComposition {
  /** Kept items, then added ones (ids with NEW_ITEM_ID_PREFIX), in visit order and times. */
  items: Item[];
  removedIds: string[];
  /** The bundle after the edit: null when one of its services was removed. */
  bundleId: string | null;
  /** A bundle fell apart: its kept services go by regular prices. */
  dissolved: boolean;
  /** Items that need prices: the added ones and the kept services of a dissolved bundle. */
  pricedIds: Set<string>;
  /** Kept items added to the bundle before: separate services of a visit without a bundle now. */
  unbundledIds: string[];
}

/** The edit changes the services of the booking. */
export function editsComposition(dto: {
  addItems?: readonly unknown[];
  removeItemIds?: readonly string[];
}): boolean {
  return Boolean(dto.addItems?.length || dto.removeItemIds?.length);
}

/**
 * Who performs an added service: the one named, else the master of the visit (the staff of
 * its last kept item, or of its last item when every one is removed).
 */
export function addedItemStaffId(
  old: BookingWithItems,
  removeItemIds: readonly string[],
  staffId: string | undefined,
): string {
  if (staffId) return staffId;
  const removed = new Set(removeItemIds);
  const kept = old.items.filter((item) => !removed.has(item.id));
  const last = (kept.length > 0 ? kept : old.items).at(-1);
  if (!last)
    throw new AppException(
      ErrorCode.BOOKING_SERVICE_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  return last.staffId;
}

/** A cancelled visit or a no-show has nothing to add or remove. */
export function assertCompositionAllowed(
  old: Pick<BookingWithItems, 'status'>,
): void {
  if (
    old.status === BookingStatus.CANCELLED ||
    old.status === BookingStatus.NO_SHOW
  )
    throw new AppException(
      ErrorCode.BOOKING_COMPOSITION_LOCKED,
      HttpStatus.CONFLICT,
    );
}

/**
 * The services after the edit. Any service may go; at least one must stay. Removing a service
 * of a bundle breaks the bundle: the rest go by regular prices; removing all of them removes it.
 * An added service of a bundle visit is a separate service, the bundle keeps its price. After a
 * removal the stages close up from the visit start (empty stages go); an added service is a new
 * stage after the last one (docs/booking-stages-api.md). A COMPLETED item written off an
 * abonement must be taken back first (the visit back in work), so its abonement gets the visit back.
 */
export function composeBookingItems(
  old: BookingWithItems,
  removeItemIds: readonly string[],
  additions: readonly ComposedAddition[],
): BookingComposition {
  assertCompositionAllowed(old);
  const known = new Map(old.items.map((item) => [item.id, item]));
  for (const id of removeItemIds) {
    const item = known.get(id);
    if (!item)
      throw new AppException(
        ErrorCode.BOOKING_ITEM_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    if (old.status === BookingStatus.COMPLETED && item.abonementCounterId)
      throw new AppException(
        ErrorCode.BOOKING_ITEM_ON_ABONEMENT,
        HttpStatus.CONFLICT,
      );
  }
  const removed = new Set(removeItemIds);
  const kept = old.items
    .filter((item) => !removed.has(item.id))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (kept.length + additions.length === 0)
    throw new AppException(
      ErrorCode.BOOKING_ITEMS_REQUIRED,
      HttpStatus.BAD_REQUEST,
    );
  assertClientShareKept(kept);

  const bundleRemoved = old.items.some(
    (item) => removed.has(item.id) && !item.outsideBundle,
  );
  const dissolved = old.bundleId !== null && bundleRemoved;
  const bundleId = dissolved ? null : old.bundleId;

  const laidOut = removed.size === 0 ? kept : closeUp(kept, old.startAt);
  let cursor = laidOut.reduce(
    (latest, item) => (item.endAt > latest ? item.endAt : latest),
    old.startAt,
  );
  const lastOrder = old.items.reduce(
    (max, item) => Math.max(max, item.sortOrder),
    -1,
  );
  const lastStage = laidOut.reduce((max, item) => Math.max(max, item.stage), -1);
  const added = additions.map((addition, index): Item => {
    const span =
      (addition.service.durationMinutes + addition.service.bufferMinutes) *
      60_000;
    const startAt = cursor;
    const endAt = new Date(startAt.getTime() + span);
    cursor = endAt;
    return newItem(old, addition, {
      id: `${NEW_ITEM_ID_PREFIX}${index}`,
      sortOrder: lastOrder + 1 + index,
      stage: lastStage + 1 + index,
      clientShare: true,
      startAt,
      endAt,
      outsideBundle: bundleId !== null,
    });
  });

  const items = [
    ...laidOut.map((item) =>
      bundleId === null && item.outsideBundle
        ? { ...item, outsideBundle: false }
        : item,
    ),
    ...added,
  ];
  const pricedIds = new Set([
    ...added.map((item) => item.id),
    ...(dissolved
      ? laidOut.filter((item) => !item.outsideBundle).map((item) => item.id)
      : []),
  ]);
  return {
    items,
    removedIds: [...removed],
    bundleId,
    dissolved,
    pricedIds,
    unbundledIds:
      bundleId === null
        ? laidOut.filter((item) => item.outsideBundle).map((item) => item.id)
        : [],
  };
}

/**
 * Stages made dense and laid one after another from the start: the lines of a stage start
 * together and keep their lengths, the next stage starts when the longest one ends.
 */
function closeUp(items: readonly Item[], startAt: Date): Item[] {
  const stages = normalizeStages(items.map((item) => item.stage));
  const stageStarts: number[] = [];
  let cursor = startAt.getTime();
  for (let stage = 0; stage <= Math.max(-1, ...stages); stage += 1) {
    stageStarts.push(cursor);
    cursor = Math.max(
      cursor,
      ...items
        .filter((_, index) => stages[index] === stage)
        .map((item) => cursor + item.endAt.getTime() - item.startAt.getTime()),
    );
  }
  return items.map((item, index) => {
    const start = stageStarts[stages[index]];
    return {
      ...item,
      stage: stages[index],
      startAt: new Date(start),
      endAt: new Date(start + item.endAt.getTime() - item.startAt.getTime()),
    };
  });
}

/** An added item before it is priced: the price layers come from the repricing. */
function newItem(
  old: BookingWithItems,
  addition: ComposedAddition,
  place: Pick<
    Item,
    | 'id'
    | 'sortOrder'
    | 'stage'
    | 'clientShare'
    | 'startAt'
    | 'endAt'
    | 'outsideBundle'
  >,
): Item {
  const zero = new Prisma.Decimal(0);
  return {
    ...place,
    bookingId: old.id,
    locationId: old.locationId,
    serviceId: addition.service.id,
    staffId: addition.staffId,
    staffName: addition.staffName,
    serviceTitle: addition.service.title,
    serviceDuration: addition.service.durationMinutes,
    basePrice: zero,
    staffPrice: zero,
    listPrice: zero,
    discountTotal: zero,
    chargedPrice: zero,
    customPrice: null,
    discountChoice: null,
    discountChoiceRuleId: null,
    abonementChoice: null,
    abonementAccountId: null,
    abonementCounterId: null,
    abonementVisitPrice: null,
  };
}

/**
 * A guest's line stays only next to the client's own line of the same service in its stage: the
 * contact's share goes last (docs/booking-party-api.md).
 */
function assertClientShareKept(
  kept: readonly Pick<Item, 'serviceId' | 'stage' | 'clientShare'>[],
): void {
  const key = (item: Pick<Item, 'serviceId' | 'stage'>) =>
    `${item.stage}:${item.serviceId}`;
  const owned = new Set(
    kept.filter((item) => item.clientShare).map(key),
  );
  if (kept.some((item) => !item.clientShare && !owned.has(key(item))))
    throw new AppException(
      ErrorCode.BOOKING_CLIENT_SHARE_REQUIRED,
      HttpStatus.CONFLICT,
    );
}
