# Project Rules

## File structure

- One class, enum, or interface per file — no exceptions.
- Place each file in the folder matching its type:
  - `dto/` — request/response DTOs
  - `interfaces/` — TypeScript interfaces
  - `enums/` — enums
  - `guards/` — guards
  - `decorators/` — decorators
  - `pipes/` — pipes
- Never declare interfaces or enums inline inside service/controller files.

## Exceptions

- For simple HTTP errors use NestJS built-ins: `NotFoundException`, `ForbiddenException`, `UnauthorizedException`, `BadRequestException`.
- For domain errors: add an entry (code + message pair) to `ErrorCode` (`src/shared/validation/error-codes.enum.ts`) and throw `AppException` directly:
  ```ts
  // in error-codes.enum.ts
  CATEGORY_NAME_EXISTS: { code: 'CATEGORY_NAME_EXISTS', message: 'Category name already exists in this business' },

  // at throw site
  throw new AppException(ErrorCode.CATEGORY_NAME_EXISTS, HttpStatus.CONFLICT);
  ```
- **Never create custom exception subclasses** (`class FooException extends AppException`). `AppException` + `ErrorCode` entry is the full pattern.
- **Never pass a message string to `AppException`** — the message lives in the `ErrorCode` entry.

## Text for people

Emails, SMS, the texts that the CRM and the booking page show from API answers, audit templates and exports are Russian product copy. Follow the UI copy rules in `../crm-frontend/CLAUDE.md`:
- short and plain, one thought per sentence;
- no filler, no officialese, no internal terms;
- one word for one thing.

Emails and SMS to salon clients speak in the salon's voice: friendly, confident and attractive.
- Lead with what the client gets.
- Use «вы» in lowercase.
- No technical words.
- No promises the product does not keep.
- No CAPS, at most one «!» per message.

Templates follow the feature: a change that renames, removes or adds a field or concept updates in the same commit every template that shows it - audit `src/modules/audit/templates/ru/*.hbs` and their payloads, client SMS and emails, staff notifications, mailings, Swagger texts and `docs/*.md`. A stale template is never a "deliberately left" item.

Money: in emails and SMS to clients a whole amount has no kopecks («45 BYN») and a fractional one has two digits («45,50 BYN»). Staff-facing text (audit, exports, reports) always shows two digits. Use the shared formatters in `src/shared/money/money.utils.ts`, never ad hoc `toFixed`.

## Regular expressions

- Never define regex patterns inline in DTOs or decorators.
- Add them to `src/shared/regular-expressions.ts` and import from there.

## Prisma error codes

- Never use raw Prisma error strings. Use `PrismaErrorCode` from `src/shared/database/errors/prisma-error-codes.ts`:
  ```ts
  if (e?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) ...
  ```
- Add new codes to `PrismaErrorCode` as needed.

## Payment marks are optional

Every location is paid for every completed visit and sale: what the client paid is the visit or sale total. Marking
cash or card (payment tracking, `paymentTrackingMode`) only helps to reconcile with the salon's cash register. It is
not proof of payment and blocks nothing. Never make a feature wait for or depend on a payment mark: bonus accrual,
loyalty levels, client spend, certificates and abonements work the same with tracking on or off. With tracking off,
only recording cash and card is refused (`PAYMENT_TRACKING_DISABLED`). Settled 2026-12-04, see
`docs/payment-tracking-plan.md` section 0.

Optional does not mean hidden: with tracking on, the cabinet reminds about unmarked visits and sales (calendar badge
from `CalendarEventItemDto.paymentStatus`, `notSpecified` in `dashboard/finance-summary`, the unmarked filter of the
orders list). Keep these read models; never drop them as "unused by the rules". Settled 2026-12-10, crm-frontend
`docs/ux-redesign-plan/00-01-obshchie-i-obzor.md`, G6c.

## Architecture: layers and domain ownership

