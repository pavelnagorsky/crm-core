import { HttpStatus } from '@nestjs/common';
import { Prisma, StaffKind } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { personGroup } from '../../calendar/rules/booking-lines.js';
import { stageIntervals } from '../../calendar/rules/stage-layout.js';
import { LineTiming } from '../../calendar/interfaces/line-timing.interface.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingComposition } from '../interfaces/booking-composition.interface.js';
import { ComposedAddition } from '../interfaces/composed-addition.interface.js';
import { CompositionLayout } from '../interfaces/composition-layout.interface.js';

type Item = BookingWithItems['items'][number];

/** Id of an item the edit adds, until the transaction stores it. */
export const NEW_ITEM_ID_PREFIX = 'new:';

export function isNewItem(item: Pick<Item, 'id'>): boolean {
  return item.id.startsWith(NEW_ITEM_ID_PREFIX);
}

/** The edit changes the services of the booking, the length of a line or its guests. */
export function editsComposition(dto: {
  addItems?: readonly unknown[];
  removeItemIds?: readonly string[];
  items?: readonly { durationMinutes?: number; people?: number }[];
}): boolean {
  return Boolean(
    dto.addItems?.length ||
    dto.removeItemIds?.length ||
    dto.items?.some(
      (patch) =>
        patch.durationMinutes !== undefined || patch.people !== undefined,
    ),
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
 * stage after the last one (docs/booking-stages-api.md), or joins a saved stage and starts with
 * it (another table at the same time; a place of a resource is the contact's, another line of a
 * person's service in the stage is a guest). A COMPLETED item written off an abonement must be
 * taken back first (the visit back in work), so its abonement gets the visit back. A line that
 * gets a new length or guests (docs/resources-rental-tech.md, 5.1) is priced again without its
 * custom price, and after a new length the stages after it move by the difference. Ends keep the
 * whole buffer here: the move cuts it by the shift of each line's staff member.
 */
export function composeBookingItems(
  old: BookingWithItems,
  removeItemIds: readonly string[],
  additions: readonly ComposedAddition[],
  layout: CompositionLayout,
): BookingComposition {
  assertCompositionAllowed(old);
  assertRemovable(old, removeItemIds);
  const removed = new Set(removeItemIds);
  const kept = keptItems(old, removed, layout);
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
  const lastOrder = old.items.reduce(
    (max, item) => Math.max(max, item.sortOrder),
    -1,
  );
  const place = (index: number) => ({
    id: `${NEW_ITEM_ID_PREFIX}${index}`,
    sortOrder: lastOrder + 1 + index,
    outsideBundle: bundleId !== null,
  });

  const joined = joinedAdditions(old, kept, additions, place);
  const timingsById = new Map<string, LineTiming | null>([
    ...layout.timings,
    ...additions.map((addition, index): [string, LineTiming | null] => [
      `${NEW_ITEM_ID_PREFIX}${index}`,
      additionTiming(old, addition),
    ]),
  ]);
  const laidOut =
    removed.size === 0 && layout.durations.size === 0 && joined.length === 0
      ? kept
      : closeUp([...kept, ...joined], old.startAt, {
          ...layout,
          timings: timingsById,
        });
  const added = [
    ...laidOut.filter(isNewItem),
    ...appendedAdditions(old, laidOut, additions, place),
  ];
  const keptOut = laidOut.filter((item) => !isNewItem(item));

  return {
    items: [
      ...keptOut.map((item) =>
        bundleId === null && item.outsideBundle
          ? { ...item, outsideBundle: false }
          : item,
      ),
      ...added.sort((a, b) => a.sortOrder - b.sortOrder),
    ],
    removedIds: [...removed],
    bundleId,
    dissolved,
    pricedIds: pricedItemIds(added, keptOut, layout, dissolved),
    unbundledIds:
      bundleId === null
        ? keptOut.filter((item) => item.outsideBundle).map((item) => item.id)
        : [],
    timings: compositionTimings(keptOut, added, layout, timingsById),
  };
}

/** Where an added line goes before it is laid out: its id, order and bundle flag. */
type AdditionPlace = (
  index: number,
) => Pick<Item, 'id' | 'sortOrder' | 'outsideBundle'>;

/** 404 for an unknown item; a COMPLETED item written off an abonement must be taken back first. */
function assertRemovable(
  old: BookingWithItems,
  removeItemIds: readonly string[],
): void {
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
}

/** The items that stay, in order; one with a new length or guests loses its custom price. */
function keptItems(
  old: BookingWithItems,
  removed: ReadonlySet<string>,
  layout: CompositionLayout,
): Item[] {
  return old.items
    .filter((item) => !removed.has(item.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => {
      const minutes = layout.durations.get(item.id);
      const people = layout.people.get(item.id);
      if (minutes === undefined && people === undefined) return item;
      return {
        ...item,
        ...(minutes !== undefined && { serviceDuration: minutes }),
        ...(people !== undefined && { people }),
        customPrice: null,
      };
    });
}

function additionTiming(
  old: BookingWithItems,
  addition: ComposedAddition,
): LineTiming | null {
  return old.isCustomTime
    ? null
    : {
        serviceMinutes: addition.service.durationMinutes,
        bufferMinutes: addition.service.bufferMinutes,
      };
}

function additionSpanMs(addition: ComposedAddition): number {
  return (
    (addition.service.durationMinutes + addition.service.bufferMinutes) * 60_000
  );
}

/**
 * Lines joining a saved stage, laid out with it: a longer one moves the stages after it. A place of a resource is the
 * contact's; another line of a person's service in the stage is a guest.
 */
function joinedAdditions(
  old: BookingWithItems,
  kept: readonly Item[],
  additions: readonly ComposedAddition[],
  place: AdditionPlace,
): Item[] {
  return additions.flatMap((addition, index): Item[] => {
    if (addition.stage === null) return [];
    const stage = addition.stage;
    if (!kept.some((item) => item.stage === stage))
      throw new AppException(
        ErrorCode.BOOKING_STAGES_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    return [
      newItem(old, addition, {
        ...place(index),
        stage,
        clientShare:
          addition.staffKind === StaffKind.RESOURCE ||
          !kept.some(
            (item) =>
              item.clientShare &&
              personGroup(item) ===
                personGroup({ serviceId: addition.service.id, stage }),
          ),
        startAt: old.startAt,
        endAt: new Date(old.startAt.getTime() + additionSpanMs(addition)),
      }),
    ];
  });
}

/** Lines without a stage: new stages one after another from the end of the visit. */
function appendedAdditions(
  old: BookingWithItems,
  laidOut: readonly Item[],
  additions: readonly ComposedAddition[],
  place: AdditionPlace,
): Item[] {
  let cursor = laidOut.reduce(
    (latest, item) => (item.endAt > latest ? item.endAt : latest),
    old.startAt,
  );
  let nextStage =
    laidOut.reduce((max, item) => Math.max(max, item.stage), -1) + 1;
  return additions.flatMap((addition, index): Item[] => {
    if (addition.stage !== null) return [];
    const startAt = cursor;
    const endAt = new Date(startAt.getTime() + additionSpanMs(addition));
    cursor = endAt;
    return [
      newItem(old, addition, {
        ...place(index),
        stage: nextStage++,
        clientShare: true,
        startAt,
        endAt,
      }),
    ];
  });
}

/** The timing of every item of the result: a kept one with its new length, an added one as laid out. */
function compositionTimings(
  keptOut: readonly Item[],
  added: readonly Item[],
  layout: CompositionLayout,
  timingsById: ReadonlyMap<string, LineTiming | null>,
): Map<string, LineTiming | null> {
  return new Map<string, LineTiming | null>([
    ...keptOut.map((item): [string, LineTiming | null] => {
      const timing = layout.timings.get(item.id) ?? null;
      return [
        item.id,
        timing && { ...timing, serviceMinutes: item.serviceDuration },
      ];
    }),
    ...added.map((item): [string, LineTiming | null] => [
      item.id,
      timingsById.get(item.id) ?? null,
    ]),
  ]);
}

/** Items that need prices: added ones, new lengths and guests, the kept services of a dissolved bundle. */
function pricedItemIds(
  added: readonly Item[],
  keptOut: readonly Item[],
  layout: CompositionLayout,
  dissolved: boolean,
): Set<string> {
  return new Set([
    ...added.map((item) => item.id),
    ...layout.durations.keys(),
    ...layout.people.keys(),
    ...(dissolved
      ? keptOut.filter((item) => !item.outsideBundle).map((item) => item.id)
      : []),
  ]);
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
    people: addition.people,
    service: { durationMode: addition.service.durationMode },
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
