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

Money: in emails and SMS to clients a whole amount has no kopecks («45 BYN») and a fractional one has two digits («45,50 BYN»). Staff-facing text (audit, exports, reports) always shows two digits. Use the shared formatters in `src/shared/money/money.utils.ts`, never ad hoc `toFixed`.

## Regular expressions

- Never define regex patterns inline in DTOs or decorators.
- Add them to `src/shared/regular-expressions.ts` and import from there.

## Prisma error codes

- Never use raw Prisma error strings. Use `PrismaErrorCode` from `src/shared/database/prisma-error-codes.ts`:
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

## Architecture: layers and domain ownership

Each module owns its domain. Data access for a given entity lives only in the service that owns it:
- `StaffService` — owns `staff`, `staffShift`, `staffService` tables.
- `CalendarService` — owns `calendarEvent`, `calendarEventCancelledOccurrence` tables.
- `ClientsService` — owns `client` table.
- `BookingCreateService` — owns `business`, `service`, `booking` tables. All other data comes through injected services.

**Never query another domain's tables directly.** If `BookingCreateService` needs shift or calendar event data, it calls `CalendarService` or `StaffService` — never touches those tables itself.

**`CalendarComputeService` is a private computation helper for `CalendarModule` only.** No other module imports or injects it. Slot/availability logic is exposed through `CalendarService` as the public API.

**Computation services** (e.g. `CalendarComputeService`) handle pure logic — no DB access, no cross-module calls. They are private to their module and never exported.

**Service method contracts:**
- Expose named domain operations with clear intent (e.g. `isSlotFree`, `resolveForBooking`). Do not expose raw query helpers or internal methods.
- Cross-domain data needs are satisfied by calling the owning service, not by importing that service's DB model or querying its tables.
- Exception: a transactional re-check that must run inside an open `$transaction` may pass already-fetched entities to a pure computation method. Mark the call site with a comment explaining the reason.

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
  them: it publishes its event with `DomainEventPublisher.publish(tx, ...)` and nothing else.
- **A subscriber syncs to the current state, it does not add.** It recomputes what should be there from the source
  (the visit, the sale) and writes the difference, so a repeated or reordered event gives the same result.
- **A subscriber never vetoes.** It cannot show an error to anyone, and a throwing subscriber ends as a lost event.
  Example: payroll corrections for a closed period go on today with the original date kept, they are never refused.
  Rows of a closed period never change; a correction is its own row with a reason and an optional note for the
  staff member.
- **Every path that changes a visit, sale or payment publishes an event.** A new path without one is a bug; tests
  check each path.
- **Delivery:** the relay wakes on `NOTIFY` from a trigger on `DomainEvent` (fallback poll every 10 s); delayed
  reactions use `publish(..., { deliverAt })`; every subscriber queue has `<queue>.dead-letter`, replay with
  `yarn events:replay`. Subscribers that care about order take `withSubjectLock(tx, subject)`.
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

    constructor(items: MyItemDto[], page: number, pageSize: number, totalItems: number, isExport = false) {
      super(page, pageSize, totalItems, isExport);
      this.items = items;
    }
  }

  // controller
  @ApiOkResponse({ type: ApiResponse(MySearchResponseDto) })
  async search(...): Promise<BaseResponseDto<MySearchResponseDto>> {
    const { items, totalItems } = await this.myService.search(businessId, dto);
    return BaseResponseDto.success(
      new MySearchResponseDto(items.map(MyItemDto.fromEntity), dto.page, dto.pageSize, totalItems, dto.isExport),
    );
  }
  ```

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