Each module owns its domain. Data access for a given entity lives only in the module that owns it, and other
modules reach it through that module's exported facade or service:
- `StaffService` (staff) - owns `staff`, `staffShift`, `staffService` tables. In the same module
  `StaffScheduleService` reads shifts as effective work shifts (own shifts plus location hours for resources),
  `StaffCreationService` creates cards (numbered resources, their default services), `StaffSeatsService` counts plan
  seats.
- `LocationHoursService` (location) - owns `locationHoursDay`, `locationHoursOverride` tables (the week and special
  hours of a location).
- `CalendarFacade` (calendar) - owns `calendarEvent`, `calendarEventCancelledOccurrence` tables.
- `ClientsService` (clients) - owns `client` table.
- `BookingCommands` / `BookingsFacade` (bookings) - own `booking` and `bookingItem` tables. All other data comes
  through injected facades.
- `BookingOccupancyService` (`BookingOccupancyModule`, bookings) - the time visits take (active booking items),
  read-only, for calendar availability. Visits have no calendar events: `calendarEvent` holds only blocks and
  integration events.

**Never query another domain's tables directly.** If bookings needs shift or calendar event data, it calls
`CalendarFacade` or `StaffService`, never touches those tables itself.

**One exception, reading only:** the lists of the admin panel join tables of several domains in one SQL (`User` with
memberships and invitations), otherwise they cannot be filtered, sorted and paged. Such queries live only in
`platform-users/queries` and `platform-activity/queries` and write nothing (crm-frontend
`docs/admin-panel-tech-plan.md`, 4.1). Everything else reads through the directory services (`<module>/directory/`):
small modules with no other imports, one query per call over an array of ids.

**`CalendarCalculator` is a private computation helper for `CalendarModule` only.** No other module imports or
injects it. Slot/availability logic is exposed through `CalendarFacade` as the public API.

**Computation helpers** (e.g. `CalendarCalculator`, `rules/*.ts`) handle pure logic: no DB access, no cross-module
calls. They are private to their module and never exported.

**Domain code lives in its module, not in `src/shared`.** `src/shared` keeps infrastructure only (database, queue,
cron, xlsx, export, money, time, i18n with transliteration, validation). Traffic sources live in `booking-traffic`, staff assignment rules
in `calendar`, the booking client token in `bookings`. Audit payload interfaces and field lists live in the module
that publishes the event; `audit` keeps only the generic types and the renderer. One exception:
`src/shared/client-history` is the contract that bookings, orders and payments fill for `client-card/history`; it
cannot live in `client-card`, which calls those modules.

`src/shared/database` is grouped by purpose: `errors/` (Prisma and Postgres codes, violation checks),
`transactions/` (the open transaction, advisory locks, retry), `pagination/` (keyset, stable order, enum order, LIMIT/OFFSET),
`fragments/` (shared Prisma `where`/`select` and SQL pieces), `columns/` (column checks). A new helper goes into one
of them, never into the root.

**Service method contracts:**
- Expose named domain operations with clear intent (e.g. `isSlotFree`, `resolveForBooking`). Do not expose raw query helpers or internal methods.
- Cross-domain data needs are satisfied by calling the owning service, not by importing that service's DB model or querying its tables.
- Exception: a transactional re-check that must run inside an open `$transaction` may pass already-fetched entities to a pure computation method. Mark the call site with a comment explaining the reason.

## Transactions

`this.db` follows the open transaction (`ambientClient`, docs/transaction-context-plan.md): inside `$transaction` every
query, in any service called from it, runs in that transaction. **Nobody passes `tx`**: no parameter, option or field for
the client. `db.$transaction(async () => { ... })` gets no argument.

- A nested `$transaction` joins the open one: no savepoint. When a joined one fails, the outer one rolls back even if the
  error was caught. An isolation level other than the open one throws.
