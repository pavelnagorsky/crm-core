import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Client, Prisma, ReferralRewardState } from '@prisma/client';
import { actionNow } from '../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { CLIENT_AUDIT_FIELDS } from '../fields/client.fields.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { CreateClientDto } from '../dto/create-client.dto.js';
import { SetClientBanDto } from '../dto/set-client-ban.dto.js';
import { UpdateClientDto } from '../dto/update-client.dto.js';
import {
  ClientBanChanged,
  ClientCreated,
  ClientMailingsOptOutChanged,
  ClientReferralPending,
  ClientEmailFilled,
  ClientUpdated,
} from '../events/client.events.js';
import { ClientImportRow } from '../import/interfaces/client-import-row.interface.js';
import { AcquisitionSourceCount } from '../interfaces/acquisition-source-count.interface.js';
import { ClientAcquisition } from '../interfaces/client-acquisition.interface.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { editTrafficSource } from '../../booking-traffic/rules/traffic-source-edit.rules.js';
import { withNote } from '../rules/with-note.rules.js';
import { birthMonthDay } from '../rules/birth-month-day.rules.js';
import { ClientImportSummary } from '../interfaces/client-import-summary.interface.js';
import { ClientAcquisitionReadService } from '../../bookings/aggregates/services/client-acquisition-read.service.js';
import { ReferralInvalidReason } from '../enums/referral-invalid-reason.enum.js';
import { ClientReferral } from '../interfaces/client-referral.interface.js';
import { ClientReferralWrite } from '../interfaces/client-referral-write.interface.js';
import {
  isNewReferrer,
  referralWrite,
} from '../rules/client-referral.rules.js';
import { ClientMailingsState } from '../interfaces/client-mailings-state.interface.js';

const PHONE_LOOKUP_CHUNK = 500;
const IMPORT_INSERT_CHUNK = 200;

/** Of one search by a name. */
const NAME_MATCHES = 200;

/** The author of what the acquisition projection does on its own. */
const ACQUISITION_ACTOR: AuditActor = {
  name: 'Система',
  role: AuditActorRole.SYSTEM,
};

