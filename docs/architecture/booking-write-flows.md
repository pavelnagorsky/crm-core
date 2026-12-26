# Booking writes

`BookingCommands` creates public and manual bookings (docs/refactoring-plan.md, F4):

1. Public: contacts, open online booking, rate limit. The request key is looked up first; a
   booking already made with it answers at once (a replay skips audit and notifications).
2. `BookingCreatePreparation` reads without a transaction: location, visibility, services,
   staff (`BookingSchedulingService`), prices (`PricingSession` STORE), the certificate code,
   products, and the client by phone (`findByPhoneForBooking`). Nothing is written.
3. One short transaction, retried whole on a deadlock (`withTransactionRetry`). It takes its locks in the
   order of `CLAUDE.md`, section «Lock order» (the source of truth; this file does not restate it):
   the request keys, the location (shared), the promotions, abonements and staff-day slots of the team
   (`VisitGuards.holdTeam`, with the re-check of the slots), the phone of an online request, the client
   (found or created by phone here, B18). Then `BookingStore.insert` takes the booking number
   (`BrandCounterService.nextForLocation`, kind `BOOKING`) and writes the booking, items, the sale of a
   completed visit (it takes its order number, kind `ORDER`), draft products and the payment.

"Any staff": when the slot of the picked master was taken meanwhile, the rule picks again
under the lock among the candidates free now (`BookingSchedulingService.scheduleUnderLock`)
and the prepared checks run on the new team (expectedTotal, the staff the dialog showed, own
staff). 409 `BOOKING_SLOT_UNAVAILABLE` only when a named master is taken or nobody is free.

The idempotency key is required online and optional on manual creation, scoped to the
location. The public hash covers guest intent and channel attribution (not `traffic`); the
manual hash is the whole body but the key and `adjustMissingStock`. Changed intent or a
deleted booking returns `BOOKING_IDEMPOTENCY_CONFLICT`. The response includes the current
client-facing booking and a management link, including on replay.

Booking channels (`channel`, enum `BookingChannel`) are `PUBLIC_PAGE` (online),
`WIDGET` and `MANUAL`. The marketing source is separate: `trafficSource` and
`trafficSourceDetail`. Public creation takes the visitor's raw touch in `traffic`
(`PublicCreateBookingDto`); `BookingTrafficService` classifies it and the reservation
writes the source and the `BookingTrafficTouch` with the booking. `traffic` is not
part of the idempotency hash. Manual creation takes `trafficSource` and
`trafficSourceDetail` picked by staff; only manual bookings can change them later
(`BOOKING_TRAFFIC_SOURCE_READ_ONLY`). The first booking of a brand client records the
client's acquisition in the same transaction (`ClientsService.recordAcquisition`,
guarded so concurrent first bookings acquire once; imported clients never). See
[traffic-attribution.md](../traffic-attribution.md).
Manual bookings can use custom time ("Произвольное время") by setting
`isCustomTime: true` in `POST /locations/:locationId/bookings/manual`. This
optional flag defaults to false, is persisted on the booking and is returned in
booking detail/search responses. The channel remains `MANUAL`.

Bookings with custom time accept an optional actual `endAt`, confirm ongoing
visits and complete elapsed visits with the usual order/payroll sync. Custom time is the journal's "book anyway": like a
manual interval on update it skips working hours, blocks and other bookings of the
staff member (a free qualified staff member is still preferred when none is
requested); only one staff member on two overlapping services of the same
booking is rejected (`BOOKING_STAFF_ASSIGNMENT_OVERLAP`). Ordinary manual
bookings are confirmed: staff booking from the journal has already agreed.

Manual creation takes an optional `status` (`PENDING`, `CONFIRMED`, `COMPLETED`,
`NO_SHOW`) that overrides both defaults. `COMPLETED` and `NO_SHOW` need a visit
that has started (`BOOKING_STATUS_BEFORE_START`). Creating a booking as `COMPLETED`
(explicitly or by elapsed custom time) needs no permission beyond creating it, as
completing it by a status change needs none beyond managing it, and runs the same
order/payroll sync as a completion. Neither queues a client email: the creation notice is computed from the
final status. `clientId` books a stored brand client (`BOOKING_CLIENT_NOT_FOUND`
otherwise; not with `anonymous`). For a client picked by `clientId`, an email in the
request fills an empty profile email inside the reservation transaction
(`ClientsService.fillMissingEmail`), so a failed booking leaves the profile as it
was; the audit entry is published after commit. A filled email is never
overwritten. Clients found by phone and online bookings never change a profile. A
caller with only `booking.own:write` must perform one of the services; scheduling
gives that staff member every service they can take (free staff first), colleagues
take the rest.