- A method that locks or writes and means nothing alone starts with `requireTransaction()`. A plain read does not.
- Work outside the database (cache invalidation, HTTP, logs of a success) goes through `await afterCommit(() => ...)`: it
  runs after the commit, never after a rollback, and its failure is only logged. The cache is never filled inside a
  transaction (`AppCacheService`).
- Everything started inside is awaited inside: a promise or a timer that outlives the transaction throws. No external
  call while it is open.
- `Promise.all` inside a transaction gives no speed: it is one connection.
- `isInTransaction()` only where the answer differs, as a cached read against a fresh one.
- `{ retryLabel: 'booking.create' }` runs the whole transaction again on a deadlock or a serialization failure, up to 3
  times, with a log line. It is a safety net, not a reason to take locks out of order. Only for a callback that writes
  nothing outside the database (no HTTP, SMS, email, queue or cache writes) and keeps no state a second run would add to.
- `AsyncLocalStorage` is used only by `transaction-context.ts` and `action-clock.ts` (lint rule): no other hidden state.
- A script that runs services wraps its client: `ambientClient(new PrismaClient(...))`.
- Specs: `testDb(double)` for the constructor, `inTransaction(client, () => ...)` around a method that needs an open
  transaction (`src/shared/database/transactions/testing`). «In the same transaction» is checked by
  `activeTransaction()?.client` inside the double. `test/write-connection-pool.e2e-spec.ts` runs writes on a small pool.

## Lock order

Every write transaction takes its locks in this order. It may skip a step, never go back to an earlier one.

0. The location row FOR SHARE (`LocationService.lockActive`), before any step below except the request key (1): a
   replay answers without it. Writers that take the location FOR UPDATE (hours, settings) take no request key.
1. Request keys (advisory, one per request): booking create, payment operation, order operation, manual bonus
   adjustment (`bonus-adjustment`). The payment key nested in a sale or a confirmation belongs to that request alone,
   so it may come later.
2. Limited promotions of the location (`PricingFacade.lockLimits`, `PriceRule` FOR NO KEY
   UPDATE). A price layer with a `ruleId` takes the rule FOR KEY SHARE through its foreign key at any later step: the
   two do not conflict, so never lock `PriceRule` FOR UPDATE.
3. Abonement accounts of a booking (`LoyaltyFacade.lockAbonementAccounts`, id order).
3a. Group series row, then group sessions (`GroupSessionsFacade.lockForSeats` / `GroupSessionLocks.lockSessions`,
   FOR UPDATE in startAt, then id order), then the series member row. A booking write that adds, moves or restores a
   participant takes the session before the booking row; the waitlist entries are written under the session lock.
4. The booking row (FOR UPDATE; FOR SHARE in order money operations).
5. Staff-day slot locks (`StaffDayLock`, calendar): visits and group sessions take the same ones.
6. The phone of an online request (`phone-request-ip`, then `phone-request`), or of a guest of the bot
   (`client-bot-booking`: the phone, then the client card).
7. The order (FOR UPDATE). A sale order (no visit) comes before the loyalty accounts it sold or pays back;
   booking writes never lock a sale order. A new booking or order takes its number here, right before its insert:
   the `BOOKING` counter, then `ORDER` (`BrandCounterService.nextForLocation`, one `BrandCounter` row per brand
   and kind). A new row is held by nobody, so a path that creates one never locks an existing order before it.
   The counter row stays locked until commit and queues every new booking or sale of the brand: reads that do not
   need the new row go before the counter, history and events before the order sync, and nothing is read back
   after the insert (`OrderPersistenceService.storeTotals`).
8. The inventory document, then inventory balances (`InventoryBalanceLockService`, id order).
9. The other number counters, each right before its insert: `INVENTORY_DOCUMENT` (a posted document, the
   shortfall receipt of a sale), then `CERTIFICATE` and `ABONEMENT` of the sold accounts (`BrandCounterService.next`).
