import { HttpStatus } from '@nestjs/common';
import { Prisma, StaffKind } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { personGroup } from '../../calendar/rules/booking-lines.js';
import { stageIntervals } from '../../calendar/rules/stage-layout.js';
import { LineTiming } from '../../calendar/interfaces/line-timing.interface.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingServiceSnapshot } from '../interfaces/booking-service-snapshot.interface.js';

type Item = BookingWithItems['items'][number];

/** Id of an item the edit adds, until the transaction stores it. */
export const NEW_ITEM_ID_PREFIX = 'new:';

export function isNewItem(item: Pick<Item, 'id'>): boolean {
  return item.id.startsWith(NEW_ITEM_ID_PREFIX);
}

/** A service the edit adds, with the staff member who performs it; `durationMinutes` is the chosen length. */
export interface ComposedAddition {
  service: BookingServiceSnapshot;
  staffId: string;
  staffName: string;
  staffKind: StaffKind;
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
  /** Every item of the result: its service and buffer, null for a custom time line (it keeps its interval). */
  timings: Map<string, LineTiming | null>;
}

/**
 * How the lines of a booking are laid (docs/resources-rental-tech.md, 5.1): the timing of every saved item
 * (null for a custom time booking) and the new lengths the edit gives some of them.
 */
export interface CompositionLayout {
  timings: ReadonlyMap<string, LineTiming | null>;
  /** Item id -> the new service length; an item whose length does not change is not here. */
  durations: ReadonlyMap<string, number>;
}

/** The edit changes the services of the booking or the length of a line. */
export function editsComposition(dto: {
  addItems?: readonly unknown[];
  removeItemIds?: readonly string[];
  items?: readonly { durationMinutes?: number }[];
}): boolean {
  return Boolean(
    dto.addItems?.length ||
    dto.removeItemIds?.length ||
    dto.items?.some((patch) => patch.durationMinutes !== undefined),
  );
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
 * A line that gets a new length (docs/resources-rental-tech.md, 5.1) is priced again without its
 * custom price, and the stages after it move by the difference. Ends keep the whole buffer here: the
 * move cuts it by the shift of each line's staff member.
 */
export function composeBookingItems(
  old: BookingWithItems,
  removeItemIds: readonly string[],
  additions: readonly ComposedAddition[],
  layout: CompositionLayout,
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
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => {
      const minutes = layout.durations.get(item.id);
      return minutes === undefined
        ? item
        : { ...item, serviceDuration: minutes, customPrice: null };
    });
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

  const laidOut =
    removed.size === 0 && layout.durations.size === 0
      ? kept
      : closeUp(kept, old.startAt, layout);
  let cursor = laidOut.reduce(
    (latest, item) => (item.endAt > latest ? item.endAt : latest),
    old.startAt,
  );
  const lastOrder = old.items.reduce(
    (max, item) => Math.max(max, item.sortOrder),
    -1,
  );
  const lastStage = laidOut.reduce(
    (max, item) => Math.max(max, item.stage),
    -1,
  );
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
  const timings = new Map<string, LineTiming | null>([
    ...laidOut.map((item): [string, LineTiming | null] => {
      const timing = layout.timings.get(item.id) ?? null;
      return [
        item.id,
        timing && { ...timing, serviceMinutes: item.serviceDuration },
      ];
    }),
    ...added.map((item, index): [string, LineTiming | null] => [
      item.id,
      old.isCustomTime
        ? null
        : {
            serviceMinutes: additions[index].service.durationMinutes,
            bufferMinutes: additions[index].service.bufferMinutes,
          },
    ]),
  ]);
  const pricedIds = new Set([
    ...added.map((item) => item.id),
    ...layout.durations.keys(),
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
    timings,
  };
}

/**
 * Stages made dense and laid one after another from the start: the lines of a stage start
 * together, the next stage starts when the longest one ends. A line takes its service and the
 * whole buffer; a custom time line its stored length, or its new length when the edit gives one.
 */
function closeUp(
  items: readonly Item[],
  startAt: Date,
  layout: CompositionLayout,
): Item[] {
  const intervals = stageIntervals(
    items.map((item) => {
      const timing = layout.timings.get(item.id) ?? null;
      if (timing)
        return {
          stage: item.stage,
          serviceMinutes: item.serviceDuration,
          bufferMinutes: timing.bufferMinutes,
        };
      return {
        stage: item.stage,
        serviceMinutes: layout.durations.has(item.id)
          ? item.serviceDuration
          : (item.endAt.getTime() - item.startAt.getTime()) / 60_000,
        bufferMinutes: 0,
      };
    }),
    startAt,
    null,
  );
  return items.map((item, index) => ({ ...item, ...intervals[index] }));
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
    staffKind: addition.staffKind,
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
  const owned = new Set(
    kept.filter((item) => item.clientShare).map(personGroup),
  );
  if (kept.some((item) => !item.clientShare && !owned.has(personGroup(item))))
    throw new AppException(
      ErrorCode.BOOKING_CLIENT_SHARE_REQUIRED,
      HttpStatus.CONFLICT,
    );
}