`BookingHistoryReadService` serves the booking dialog: the client summary (brand-wide
completed visits, no-shows, last visit, last visit in the location, nearest active
booking, services and bundles by frequency) and popular services per staff member
for the last 90 days. A bundle visit counts for the bundle, a visit without a bundle
for each of its services; only `COMPLETED` visits count. Bundle titles come from
`ServiceCatalogFacade.findBundleTitles`. `CalendarFacade.checkManualSlot` explains an
unavailable start time with the earliest obstacle: `BOOKING`, `BLOCK`, `NO_SHIFT`
(no shift that day), `OUTSIDE_SCHEDULE` (the visit runs outside the shift) or
`NO_STAFF`. Before services are chosen, manual `available-slots` and `slot-check`
work on the start alone: the staff member (or anyone who performs services) must be
free for one booking step. The calendar view returns `staffClosedTime` per active
staff member next to the location-wide `closedTime`, so a staff column without a
shift is shown closed while other staff work.

The migration restores `isCustomTime: true` for historical
bookings identified by their legacy channel in a `BOOKING_CREATED` audit entry.
Other existing bookings default to false; previously unsaved flags cannot be
inferred reliably without that evidence.

`PUT /locations/:locationId/bookings/:id` accepts optional `isCustomTime`. Omitting
it preserves the current value; true/false updates it without changing the
channel, status or interval. Only `MANUAL` bookings can have `isCustomTime: true`.