10. Certificate accounts a payment, refund or void touches (`LoyaltyFacade.lockAccounts`, id order). A payment with
    bonuses locks its bonus account here too and takes no bonus program lock.
11. A loyalty purchase (advisory `loyalty-purchase`, booking or sale order id) in the bonus purchase sync. A purchase
    holding a first-visit reward then takes the purchase of the visit the reward would move to.
12. The bonus program of the brand (advisory `bonus-program`, brand id): exclusive in a program save and the level
    recount, shared (`AdvisoryLock.xactShared`) in the purchase sync, manual adjustments and the daily bonus job.
13. Bonus accounts (`BonusLedgerFacade.lockBonusAccounts`, FOR UPDATE in id order). An account created after this
    step is new and held by nobody; a bulk adjustment creates them in client id order.

- Mailings take only their own advisory locks, after any of the steps above: `mailing-settings` (brand id) in a
  scenario or settings save, `mailing-client` (client id) per message. A campaign batch locks its clients in client
  id order; a scenario occasion is one client per transaction.
- A Telegram connection takes only its own locks: `telegram-link` of the person (`user`), then of the Telegram
  (`telegram`). A card written in someone's transaction takes the link row FOR KEY SHARE, after any of the steps above.
  A booking or a client opened in the chat updates the link row first, in a transaction of its own.
- A question to the AI writes its own request row, then takes the brand subscription, then the allowance row of the period.
  A press under an action starts it by a single update outside of any transaction; the action takes the locks of its
  operation.
- The bot of a salon takes only its own locks: `client-bot` (brand id) in a change of the bot or its settings,
  `client-bot-phone` (bot id, phone) in a shared phone. A dialogue with the AI takes the `ClientBotChat` row, then the brand
  subscription, then `AiAllowanceUse` of the period, then `ClientBotGuestUse`.
- A talk of a client with the salon (`ConversationStore`) takes `client-bot-guest-questions` (advisory, brand id) for a new
  question of a person without a phone, then the `ClientBotConversation` row, then the `ClientBotChat` row, the message, the
  timer job and the Telegram cards. Nothing else takes the conversation row after the chat row: muting closes the talk in
  a transaction of its own.
- Booking channels take only their own locks, after any of the steps above: a page write takes
  `booking-page-limits` (brand id), then the page row (FOR UPDATE); a widget write takes only the widget row. A channel
  write takes no other lock. The draft page of a new location takes `booking-page-limits` after its location subject
  lock. The channel membership subscriber takes the location subject lock, then each channel's subject lock and row
  in id order (pages, then widgets), and no limits.
- Creating a location locks the brand subscription (billing usage), then `location-booking-slug` (brand id) to pick
  a free booking address.
- The active brand and location (`acquireActiveOperationLock`, FOR SHARE) are shared locks: they block only an
  edit of that brand or location, which takes no other lock. A booking create holds its location FOR SHARE, so a
  location feature switch (`features`, FOR UPDATE on the row, then the upcoming bookings count) never lets a booking
  in between the check and the switch (docs/location-features-api.md). Never write to the `Brand` or `Location` row inside
  a booking, sale or stock transaction; a hot value of the brand gets its own row (as `BrandCounter`).

## Operations and reactions: domain events

Settled 2026-12-05. The operation and its checks run synchronously, in one transaction. Reactions of other modules
run through domain events.

- **Synchronous:** the operation itself (a sale, its lines, a payment), its invariants (stock movement) and any veto
  that must stop it. A veto owned by another module is a read-only query to that module's facade, never a write.
  Example: a visit with payments cannot be deleted; bookings ask payments for the paid amount before saving.
  A closed payroll period is not a veto: any change of a visit or sale passes, and the commission correction goes
  to an open period (see below).
- **Through events:** reactions of other modules to what already happened: staff commissions and every correction,
  loyalty bonuses and levels, client and staff notifications, analytics. The operation's module does not know about
  them: it publishes its event with `DomainEventPublisher.publish(...)` in its transaction and nothing else.