@Injectable()
export class ClientsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
    private readonly visits: ClientAcquisitionReadService,
  ) {}

  async importSummary(brandId: string): Promise<ClientImportSummary> {
    const result = await this.db.client.aggregate({
      where: {
        brandId,
        brand: ACTIVE_BRAND_WHERE,
        importedAt: { not: null },
      },
      _count: { _all: true },
      _max: { importedAt: true },
    });
    return {
      count: result._count._all,
      lastImportedAt: result._max.importedAt,
    };
  }

  async create(
    brandId: string,
    dto: CreateClientDto,
    actor: AuditActor,
  ): Promise<Client> {
    const source = this.acquisitionSourceWrite(null, dto);
    await this.assertReferrer(brandId, null, dto.referredById);
    let client: Client;
    try {
      client = await this.db.$transaction(async (tx) => {
        const created = await tx.client.create({
          data: {
            brandId,
            createdAt: actionNow(),
            ...this.buildClientFields(dto),
            ...source,
            ...referralWrite(
              { referredById: null, referralRewardState: null },
              dto.referredById,
              source.acquisitionSource,
              false,
              actionNow(),
            ),
            servicesDiscountPercent: dto.servicesDiscountPercent ?? null,
            productsDiscountPercent: dto.productsDiscountPercent ?? null,
          },
        });
        await this.publishCreated(tx, brandId, created, actor);
        return created;
      });
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) {
        throw new AppException(
          ErrorCode.CLIENT_PHONE_EXISTS,
          HttpStatus.CONFLICT,
        );
      }
      throw e;
    }
    return client;
  }

  async update(
    brandId: string,
    clientId: string,
    dto: UpdateClientDto,
    actor: AuditActor,
  ): Promise<Client> {
    const old = await this.findInBrand(brandId, clientId);
    const source = this.acquisitionSourceWrite(old, dto);
    await this.assertReferrer(brandId, clientId, dto.referredById);
    let client: Client;
    try {
      client = await this.db.$transaction(async (tx) => {
        const referral = await this.referralUpdate(
          tx,
          old,
          dto,
          source.acquisitionSource,
        );
        const updated = await tx.client.update({
          where: { id: clientId },
          data: {
            ...this.buildClientFields(dto),
            ...source,
            ...referral,
            // Omitted keeps a personal discount, null clears it.
            ...(dto.servicesDiscountPercent !== undefined && {
              servicesDiscountPercent: dto.servicesDiscountPercent,
            }),
            ...(dto.productsDiscountPercent !== undefined && {
              productsDiscountPercent: dto.productsDiscountPercent,
            }),
          },
        });
        if (referral.referralRewardState === ReferralRewardState.PENDING)
          await this.publishReferralPending(tx, brandId, clientId, actor);
        const changes = await this.withReferrerNames(
          tx,
          diffFields(old, updated, CLIENT_AUDIT_FIELDS),
          old,
          updated,
        );
        await this.publishUpdated(tx, brandId, clientId, changes, actor);
        return updated;
      });
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) {
        throw new AppException(
          ErrorCode.CLIENT_PHONE_EXISTS,
          HttpStatus.CONFLICT,
        );
      }
      throw e;
    }
    return client;
  }

  /** One more line of the note; null: it does not fit, nothing is written. */
  addNote(
    brandId: string,
    clientId: string,
    line: string,
    actor: AuditActor,
  ): Promise<Client | null> {
    return this.db.$transaction(async (tx) => {
      // Two notes at the same moment go one after another.
      await tx.$queryRaw`SELECT 1 FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;
      const old = await this.findInBrand(brandId, clientId, tx);
      const notes = withNote(old.notes, line);
      if (notes === null) return null;
      if (notes === old.notes) return old;
      const updated = await tx.client.update({
        where: { id: clientId },
        data: { notes },
      });
      const changes = diffFields(old, updated, CLIENT_AUDIT_FIELDS);
      await this.publishUpdated(tx, brandId, clientId, changes, actor);
      return updated;
    });
  }

  private async publishUpdated(
    tx: Prisma.TransactionClient,
    brandId: string,
    clientId: string,
    changes: AuditFieldChange[],
    actor: AuditActor,
  ): Promise<void> {
    if (!changes.length) return;
    await this.publisher.publish(tx, ClientUpdated, {
      brandId,
      actor,
      subject: { type: AuditEntity.CLIENT, id: clientId },
      data: { clientId },
      audit: {
        entityType: AuditEntity.CLIENT,
        entityId: clientId,
        eventType: AuditEvent.CLIENT_UPDATED,
        actionType: AuditActionType.MODIFY,
        payload: { changes },
      },
    });
  }

  async setBan(
    brandId: string,
    clientId: string,
    dto: SetClientBanDto,
    actor: AuditActor,
  ): Promise<void> {
    const old = await this.findInBrand(brandId, clientId);
    const banReason = dto.banned ? (dto.reason ?? '').trim() : null;
    if (dto.banned && !banReason) {
      throw new AppException(ErrorCode.BAD_REQUEST, HttpStatus.BAD_REQUEST);
    }

    const now = new Date();
    const bannedAt = dto.banned ? (old.bannedAt ?? now) : null;
    if ((old.bannedAt !== null) === dto.banned && old.banReason === banReason) {
      throw new AppException(
        ErrorCode.CLIENT_BAN_ALREADY_SET,
        HttpStatus.CONFLICT,
      );
    }

    await this.db.$transaction(async (tx) => {
      const client = await tx.client.update({
        where: { id: clientId },
        data: { bannedAt, banReason },
      });
      const changes = diffFields(old, client, CLIENT_AUDIT_FIELDS);
      if (changes.length === 0) return;
      await this.publisher.publish(tx, ClientBanChanged, {
        brandId,
        actor,
        subject: { type: AuditEntity.CLIENT, id: clientId },
        data: { clientId, banned: dto.banned },
        occurredAt: now,
        audit: {
          entityType: AuditEntity.CLIENT,
          entityId: clientId,
          eventType: AuditEvent.CLIENT_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: { changes },
        },
      });
    });
  }

  /**
   * «Не отправлять рассылки» (docs/mailings-api.md, sections 6 and 7): the staff in the client card
   * (`brandId` checked) or the client on the booking management page. Setting the state the client
   * is already in changes nothing and publishes nothing.
   */
  async setMailingsOptOut(
    clientId: string,
    optedOut: boolean,
    actor: AuditActor,
    brandId?: string,
  ): Promise<void> {
    const current = brandId
      ? await this.findInBrand(brandId, clientId)
      : await this.db.client.findFirst({
          where: { id: clientId, brand: ACTIVE_BRAND_WHERE },
        });
    if (!current) throw new NotFoundException('Client not found');
    if ((current.mailingsOptOutAt !== null) === optedOut) return;
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.client.updateMany({
        where: {
          id: clientId,
          mailingsOptOutAt: optedOut ? null : { not: null },
        },
        data: { mailingsOptOutAt: optedOut ? now : null },
      });
      if (count === 0) return;
      await this.publisher.publish(tx, ClientMailingsOptOutChanged, {
        brandId: current.brandId,
        actor,
        subject: { type: AuditEntity.CLIENT, id: clientId },
        data: { clientId, optedOut },
        occurredAt: now,
        audit: {
          entityType: AuditEntity.CLIENT,
          entityId: clientId,
          eventType: AuditEvent.CLIENT_MAILINGS_OPT_OUT_CHANGED,
          actionType: AuditActionType.MODIFY,
          payload: { optedOut },
        },
      });
    });
  }

  /** The brand of a client and whether it opted out of mailings; null for an unknown client. */
  async mailingsState(clientId: string): Promise<ClientMailingsState | null> {
    const client = await this.db.client.findUnique({
      where: { id: clientId },
      select: { brandId: true, mailingsOptOutAt: true },
    });
    return (
      client && {
        brandId: client.brandId,
        optedOut: client.mailingsOptOutAt !== null,
      }
    );
  }

  /** «Кто порекомендовал» of a client and the reward state; null for an unknown client. */
  async referralOf(
    tx: Prisma.TransactionClient,
    clientId: string,
  ): Promise<ClientReferral | null> {
    const client = await tx.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        firstName: true,
        referredById: true,
        referralRewardState: true,
      },
    });
    return client && { ...client, clientId: client.id };
  }

  /**
   * The referrer's reward moved (docs/loyalty-stage2-api.md, section 7): granted, refused by the
   * monthly limit or the program, or pending again. A client without a referrer is left alone.
   */
  async setReferralRewardState(
    tx: Prisma.TransactionClient,
    clientId: string,
    state: ReferralRewardState,
  ): Promise<void> {
    await tx.client.updateMany({
      where: { id: clientId, referredById: { not: null } },
      data: { referralRewardState: state },
    });
  }

  /** Referrers of these clients (any brand state), by id. */
  async referrers(
    referrerIds: readonly string[],
  ): Promise<
    Map<string, Pick<Client, 'id' | 'firstName' | 'lastName' | 'phone'>>
  > {
    if (!referrerIds.length) return new Map();
    const rows = await this.db.client.findMany({
      where: { id: { in: [...new Set(referrerIds)] } },
      select: { id: true, firstName: true, lastName: true, phone: true },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Clients of the brand among these ids with their names and contacts, by id; others are absent. */
  async contactsInBrand(
    brandId: string,
    clientIds: readonly string[],
  ): Promise<
    Map<
      string,
      Pick<Client, 'id' | 'firstName' | 'lastName' | 'phone' | 'email'>
    >
  > {
    if (!clientIds.length) return new Map();
    const rows = await this.db.client.findMany({
      where: {
        brand: ACTIVE_BRAND_WHERE,
        brandId,
        id: { in: [...new Set(clientIds)] },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
      },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Cards by the canonical phone. */
  async contactsByPhone(
    brandId: string,
    phones: readonly string[],
  ): Promise<Map<string, Pick<Client, 'id' | 'firstName' | 'lastName'>>> {
    if (!phones.length) return new Map();
    const rows = await this.db.client.findMany({
      where: {
        brand: ACTIVE_BRAND_WHERE,
        brandId,
        phone: { in: [...new Set(phones)] },
      },
      select: { id: true, firstName: true, lastName: true, phone: true },
    });
    return new Map(rows.map(({ phone, ...client }) => [phone, client]));
  }

  /** Clients whose first or last name has this text: enough of them to look through their chats. */
  findByName(
    brandId: string,
    text: string,
  ): Promise<Pick<Client, 'id' | 'phone'>[]> {
    const mode = Prisma.QueryMode.insensitive;
    return this.db.client.findMany({
      where: {
        brand: ACTIVE_BRAND_WHERE,
        brandId,
        // «Анна Ковалёва»: every word is in one of the two.
        AND: text.split(/\s+/).map((word) => ({
          OR: [
            { firstName: { contains: word, mode } },
            { lastName: { contains: word, mode } },
          ],
        })),
      },
      select: { id: true, phone: true },
      take: NAME_MATCHES,
    });
  }

  /** How many of these clients of the brand have an email. */
  countWithEmail(
    brandId: string,
    clientIds: readonly string[],
  ): Promise<number> {
    if (!clientIds.length) return Promise.resolve(0);
    return this.db.client.count({
      where: {
        brandId,
        id: { in: [...new Set(clientIds)] },
        email: { not: null },
      },
    });
  }

  async findById(clientId: string): Promise<Client> {
    const client = await this.db.client.findUnique({
      where: { brand: ACTIVE_BRAND_WHERE, id: clientId },
    });
    if (!client) throw new NotFoundException('Client not found');
    return client;
  }

  async findInBrand(
    brandId: string,
    clientId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<Client> {
    const client = await db.client.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: clientId, brandId },
    });
    if (!client) throw new NotFoundException('Client not found');
    return client;
  }

  async resolveForBooking(
    brandId: string,
    phone: string,
    firstName: string,
    lastName: string,
    email?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Client> {
    const where = { brandId_phone: { brandId, phone } };
    if (tx) {
      // No unique violation here: it would abort the caller's transaction.
      await tx.client.createMany({
        data: [
          {
            brandId,
            firstName,
            lastName,
            phone,
            email: email ?? null,
            createdAt: actionNow(),
          },
        ],
        skipDuplicates: true,
      });
      return tx.client.findUniqueOrThrow({ where });
    }
    try {
      return await this.db.client.upsert({
        where,
        update: {},
        create: { brandId, firstName, lastName, phone, email: email ?? null },
      });
    } catch (e: unknown) {
      // Two first bookings by a new phone at once: the one that lost the insert reads the winner.
      if (
        (e as { code?: string } | null)?.code !==
        PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
      )
        throw e;
      return this.db.client.findUniqueOrThrow({ where });
    }
  }

  /** An existing client of the brand picked for a booking; null when unknown or foreign. */
  findForBooking(
    brandId: string,
    clientId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Client | null> {
    return (tx ?? this.db).client.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: clientId, brandId },
    });
  }

  /**
   * Inside the booking transaction: saves an email typed for a client whose profile has none,
   * so it is kept only with the booking. A filled email, also one filled concurrently, is never
   * overwritten. Returns the email the profile holds afterwards.
   */
  async fillMissingEmail(
    clientId: string,
    email: string,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    await tx.client.updateMany({
      where: { id: clientId, email: null },
      data: { email },
    });
    const client = await tx.client.findUniqueOrThrow({
      where: { id: clientId },
      select: { email: true },
    });
    return client.email;
  }

  /** Audits an email saved by fillMissingEmail, in the same transaction. */
  async publishEmailFilled(
    tx: Prisma.TransactionClient,
    brandId: string,
    client: Client,
    email: string,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, ClientEmailFilled, {
      brandId,
      actor,
      subject: { type: AuditEntity.CLIENT, id: client.id },
      data: { clientId: client.id },
      audit: {
        entityType: AuditEntity.CLIENT,
        entityId: client.id,
        eventType: AuditEvent.CLIENT_UPDATED,
        actionType: AuditActionType.MODIFY,
        payload: {
          changes: diffFields(
            client,
            { ...client, email },
            CLIENT_AUDIT_FIELDS,
          ),
        },
      },
    });
  }

  /** The client the booking acquired; null when it acquired nobody. */
  async acquiredBy(
    bookingId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    const client = await tx.client.findUnique({
      where: { acquisitionBookingId: bookingId },
      select: { id: true },
    });
    return client?.id ?? null;
  }

  /**
   * The acquisition projection (docs/refactoring-plan.md, D9): the client is acquired by `first`,
   * its earliest booking that is not deleted, or by nothing. The booking's source becomes the
   * client's unless staff set one on the profile. Imported clients are never acquired. Writes
   * only what differs, so a repeated sync changes nothing.
   */
  async syncAcquisition(
    tx: Prisma.TransactionClient,
    clientId: string,
    first: ClientAcquisition | null,
  ): Promise<void> {
    const client = await tx.client.findUnique({ where: { id: clientId } });
    if (!client || client.importedAt) return;
    const followsBooking =
      client.acquisitionSourceFromBooking || client.acquisitionSource === null;
    const next = first
      ? {
          acquisitionBookingId: first.bookingId,
          acquiredAt: first.acquiredAt,
          ...(followsBooking && {
            acquisitionSource: first.source,
            acquisitionSourceDetail: first.detail,
            acquisitionSourceFromBooking: true,
          }),
        }
      : {
          acquisitionBookingId: null,
          acquiredAt: null,
          ...(client.acquisitionSourceFromBooking && {
            acquisitionSource: null,
            acquisitionSourceDetail: null,
            acquisitionSourceFromBooking: false,
          }),
        };
    const unchanged =
      client.acquisitionBookingId === next.acquisitionBookingId &&
      client.acquiredAt?.getTime() === next.acquiredAt?.getTime() &&
      (next.acquisitionSource === undefined ||
        (client.acquisitionSource === next.acquisitionSource &&
          client.acquisitionSourceDetail === next.acquisitionSourceDetail &&
          client.acquisitionSourceFromBooking ===
            next.acquisitionSourceFromBooking));
    const referral = await this.referralFromBooking(
      client,
      first,
      followsBooking,
    );
    if (unchanged && !referral) return;
    await tx.client.update({
      where: { id: clientId },
      data: { ...next, ...referral },
    });
    if (referral?.referralRewardState === ReferralRewardState.PENDING)
      await this.publishReferralPending(
        tx,
        client.brandId,
        clientId,
        ACQUISITION_ACTOR,
      );
  }

  private publishReferralPending(
    tx: Prisma.TransactionClient,
    brandId: string,
    clientId: string,
    actor: AuditActor,
  ): Promise<unknown> {
    return this.publisher.publish(tx, ClientReferralPending, {
      brandId,
      actor,
      subject: { type: AuditEntity.CLIENT, id: clientId },
      data: { clientId },
    });
  }

  /**
   * «Кто порекомендовал» of the first booking goes to a client who has no referrer yet and came by
   * the REFERRAL source (docs/loyalty-stage2-api.md, section 7). It only fills: a referrer set by
   * staff or an earlier booking is never replaced or cleared here. The first booking comes before
   * any other visit of the client, so the client is new by it: the reward is PENDING even when that
   * booking (or a later one) is already completed.
   */
  private referralFromBooking(
    client: Client,
    first: ClientAcquisition | null,
    followsBooking: boolean,
  ): ClientReferralWrite | null {
    const source = followsBooking ? first?.source : client.acquisitionSource;
    if (
      !first?.referredById ||
      client.referredById ||
      first.referredById === client.id ||
      source !== TrafficSource.REFERRAL
    )
      return null;
    return referralWrite(
      client,
      first.referredById,
      TrafficSource.REFERRAL,
      false,
      actionNow(),
    );
  }

  /** Clients of an active brand acquired in [from, to), per acquisition source. */
  async countAcquiredBySource(
    brandId: string,
    from: Date,
    to: Date,
  ): Promise<AcquisitionSourceCount[]> {
    const rows = await this.db.client.groupBy({
      by: ['acquisitionSource'],
      where: {
        brandId,
        brand: ACTIVE_BRAND_WHERE,
        acquiredAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
    return rows.map((row) => ({
      source: row.acquisitionSource as TrafficSource | null,
      count: row._count._all,
    }));
  }

  async findExistingPhones(
    brandId: string,
    phones: string[],
  ): Promise<Set<string>> {
    const existing = new Set<string>();
    if (phones.length === 0) return existing;

    for (let offset = 0; offset < phones.length; offset += PHONE_LOOKUP_CHUNK) {
      const found = await this.db.client.findMany({
        where: {
          brand: ACTIVE_BRAND_WHERE,
          brandId,
          phone: { in: phones.slice(offset, offset + PHONE_LOOKUP_CHUNK) },
        },
        select: { phone: true },
      });
      for (const client of found) existing.add(client.phone);
    }

    return existing;
  }

  async insertImported(
    brandId: string,
    rows: ClientImportRow[],
    actor: AuditActor,
  ): Promise<number> {
    let inserted = 0;
    const occurredAt = actionNow();

    for (let offset = 0; offset < rows.length; offset += IMPORT_INSERT_CHUNK) {
      // One transaction per chunk: its clients and their journal rows commit together.
      const created = await this.db.$transaction(async (tx) => {
        const clients = await tx.client.createManyAndReturn({
          data: rows.slice(offset, offset + IMPORT_INSERT_CHUNK).map((row) => ({
            brandId,
            firstName: row.firstName,
            lastName: row.lastName,
            phone: row.phone,
            email: row.email,
            birthDate: row.birthDate
              ? new Date(`${row.birthDate}T00:00:00.000Z`)
              : null,
            birthMonthDay: row.birthDate
              ? birthMonthDay(new Date(`${row.birthDate}T00:00:00.000Z`))
              : null,
            gender: row.gender,
            notes: row.notes,
            servicesDiscountPercent: row.servicesDiscountPercent,
            productsDiscountPercent: row.productsDiscountPercent,
            // Imported clients came before Klendo: their first booking here is not an acquisition.
            importedAt: occurredAt,
            createdAt: occurredAt,
          })),
          skipDuplicates: true,
          select: { id: true, firstName: true, lastName: true, phone: true },
        });
        for (const client of clients)
          await this.publishCreated(tx, brandId, client, actor, occurredAt);
        return clients;
      });
      inserted += created.length;
    }

    return inserted;
  }

  private async publishCreated(
    tx: Prisma.TransactionClient,
    brandId: string,
    client: Pick<Client, 'id' | 'firstName' | 'lastName' | 'phone'>,
    actor: AuditActor,
    occurredAt = actionNow(),
  ): Promise<void> {
    await this.publisher.publish(tx, ClientCreated, {
      brandId,
      actor,
      subject: { type: AuditEntity.CLIENT, id: client.id },
      data: { clientId: client.id },
      occurredAt,
      audit: {
        entityType: AuditEntity.CLIENT,
        entityId: client.id,
        eventType: AuditEvent.CLIENT_CREATED,
        actionType: AuditActionType.CREATE,
        payload: {
          fullName: `${client.firstName} ${client.lastName}`,
          phone: client.phone,
        },
      },
    });
  }

  /**
   * Source fields of a create (old is null) or an update: an omitted source is kept, a changed
   * source without a detail drops the old detail, and a detail needs a source. A source staff
   * changed stops following the first booking.
   */
  private acquisitionSourceWrite(
    old: Client | null,
    dto: CreateClientDto | UpdateClientDto,
  ): {
    acquisitionSource: TrafficSource | null;
    acquisitionSourceDetail: string | null;
    acquisitionSourceFromBooking?: false;
  } {
    const { source, detail } = editTrafficSource(
      {
        source: (old?.acquisitionSource as TrafficSource | null) ?? null,
        detail: old?.acquisitionSourceDetail ?? null,
      },
      dto.acquisitionSource,
      dto.acquisitionSourceDetail,
    );
    const changed =
      old !== null &&
      (source !== old.acquisitionSource ||
        detail !== old.acquisitionSourceDetail);
    return {
      acquisitionSource: source,
      acquisitionSourceDetail: detail,
      ...(changed && { acquisitionSourceFromBooking: false }),
    };
  }

  /** A referrer must be another client of the brand: 400 REFERRAL_INVALID otherwise. */
  private async assertReferrer(
    brandId: string,
    clientId: string | null,
    referredById: string | null | undefined,
  ): Promise<void> {
    if (!referredById) return;
    if (referredById === clientId)
      throw new AppException(
        ErrorCode.REFERRAL_INVALID,
        HttpStatus.BAD_REQUEST,
        {
          reason: ReferralInvalidReason.SELF,
        },
      );
    const referrer = await this.db.client.findFirst({
      where: { id: referredById, brandId },
      select: { id: true },
    });
    if (!referrer)
      throw new AppException(
        ErrorCode.REFERRAL_INVALID,
        HttpStatus.BAD_REQUEST,
        {
          reason: ReferralInvalidReason.OTHER_BRAND,
        },
      );
  }

  /** The referral columns of an update; a new referrer reads whether the client was here. */
  private async referralUpdate(
    tx: Prisma.TransactionClient,
    old: Client,
    dto: UpdateClientDto,
    source: TrafficSource | null,
  ): Promise<ClientReferralWrite> {
    const visited =
      source === TrafficSource.REFERRAL &&
      isNewReferrer(old.referredById, dto.referredById) &&
      (await this.visits.hasCompletedVisit(old.id, tx));
    return referralWrite(old, dto.referredById, source, visited, new Date());
  }

  /** The audit shows the referrer by name, not by id. */
  private async withReferrerNames(
    tx: Prisma.TransactionClient,
    changes: AuditFieldChange[],
    old: Client,
    updated: Client,
  ): Promise<AuditFieldChange[]> {
    if (!changes.some((change) => change.field === 'referredById'))
      return changes;
    const ids = [old.referredById, updated.referredById].filter(
      (id): id is string => id !== null,
    );
    const names = new Map(
      (
        await tx.client.findMany({
          where: { id: { in: ids } },
          select: { id: true, firstName: true, lastName: true },
        })
      ).map((row) => [row.id, `${row.firstName} ${row.lastName}`.trim()]),
    );
    const name = (id: string | null) => (id && names.get(id)) || '-';
    return changes.map((change) =>
      change.field === 'referredById'
        ? {
            ...change,
            from: name(old.referredById),
            to: name(updated.referredById),
          }
        : change,
    );
  }

  private buildClientFields(dto: CreateClientDto | UpdateClientDto) {
    const birthDate = dto.birthDate ? new Date(dto.birthDate) : null;
    return {
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
      email: dto.email ?? null,
      birthDate,
      birthMonthDay: birthMonthDay(birthDate),
      gender: dto.gender ?? null,
      notes: dto.notes ?? null,
    };
  }

  /**
   * The brand client with this phone (trimmed, as booking creation stores it), for the
   * discounts of an online visit before it is booked (docs/pricing-stage4-api.md).
   */
  findByPhoneForBooking(
    brandId: string,
    phone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Client | null> {
    return (tx ?? this.db).client.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, brandId, phone: phone.trim() },
    });
  }
}