| Service                     | Responsibility                                                                                                                                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BookingSelectionService`   | Resolve active services or a bundle and quote service/product prices for the preview. Service prices come from `PricingFacade`: a fixed bundle price is split across its services in proportion to their catalog prices by the largest remainder method (shares never negative, sum exact), and each share is the line's base price. |
| `BookingSchedulingService`  | Build line intervals by stages (`stageLayout`, docs/booking-stages-api.md) and choose available staff, distinct within a stage, preferring the least booked when no staff is requested.                                                                                                                                             |
| `BookingCommands`           | Public and manual creation: key lookup, preparation, the booking transaction.                                                                                                                                                                                                                                                        |
| `BookingCreatePreparation`  | Everything a new booking needs, read without a transaction.                                                                                                                                                                                                                                                                          |
| `VisitGuards`               | Re-checks of a new visit under its locks: limits, abonements, slots with the "any staff" re-pick, the client.                                                                                                                                                                                                                        |
| `BookingStore`              | The idempotency lookup and the write of a new booking with its sale, products and payment.                                                                                                                                                                                                                                           |
| `BookingMutationService`    | Update client details, notes, item prices and the source of a manual booking (a move through `BookingRescheduleService`), add draft products.                                                                                                                                                                                        |
| `BookingClientLinkService`  | Resolve a client change of a booking update and keep the clients' first booking (acquisition) right after it.                                                                                                                                                                                                                        |
| `BookingRescheduleService`  | Prepare moved intervals and persist booking items through one transaction path.                                                                                                                                                                                                                                                      |
| `BookingClientService`      | Client-token slot discovery, cancellation and rescheduling from the booking resolved by authentication. Preserves staff, services, durations and prices.                                                                                                                                                                             |
| `BookingLifecycleService`   | Change status, complete elapsed bookings, cancel and soft-delete bookings with their order/payroll effects.                                                                                                                                                                                                                          |
| `BookingBulkActionsService` | Confirm or cancel several bookings (`POST .../bookings/confirm`, `.../cancel`): each booking is its own step, a refused one goes to `skipped` with its reason. |
| `BookingWriteLockService`   | Lock the booking row and reject the write (409 `BOOKING_CONCURRENT_UPDATE`) when its `version` is not the expected one: `expectedVersion` of a cabinet request (the version the screen showed), or the version read with the booking for the client link and bulk actions.                                                                                                                                                                                                                                       |
| `BookingSlotLockService`    | Re-check the slots of a visit in its transaction, under the staff-day locks of `StaffDayLock` (calendar).                                                                                                                                                                                                                      |
| `BookingEventsService`      | Publish the booking domain events with their audit entries, in the transaction of the change.                                                                                                                                                                                                                                                                 |
| `BookingPaymentService`     | Pay a visit: complete a started visit, confirm product lines and record the payment through `PaymentsFacade` in the caller's transaction. Undo a payment just recorded through `OrderPaymentsFacade.undoVisitPayment`.                                                                                                               |
| `BookingPaymentReadService` | Amount due, active journal, payment tracking (`tracked`, by `startAt`) and draft product count of visits for the booking card and the calendar, in batches.                                                                                                                                                                          |

Changing `startAt`, `staffId` or item `staffAssignments` moves the existing item intervals and checks slot
availability. Every member of the proposed team must still be active, belong to
the location and perform their assigned service; this is rechecked inside the
transaction for both CRM and client moves, matching calendar slot discovery.
Providing `endAt` explicitly selects a manual interval: every stage gets a share
of its duration by its length (its longest line), the lines of a stage use the
whole stage interval, and availability checks are skipped. Explicit staff replacements validate
capability in both paths. Both paths lock staff days and reject concurrent
booking edits. Future intervals also require an active location.

All helpers are private providers of `BookingsModule`. Staff, calendar, client,
location, catalog, order and payroll data is accessed through the owning services.

`PublicClientBookingController` (booking-channels) owns `/public/bookings/me`. Its JWT guard
(`JwtBookingClientGuard`) resolves the active booking once; `ClientBooking` passes that snapshot to domain
operations. `BookingRescheduleService.rescheduleByClient` exposes only a new start time and
rechecks staff eligibility, availability and time restrictions before writing.
Slot discovery is separate from the transactional move and is not rerun on save.

Guest changes follow the location policy (`clientChangesEnabled`, `clientChangeNoticeMinutes`;
`ClientChangePolicy`, `rules/booking-client.rules.ts`). The guest moves or cancels online until
`startAt` minus the notice; the response shows that moment as `changesUntil` (null when guest
changes are off or the visit is not upcoming), with `canCancel` and `canReschedule`. A booking
that is past or closed answers 403 `BOOKING_CLIENT_ACTION_UNAVAILABLE`; past the deadline, or with
guest changes off, 409 `BOOKING_CLIENT_CHANGE_DEADLINE_PASSED`. Staff actions ignore the policy.

A visit holds its staff member's time through its booking items, not through
calendar events (refactoring plan, Ф8, В5 = b): availability and conflicts read the
items of visits that are not cancelled or deleted (`BookingOccupancyModule`, read by
calendar). Cancel and delete only change the booking, so the time is free at once.
Reopening to pending/confirmed locks the staff days and re-checks the time. A move
passes the booking item ids, so the visit does not block itself, and checks proposed
item intervals against each other before reserving slots. Double booking is stopped
by the staff-day advisory lock (`StaffDayLock`) and the re-check under it,
which reads shifts, blocks and booking items inside the write transaction
(`CalendarFacade.findUnavailableSlot`).

Every booking write publishes its domain event in the transaction of the change, with its audit
entry (`BookingEventsService`); reactions run as subscribers (see CLAUDE.md, «Operations and
reactions»).

Notices about staff changes wait out an undo window, and bookings know nothing of
it: they only publish their events. Every booking event carries the version of the booking
(`subject.version`, raised only in `BookingEventsService.publish`) and `after`, the booking as the
action left it. `client-notifications` keeps one row per booking (`BookingClientNotice`): what the
client knows (`known*`, moved only forward by version) and when to check (`dueAt`).
`BookingNoticeScheduler` only plans the check after the window (and takes what the client saw from
their own events); the delayed `client-notifications.booking-notice-due` makes
`BookingNoticeSender` work out what to say as the difference between what the client knows and the
booking now (`noticeFor` in `rules/booking-notice.rules.ts`), so the order of events does not matter.
The write answers (`clientNotice` of manual create, PUT and cancel) show the notice the write is
expected to leave (`ClientNotificationsFacade.expectedNotice`) and its channel: the bot of the salon, SMS or
neither (docs/client-notifications-api.md, «Telegram-бот салона»). Cabinet requests that change one
booking carry `expectedVersion` (create, PUT, status, cancel, delete, payment, items); the bulk
actions and the client link do not, they decide by the current state. Reminders follow
`reminderDueAt` (`rules/booking-reminder.rules.ts`), recomputed whenever a booking
becomes confirmed or moves. Client actions also reach staff: `StaffNotificationsSubscriber` (staff-notifications) makes the bell
and email notices from the booking events; its recipients are read through
`BookingStaffNoticeReadService`.

Only confirmed bookings complete automatically. An unconfirmed request is never
completed, reminded or paid for by the cron; staff close it by hand.

## Status steps, cancellation and creator

Every status change writes a `BookingStatusStep` (status, time, actor name and role,
`automatic`) in the transaction of the operation, through `BookingStatusStepWriter`; there
is no subscriber. The writers are `BookingStore.insert` (the first step, the creator; online
it is the client), `BookingLifecycleService.changeStatus`, completion (also the elapsed-visit
job, `automatic: true` with no name) and cancellation. A restore writes the new step like any
change. Deleting a booking cascades its steps. The details response returns them as
`statusSteps` (oldest first).

Cancellation records `cancellationInitiator` (`CLIENT` or `SALON`): the client link always
sets `CLIENT`; staff pass `initiator` in `POST .../cancel` (default `SALON`, for a client who
called). A restore clears it. `BookingCancelled` and the audit entry carry the initiator; the
client booking stats count cancellations by it. The details response returns `cancellation`
(`initiator`, `via` from `cancelledBy`, `at`, `actorName` of the last cancelled step) or null.
`POST .../cancel` answers `{ id, clientNotice }` like the other writes;
`GET .../bookings/:id/cancel-preview` shows the notice before the action.

Creation records the author: `createdByUserId` (the staff user, null online) and
`createdByStaffId` (the creator's staff profile in this location, resolved in
`BookingCreatePreparation` through `StaffService.accessProfilesForUser`; null without one).
Migrations `20261208160000_booking_created_by` and
`20261208160100_booking_status_steps_and_cancel_initiator` backfill both from the audit log.

## Booking list summary

`GET /locations/:locationId/bookings/summary` (`BookingSummaryReadService`, in BookingsModule
because it needs OccupancyModule) takes the list filters (`BookingSearchFilterDto`, shared
with search and export) and returns:

- `statusCounts` - by all filters but status;
- `count`, `servicesTotal`, `completedTotal` - by the list filters, status included;
- `days` - expected revenue per requested local day (`days`, at most 31): PENDING, CONFIRMED
  and COMPLETED, priced `customPrice ?? chargedPrice` (`booking-expected-revenue.rules.ts`);
- `nextDay` - when the list is empty, the first later day with a visit (date filters dropped);
- `loadPercent` - occupancy of the range (`OccupancyReadService`), null without a range, over
  the calendar limit or without shifts; a master sees own load only.

## Calendar items and grid

Calendar booking items carry `hasClientComment` (non-empty notes) and `isOnline` (channel
not MANUAL); `paymentStatus` stays (payment reminders on the card). The grid bounds come from the shifts of the
visible days; on days without shifts they come from the location's shifts within 14 days,
else 09:00-21:00, and are widened by visits outside them (a visit past midnight runs to
23:59).

`GET /locations/:locationId/calendar/block-conflicts` checks a block before saving:
`BlockIntervalService` unrolls a repeat for 90 days (`expandBlockEvents`; with
`excludeEventId` the edited block's skipped dates stay skipped), and
`BookingCalendarReadService.visitsOverlapping` returns up to 20 occupying visits per staff
member plus `total`. Saving the block is not blocked by conflicts.

## Visit payment

`PUT /locations/:locationId/bookings/:id/payment`, manual creation with `payment` and
`confirmProducts`, and `PUT /locations/:locationId/bookings/:id` with `payment` and
`confirmProductItemIds` share one rule, implemented in `BookingPaymentService`
(design: [payments-plan.md](../payments-plan.md)):

1. The payment key is locked first (`pg_advisory_xact_lock`). An earlier identical
   request returns its operation and the whole step is skipped; the same key with
   another request answers 409 `PAYMENT_IDEMPOTENCY_CONFLICT`. On creation any
   earlier use of the key is a conflict, so a retried creation creates nothing.
2. The booking is locked (`FOR UPDATE`, read again; creation and update already hold
   it). NO_SHOW or CANCELLED refuse confirming products (409
   `BOOKING_PAYMENT_NOT_ALLOWED`).
3. A paid PENDING or CONFIRMED visit that has started is completed in the same
   transaction (`BookingLifecycleService.completeInTransaction`: status, order
   services, earnings). Manual creation applies the same rule to the computed status,
   so the booking is created COMPLETED. A visit that has not started keeps its status
   (prepayment).
4. The visit order is created when missing and locked (`OrdersFacade.lockBookingOrder`),
   chosen draft products are confirmed, the amount due is computed under the lock
   (`rules/visit-payment-due.rules.ts`: services by the booking for PENDING,
   CONFIRMED and COMPLETED, plus sold products) and the payment is recorded or replaces
   the active one. `PaymentsFacade.record` first refuses a location with payment
   tracking DISABLED (409 `PAYMENT_TRACKING_DISABLED`); the ledger then checks the
   one-click expectations (`expectNoPayment`: 409 `PAYMENT_ALREADY_RECORDED`;
   `expectedAmount`: 409 `PAYMENT_AMOUNT_MISMATCH`).
5. After commit: `BOOKING_STATUS_CHANGED` for a completion, `ORDER_ITEM_CONFIRMED`,
   `PAYMENT_RECORDED` or `PAYMENT_REPLACED`.

Any error rolls everything back. Replacing an active payment needs `order:write`; a
master records the first payment of their own visit. `PATCH status` takes no payment;
cron, status changes and creation never record money. Deleting a booking with a paid
amount answers 409 `BOOKING_HAS_PAYMENTS`. In the update of a booking
(`BookingMutationService`) the payment key is locked first (`BookingPaymentService.lockForBooking`)
and the payment runs after the completed-visit sync (`applyLocked`), in the same transaction.

`POST /locations/:locationId/bookings/:id/payment/undo` undoes a first payment of the
visit that the caller recorded less than 10 minutes ago (no active refunds; design:
[payment-tracking-plan.md](../payment-tracking-plan.md), 3.4). Locks: booking
`FOR SHARE`, visit order `FOR UPDATE`, journal (`OrderPaymentCorrectionService`,
`PaymentLedgerService.undo`). The visit keeps its status: a visit completed by the
payment stays COMPLETED. A voided operation answers 200 without changes. A master with
`booking.own:write` must still take part in the locked visit (403), as in the payment.

## Stages and teams

Every line has a `stage` (docs/booking-stages-api.md). Lines of one stage start
together and need distinct staff; the next stage starts when the longest line of
the stage before ends, and a staff member may go on to it. A sequential bundle or
separate services are a stage per line, a parallel bundle is one stage. The cabinet
sends `items[].stage` with explicit lines.

A company is several people in one booking (docs/booking-party-api.md): a line per
person and service, built by `buildLines` from `partySize`. The contact's lines
carry `clientShare`; staff requests (`staffId`, `staffAssignments`) and personal
pricing (abonement, client promotions, client discount) apply to them only, guests
get any free staff. `Booking.partySize` is derived from the lines on create and on
every composition change; a guest line may go, the client's line of a service with
guests left may not (409 `BOOKING_CLIENT_SHARE_REQUIRED`).

Creation, selection resolve and slot discovery accept optional `staffAssignments`
with `{ serviceId, staffId? }`. Missing entries, omitted/null staff ids and an empty
array request automatic assignment. JSON requests use an array; GET slot requests
use a URL-encoded JSON string, limited to 4096 characters and ten unique services.
UUIDs, selection membership, staff location/activity and qualification are checked.
A global `staffId` cannot assign two client lines of one stage. Combining a nonempty
assignment array with a global staff id, or conflicting legacy manual item staff,
is rejected. Legacy `items[].staffId` still supports repeated services separately.

`calendar/rules/assign-staff.ts` finds a complete matching with augmenting paths,
stage by stage (stages do not overlap in time, so this loses no team).
It is a pure helper shared by booking scheduling and the private calendar
calculator. Both first filter candidates against each item's interval. Scheduling
ranks candidates by one combined booking-count query, then staff id; preferences
never prevent a valid team from being found. Neither module imports the other's
private computation providers.

Resolve returns `PER_SERVICE`, `staffByService` and `canAssignStaff` when a stage
has several lines. The last field describes qualification, not time availability. Optional
`startAt` resolves the actual team and intervals into `resolvedItems`; optional
`endAt` previews the existing manual-interval behavior. Resolve has no reservation
or client mutation side effects. CRM submits the displayed team explicitly.
Availability is checked again under transaction locks, so a stale preview fails
with 409 before any events or booking items are created.

Update assignments use `{ bookingItemId, staffId }`. Unspecified items keep their
staff, and moving the start preserves saved offsets, durations and prices. Manual
slot discovery with `bookingId` also uses the saved items rather than the current
catalog, excluding every previous event. It retains manual scheduling's exemption
from public notice/advance limits. Client-token moves retain public restrictions.
To preview replacements on a saved booking, manual slots accept
`itemStaffAssignments` as a URL-encoded JSON array of `{ bookingItemId, staffId }`.
These are the same explicit replacements sent as `staffAssignments` on update.
Omitted items keep their staff; using saved item IDs also supports repeated services.
This query requires `bookingId` and cannot be mixed with service-level assignments
or a global staff ID. It has the same JSON length and item-count limits as creation.
An explicit `endAt` keeps the existing manual update behavior, but overlapping
items can never be assigned to the same staff member.

CRM creation/editing and the shared public booking form display staff per service.
Assignment values are normalized in query keys; changing the team clears selected
time. Parallel bundle availability in the editor checks for a complete team.
Lifecycle, calendar details and notifications already aggregate all booking items;
payroll uses each item's actual staff and allocated price.

## Services of an existing booking (P2, R13)

`PUT bookings/:id` takes `addItems` (`{ serviceId, staffId? }`) and `removeItemIds`, together
with `expectedTotal` (the services total of the pricing preview; a higher total after the edit
is 409 `PRICE_CHANGED`, a lower one is taken). Any service may go, one must stay
(`BOOKING_ITEMS_REQUIRED`); a cancelled visit or a no-show cannot change
(`BOOKING_COMPOSITION_LOCKED`). A master with `booking.own:write` keeps a service of their own
(`BOOKING_OWN_STAFF_REQUIRED`).

- **Layout** (`rules/booking-composition.rules.ts`): after a removal the stages close up from
  the visit start and empty stages go (numbers stay dense); an added service is a new stage
  after the last one. An added service goes to the named master or to the master of the visit.
  The composed items then go through `planMove` with the rest of the edit, so a move, a
  master change and a custom end apply to them too.
- **Bundle:** a bundle visit stays the bundle at its price; an added service is a separate
  service (`BookingItem.outsideBundle`), priced on its own in the same quote: the engine
  prices the bundle lines as the package and the outside lines apart, while promotion
  minimums, the promo code and abonements see the whole visit (`QuoteLineRequest.outsideBundle`).
  Removing a service of the bundle breaks it (`bundleId` null, the rest priced by regular
  prices); removing all of them removes it.
- **Prices:** `BookingRepricingService.plan` with the composition prices the added services
  and the kept services of a broken bundle at their final staff and time; the others keep
  their stored layers.
- **Transaction:** the lock order of any edit, no new step. Removed items are deleted under
  the staff-day slot locks before the slots of the added ones are checked; added items are
  created with their layers in the booking write. The event is `BookingUpdated` or
  `BookingRescheduled` with `SERVICES`.
- **Completed visit:** `orders.syncForBooking` sells the added services and reverses the sale
  lines of removed ones; payroll converges by its line keys. A completed service written off
  an abonement cannot be removed (`BOOKING_ITEM_ON_ABONEMENT`): the visit goes back into work
  first, which returns the abonement visit. Abonement reservations of a visit that is not
  completed follow its items.
- **Client:** no SMS about the services; a moved start sends the move notice as usual.
- **Previews:** manual slots with `bookingId` take `addServiceIds[]` and `removeItemIds[]`;
  `POST pricing` with `bookingId` in the cabinet takes `bundleId` with `items`: the items are
  then the services outside the bundle.