- **A subscriber syncs to the current state, it does not add.** It recomputes what should be there from the source
  (the visit, the sale) and writes the difference, so a repeated or reordered event gives the same result. The rules
  that make it true (docs/client-notice-state-plan.md):
  - The handler takes `inbox.claim`, then `withSubjectLock`, then reads the current state from the database.
  - From the event it takes the keys, `subject.version` and `after`. `after` means only "what the initiator saw".
  - An irreversible action (a message, money) keeps a mark with the version it has done and moves it only through
    `advanceMark`; the action is the difference between the mark and the current state. A time-based plan only moves forward.
  - The version of a booking is raised only in `BookingEventsService.publish`; a new versioned aggregate is wired the same way.
  - Cabinet requests that change one booking send `expectedVersion`; 409 `BOOKING_CONCURRENT_UPDATE` when it is stale.
    Bulk actions and the client link do not.
  - **Every subscriber to which order matters has an `expectOrderIndependent` test** (`domain-events/testing`); without it
    the subscriber is not accepted. A subscriber that only passes keys to a service that recomputes from the database
    needs the reason written in the audit table of the plan instead.
- **A subscriber never vetoes.** It cannot show an error to anyone, and a throwing subscriber ends as a lost event.
  Example: payroll corrections for a closed period go on today with the original date kept, they are never refused.
  Rows of a closed period never change; a correction is its own row with a reason and an optional note for the
  staff member.
- **Every path that changes a visit, sale or payment publishes an event.** A new path without one is a bug; tests
  check each path.
- **Delivery:** the relay wakes on `NOTIFY` from a trigger on `DomainEvent` (fallback poll every 10 s); delayed
  reactions use `publish(..., { deliverAt })`; every subscriber queue has `<queue>.dead-letter`, replay with
  `yarn events:replay`. Subscribers that care about order take `withSubjectLock(subject)`.
- **Versions:** `defineDomainEvent<T>(type, version)`; raise `version` on an incompatible change of `T`. A subscriber
  handles the version of the `DomainEventType` its `@OnDomainEvent` names (one version per type per subscriber). An
  event of another version is not handed to the handler: it goes to `<queue>.dead-letter` with a log line
  (`domain event version mismatch: queue type eventId got expected`). Update the subscriber, then replay.
- **Brand:** the publisher sets `brandId` from `locationId` (cached per location); pass `brandId` yourself when you
  have it or when the event has no location. Subscribers read `event.brandId`, they never look it up again.
- **Tests:** unit specs use `RecordingPublisher` (`expectPublished`); e2e specs run the real chain with
  `DomainEventTestBus.drain()`. e2e runs only against a local database (`TEST_DATABASE_URL`, guarded in
  `test/setup/local-database.guard.ts`).

## Services / Controllers

- Services return Prisma models, not DTOs. DTO mapping happens in the controller.
- DELETE endpoints return `204 No Content` — no body, no `@HttpCode(HttpStatus.OK)`, return type is `Promise<void>`. Use `@ApiNoContentResponse()` in Swagger.
- All endpoints wrap their response in `BaseResponseDto` via `BaseResponseDto.success(...)`. Return type is always `Promise<BaseResponseDto<T>>`.
- Search/list endpoints with pagination must use `PaginationRequestDto` (extend it for the request) and `PaginationResponseDto` (extend it for the response). The controller wraps the result in `BaseResponseDto.success(...)` as usual:
  ```ts
  // request DTO
  export class MySearchRequestDto extends PaginationRequestDto<MyOrderByEnum> {
    @IsOptional() @IsString() search?: string;
  }

  // response DTO
  export class MySearchResponseDto extends PaginationResponseDto {
    @ApiProperty({ type: () => MyItemDto, isArray: true })
    items: MyItemDto[];

    constructor(items: MyItemDto[], page: number, pageSize: number, totalItems: number) {
      super(page, pageSize, totalItems);
      this.items = items;
    }
  }

  // controller
  @ApiOkResponse({ type: ApiResponse(MySearchResponseDto) })
  async search(...): Promise<BaseResponseDto<MySearchResponseDto>> {
    const { items, totalItems } = await this.myService.search(businessId, dto);
    return BaseResponseDto.success(
      new MySearchResponseDto(items.map(MyItemDto.fromEntity), dto.page, dto.pageSize, totalItems),
    );
  }
  ```
- Lists always page. Only frontend pickers that need every row at once (staff list, service catalog list, access memberships) declare `isExport` on their own request DTO; never add it to `PaginationRequestDto`.
- xlsx exports never reuse the paged search. Build them with `ExportService.table(...)` (`src/shared/export`): it reads pages of `EXPORT_PAGE_SIZE` and streams rows into the file. The module adds an `exportPage(scope, filter, after, take)` method that reuses the search `where` and order, and seeks past the last row with `keysetWhere(orderBy, after, enums)` (`src/shared/database/pagination/keyset-where.ts`), not Prisma `cursor`/`skip`. The order ends in a unique field (`stableOrderBy`), a nullable field declares `nulls` in its entry, enum fields pass their labels from `enumOrder(db, 'EnumType')`. Pass explicit generics: `this.exports.table<Item, Row>({...})`. Multi-part sheets (headers, totals) use `ExportService.sheet(...)`.
- Every export has a spec that sets `exports.pageSize = 2`, feeds more than one page and compares the header and rows read back with `readExportTable` (`src/shared/export/testing`).

## Job queue

pg-boss lives in the application database. Rows that are sent by a pg-boss job (emails, SMS, staff notifications)
are written with their job in the same transaction: `JobQueueService.insert(queue, jobs)` in the owning
module's queue service joins the open one. There is no outbox for jobs.
- Every app role puts jobs into the queue, so a queue that cannot start fails the start, as the database does
  (`JobQueueService.onModuleInit`).
- Queues are created with `ensureQueue(boss, name, options)` (create, then apply changed options).
- Retention of a log (emails, SMS, staff notifications) is a cron of the owning module.

## NestJS modules

**Exports**
- Do not add a provider to `exports` until another module explicitly imports this module and needs that provider.
- If nothing imports a module, it exports nothing.

**Imports**
- Only import a module if a provider in the current module directly depends on something from it.
- Never import a module "just in case" or for transitive access — go through the module that owns the provider.

**Circular dependencies**
- Circular module references (`ModuleA` imports `ModuleB` imports `ModuleA`) are a design smell — restructure instead of using `forwardRef`.
- If a genuine circular dependency exists and cannot be avoided, use `forwardRef(() => Module)` on both sides and document why in a comment. This is the only case where a comment is warranted.
- If two modules constantly need each other, extract the shared logic into a third module that both import.

**General**
- Each module owns its own providers — never reach into another module's internals by importing its service directly without going through that module's public API (`exports`).

## Git conventions

Commit titles and branch names follow the same `type/slug` pattern:

- `fix/bug-title`
- `feature/feature-name`
- `refactor/refactor-topic`

Use lowercase kebab-case for the slug. The slug should be short and descriptive.

## Branches and pushes

`development` is always the most up-to-date branch: every commit in `stage`, `main` or any other shared branch must also be in `development`.

- Every push to another shared branch (`stage`, `main`, hotfixes included) must also push `development`, in one command: `git push --atomic <remote> <commit>:<branch> development:development`.
- Before the push, `git fetch` and check that the pushed commit is in local `development` and that `development` contains `origin/development`, `origin/stage` and `origin/main`. If not, merge them into `development` first. Never force-push to get there.
- Never commit or merge directly into `stage` or `main` past `development`.
- If `development` cannot be pushed, push nothing.
- After the push, `git fetch` and check that `origin/development` contains every pushed branch.
