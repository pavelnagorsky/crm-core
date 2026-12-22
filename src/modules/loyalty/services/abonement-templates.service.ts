import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  DurationMode,
  LoyaltyAccountStatus,
  OrderStatus,
  Prisma,
  ServiceStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import {
  auditSnapshot,
  auditSnapshotChanges,
} from '../../audit/utils/audit-snapshot.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ABONEMENT_TEMPLATE_INCLUDE } from '../constants/abonement-template.include.js';
import {
  AbonementSettingsUpdated,
  AbonementTemplateCreated,
  AbonementTemplateDeleted,
  AbonementTemplateUpdated,
} from '../events/loyalty.events.js';
import { AbonementCompositionPlan } from '../interfaces/abonement-composition-plan.interface.js';
import { AbonementSaleTerms } from '../interfaces/abonement-sale-terms.interface.js';
import { AbonementServiceMatch } from '../interfaces/abonement-service-match.interface.js';
import { AbonementTemplateData } from '../interfaces/abonement-template-data.interface.js';
import { AbonementTemplateInput } from '../interfaces/abonement-template-input.interface.js';
import { AbonementTemplateView } from '../interfaces/abonement-template-view.interface.js';
import { AbonementTemplateWithComposition } from '../interfaces/abonement-template-with-composition.interface.js';
import {
  abonementTemplateData,
  activeLines,
  activeLineServices,
  assertCompositionLevels,
  compositionMarks,
  matchTitle,
  planComposition,
  templateSaleCounters,
} from '../rules/abonement-template.rules.js';

type Tx = Prisma.TransactionClient;

const AUDIT_FIELDS = [
  'name',
  'price',
  'counterMode',
  'visits',
  'lines',
  'priceLevelIds',
  'validityValue',
  'validityUnit',
  'startMode',
  'startWithinDays',
  'freezeMaxTimes',
  'freezeMaxDays',
  'onSale',
] as const;

/**
 * Owns AbonementTemplate and its composition (docs/loyalty-stage3-api.md, section 2) and the
 * brand abonement settings. Services and levels are read by id through the composition relations.
 */
@Injectable()
export class AbonementTemplatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async list(
    brandId: string,
    includeOffSale: boolean,
  ): Promise<AbonementTemplateView[]> {
    const templates = await this.db.abonementTemplate.findMany({
      where: { brandId, ...(includeOffSale ? {} : { onSale: true }) },
      include: ABONEMENT_TEMPLATE_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return this.views(brandId, templates, null);
  }

  /**
   * «Новая продажа»: templates on sale with an active service in an active location of the
   * brand. Any location of the brand sells them; visit prices are the ones of this location.
   */
  async listForSale(locationId: string): Promise<AbonementTemplateView[]> {
    const location = await this.locations.findById(locationId);
    const templates = await this.db.abonementTemplate.findMany({
      where: {
        brandId: location.brandId,
        onSale: true,
        lines: { some: this.sellableLineWhere() },
      },
      include: ABONEMENT_TEMPLATE_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return this.views(location.brandId, templates, locationId);
  }

  async create(
    brandId: string,
    input: AbonementTemplateInput,
    actor: AuditActor,
  ): Promise<AbonementTemplateView> {
    const data = abonementTemplateData(input);
    const brandLocations = await this.locations.listByBrand(brandId);
    if (new Set(brandLocations.map((location) => location.currency)).size > 1)
      throw new AppException(
        ErrorCode.LOYALTY_CURRENCY_MIXED,
        HttpStatus.CONFLICT,
      );
    const plan = planComposition(null, data, new Set(), false);
    const template = await this.db.$transaction(async (tx) => {
      const serviceLocations = await this.checkComposition(
        tx,
        brandId,
        data,
        plan,
        null,
      );
      const created = await tx.abonementTemplate.create({
        data: { brandId, ...this.columns(data) },
      });
      await this.applyPlan(tx, created.id, plan, serviceLocations);
      const saved = await this.load(tx, created.id);
      await this.publish(
        tx,
        AbonementTemplateCreated,
        AuditEvent.ABONEMENT_TEMPLATE_CREATED,
        null,
        saved,
        actor,
      );
      return saved;
    });
    return (await this.views(brandId, [template], null))[0];
  }

  /**
   * Saves the template and its composition. 409 ABONEMENT_TEMPLATE_MODE_LOCKED for another
   * counter mode once it was sold. Sold abonements keep their price, visits and term.
   */
  async update(
    brandId: string,
    templateId: string,
    input: AbonementTemplateInput,
    actor: AuditActor,
  ): Promise<AbonementTemplateView> {
    const data = abonementTemplateData(input);
    const template = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "AbonementTemplate" WHERE id = ${templateId} FOR UPDATE`;
      const old = await this.findInBrand(brandId, templateId, tx);
      const plan = await this.plan(tx, old, data);
      const serviceLocations = await this.checkComposition(
        tx,
        brandId,
        data,
        plan,
        old,
      );
      await tx.abonementTemplate.update({
        where: { id: templateId },
        data: this.columns(data),
      });
      await this.applyPlan(tx, templateId, plan, serviceLocations);
      const saved = await this.load(tx, templateId);
      await this.publish(
        tx,
        AbonementTemplateUpdated,
        AuditEvent.ABONEMENT_TEMPLATE_UPDATED,
        old,
        saved,
        actor,
      );
      return saved;
    });
    return (await this.views(brandId, [template], null))[0];
  }

  /**
   * «У N проданных останется»: ACTIVE abonements that keep something the save would take out
   * of the template. Checks the body like a save, saves nothing.
   */
  async impact(
    brandId: string,
    templateId: string,
    input: AbonementTemplateInput,
  ): Promise<number> {
    const data = abonementTemplateData(input);
    const old = await this.findInBrand(brandId, templateId);
    const marks = compositionMarks(await this.plan(this.db, old, data));
    if (!marks.servicesOrLevels && !marks.lineIds.length) return 0;
    return this.db.loyaltyAccount.count({
      where: {
        status: LoyaltyAccountStatus.ACTIVE,
        abonement: { templateId },
        ...(marks.servicesOrLevels
          ? {}
          : { counters: { some: { templateLineId: { in: marks.lineIds } } } }),
      },
    });
  }

  /** 409 ABONEMENT_TEMPLATE_IN_USE when abonements of it were sold. */
  async delete(
    brandId: string,
    templateId: string,
    actor: AuditActor,
  ): Promise<void> {
    const template = await this.findInBrand(brandId, templateId);
    if (await this.db.abonementDetails.count({ where: { templateId } }))
      throw new AppException(
        ErrorCode.ABONEMENT_TEMPLATE_IN_USE,
        HttpStatus.CONFLICT,
      );
    await this.db.$transaction(async (tx) => {
      await tx.abonementTemplate.delete({ where: { id: templateId } });
      await this.publisher.publish(tx, AbonementTemplateDeleted, {
        brandId,
        actor,
        subject: { type: AuditEntity.ABONEMENT_TEMPLATE, id: templateId },
        data: { templateId },
        audit: {
          entityType: AuditEntity.ABONEMENT_TEMPLATE,
          entityId: templateId,
          eventType: AuditEvent.ABONEMENT_TEMPLATE_DELETED,
          actionType: AuditActionType.DELETE,
          payload: { title: template.name },
        },
      });
    });
  }

  /**
   * «Подберём по названию»: for each service of the brand, the ACTIVE service of `locationId`
   * with the same title, or null. A hint only.
   */
  async serviceMatches(
    brandId: string,
    serviceIds: readonly string[],
    locationId: string,
  ): Promise<AbonementServiceMatch[]> {
    const location = await this.locations.findById(locationId);
    if (location.brandId !== brandId)
      throw new NotFoundException('Location not found');
    const [sources, candidates] = await Promise.all([
      this.db.service.findMany({
        where: {
          id: { in: [...serviceIds] },
          location: { brandId, ...ACTIVE_LOCATION_WHERE },
        },
        select: { id: true, title: true },
      }),
      this.db.service.findMany({
        where: { locationId, status: ServiceStatus.ACTIVE },
        select: { id: true, title: true, locationId: true, status: true },
        orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const titles = new Map(
      sources.map((service) => [service.id, service.title]),
    );
    const byTitle = new Map<string, (typeof candidates)[number]>();
    for (const candidate of candidates) {
      const key = matchTitle(candidate.title);
      if (!byTitle.has(key)) byTitle.set(key, candidate);
    }
    return serviceIds.map((serviceId) => {
      const title = titles.get(serviceId);
      return {
        serviceId,
        match:
          title === undefined ? null : (byTitle.get(matchTitle(title)) ?? null),
      };
    });
  }

  /**
   * The template a location sells, as the terms its abonement copies. 404 for a template of
   * another brand, 409 ABONEMENT_TEMPLATE_NOT_ON_SALE { templateId } when it is off sale or
   * nothing in it can be booked.
   */
  async resolveForSale(
    locationId: string,
    templateId: string,
    tx?: Tx,
  ): Promise<AbonementSaleTerms> {
    const db = tx ?? this.db;
    const location = await this.locations.findById(locationId, tx);
    const template = await db.abonementTemplate.findFirst({
      where: { id: templateId, brandId: location.brandId },
      include: ABONEMENT_TEMPLATE_INCLUDE,
    });
    if (!template) throw new NotFoundException('Abonement template not found');
    const sellable = await db.abonementTemplateLine.count({
      where: { templateId, ...this.sellableLineWhere() },
    });
    if (!template.onSale || !sellable)
      throw new AppException(
        ErrorCode.ABONEMENT_TEMPLATE_NOT_ON_SALE,
        HttpStatus.CONFLICT,
        { templateId },
      );
    return {
      templateId: template.id,
      name: template.name,
      price: template.price,
      counterMode: template.counterMode,
      validityValue: template.validityValue,
      validityUnit: template.validityUnit,
      startMode: template.startMode,
      startWithinDays: template.startWithinDays,
      freezeMaxTimes: template.freezeMaxTimes,
      freezeMaxDays: template.freezeMaxDays,
      counters: templateSaleCounters(template, locationId),
    };
  }

  /**
   * A price level was deleted from its location (in the caller's transaction, before the
   * delete): templates that had it get the default level of that location, so sold abonements
   * keep its masters (docs/loyalty-stage3-api.md, «Состав»).
   */
  async replaceDeletedLevel(
    tx: Tx,
    priceLevelId: string,
    defaultLevelId: string,
  ): Promise<void> {
    const rows = await tx.abonementTemplateLevel.findMany({
      where: { priceLevelId },
      select: { templateId: true },
    });
    for (const { templateId } of rows)
      await tx.abonementTemplateLevel.upsert({
        where: {
          templateId_priceLevelId: { templateId, priceLevelId: defaultLevelId },
        },
        create: { templateId, priceLevelId: defaultLevelId },
        update: { removedAt: null },
      });
  }

  getNoShowWritesOff(brandId: string): Promise<boolean> {
    return this.brands.abonementNoShowWritesOff(brandId);
  }

  /** «Неявка списывает визит»: applies to no-shows marked after the save. */
  async setNoShowWritesOff(
    brandId: string,
    noShowWritesOff: boolean,
    actor: AuditActor,
  ): Promise<boolean> {
    await this.db.$transaction(async (tx) => {
      const before = await this.brands.setAbonementNoShowWritesOff(
        tx,
        brandId,
        noShowWritesOff,
      );
      if (before === noShowWritesOff) return;
      await this.publisher.publish(tx, AbonementSettingsUpdated, {
        brandId,
        actor,
        subject: { type: AuditEntity.BRAND, id: brandId },
        data: { noShowWritesOff },
        audit: {
          entityType: AuditEntity.BRAND,
          entityId: brandId,
          eventType: AuditEvent.ABONEMENT_SETTINGS_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            changes: [
              {
                field: 'abonementNoShowWritesOff',
                from: String(before),
                to: String(noShowWritesOff),
              },
            ],
          },
        },
      });
    });
    return noShowWritesOff;
  }

  /** A line with an ACTIVE service in an active location, both still in the template. */
  private sellableLineWhere(): Prisma.AbonementTemplateLineWhereInput {
    return {
      removedAt: null,
      services: {
        some: {
          removedAt: null,
          service: {
            status: ServiceStatus.ACTIVE,
            location: ACTIVE_LOCATION_WHERE,
          },
        },
      },
    };
  }

  private async plan(
    db: Tx,
    old: AbonementTemplateWithComposition,
    data: AbonementTemplateData,
  ): Promise<AbonementCompositionPlan> {
    const sales = await db.abonementDetails.count({
      where: { templateId: old.id },
    });
    if (sales && old.counterMode !== data.counterMode)
      throw new AppException(
        ErrorCode.ABONEMENT_TEMPLATE_MODE_LOCKED,
        HttpStatus.CONFLICT,
      );
    const soldLines = sales
      ? await db.abonementCounter.findMany({
          where: { templateLine: { templateId: old.id } },
          distinct: ['templateLineId'],
          select: { templateLineId: true },
        })
      : [];
    return planComposition(
      old,
      data,
      new Set(soldLines.flatMap((row) => row.templateLineId ?? [])),
      sales > 0,
    );
  }

  /**
   * Services are services of active brand locations; one the line did not have yet must be
   * ACTIVE. Levels are levels of the composition locations, each such location has one.
   * Returns the location of each service.
   */
  private async checkComposition(
    tx: Tx,
    brandId: string,
    data: AbonementTemplateData,
    plan: AbonementCompositionPlan,
    old: AbonementTemplateWithComposition | null,
  ): Promise<Map<string, string>> {
    const serviceIds = data.lines.flatMap((line) => line.serviceIds);
    const services = await tx.service.findMany({
      where: {
        id: { in: serviceIds },
        location: { brandId, ...ACTIVE_LOCATION_WHERE },
      },
      select: {
        id: true,
        locationId: true,
        status: true,
        durationMode: true,
      },
    });
    const byId = new Map(services.map((service) => [service.id, service]));
    const had = new Set(
      (old?.lines ?? []).flatMap((line) =>
        line.removedAt
          ? []
          : line.services
              .filter((row) => !row.removedAt)
              .map((row) => `${line.id}:${row.serviceId}`),
      ),
    );
    for (const line of plan.lines)
      for (const serviceId of line.serviceIds) {
        const service = byId.get(serviceId);
        // An hourly service is paid by the hour: no visit counter covers it.
        if (service?.durationMode === DurationMode.RANGE)
          throw new AppException(
            ErrorCode.ABONEMENT_HOURLY_SERVICE,
            HttpStatus.CONFLICT,
          );
        const kept = line.id !== null && had.has(`${line.id}:${serviceId}`);
        if (!service || (!kept && service.status !== ServiceStatus.ACTIVE))
          throw new AppException(
            ErrorCode.VALIDATION_ERROR,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: 'lines.serviceIds',
                error: 'services must be active services of the brand',
              },
            ],
          );
      }
    const levels = await tx.priceLevel.findMany({
      where: {
        id: { in: data.priceLevelIds },
        location: { brandId, ...ACTIVE_LOCATION_WHERE },
      },
      select: { id: true, locationId: true },
    });
    if (levels.length !== data.priceLevelIds.length)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'priceLevelIds',
            error: 'priceLevelIds must be levels of the brand locations',
          },
        ],
      );
    const serviceLocationIds = new Set(
      services.map((service) => service.locationId),
    );
    const withLevels = await tx.priceLevel.findMany({
      where: { locationId: { in: [...serviceLocationIds] } },
      select: { locationId: true },
      distinct: ['locationId'],
    });
    assertCompositionLevels(
      serviceLocationIds,
      levels,
      new Set(withLevels.map((row) => row.locationId)),
    );
    return new Map(services.map((service) => [service.id, service.locationId]));
  }

  private async applyPlan(
    tx: Tx,
    templateId: string,
    plan: AbonementCompositionPlan,
    serviceLocations: ReadonlyMap<string, string>,
  ): Promise<void> {
    const now = new Date();
    for (const line of plan.removedLines)
      if (line.mark)
        await tx.abonementTemplateLine.update({
          where: { id: line.id },
          data: { removedAt: now },
        });
      else await tx.abonementTemplateLine.delete({ where: { id: line.id } });
    for (const row of plan.removedServices) {
      const where = { lineId: row.lineId, serviceId: row.serviceId };
      if (row.mark)
        await tx.abonementTemplateLineService.updateMany({
          where,
          data: { removedAt: now },
        });
      else await tx.abonementTemplateLineService.deleteMany({ where });
    }
    for (const line of plan.lines) {
      const fields = {
        title: line.title,
        visits: line.visits,
        sortOrder: line.sortOrder,
        removedAt: null,
      };
      const lineId = line.id
        ? (
            await tx.abonementTemplateLine.update({
              where: { id: line.id },
              data: fields,
            })
          ).id
        : (
            await tx.abonementTemplateLine.create({
              data: { templateId, ...fields },
            })
          ).id;
      for (const serviceId of line.serviceIds)
        await tx.abonementTemplateLineService.upsert({
          where: { lineId_serviceId: { lineId, serviceId } },
          create: {
            lineId,
            serviceId,
            locationId: serviceLocations.get(serviceId)!,
          },
          update: { removedAt: null },
        });
    }
    for (const level of plan.removedLevels)
      if (level.mark)
        await tx.abonementTemplateLevel.update({
          where: {
            templateId_priceLevelId: {
              templateId,
              priceLevelId: level.priceLevelId,
            },
          },
          data: { removedAt: now },
        });
      else
        await tx.abonementTemplateLevel.delete({
          where: {
            templateId_priceLevelId: {
              templateId,
              priceLevelId: level.priceLevelId,
            },
          },
        });
    for (const priceLevelId of plan.levelIds)
      await tx.abonementTemplateLevel.upsert({
        where: { templateId_priceLevelId: { templateId, priceLevelId } },
        create: { templateId, priceLevelId },
        update: { removedAt: null },
      });
  }

  private columns(data: AbonementTemplateData) {
    return {
      name: data.name,
      price: data.price,
      counterMode: data.counterMode,
      visits: data.visits,
      validityValue: data.validityValue,
      validityUnit: data.validityUnit,
      startMode: data.startMode,
      startWithinDays: data.startWithinDays,
      freezeMaxTimes: data.freezeMaxTimes,
      freezeMaxDays: data.freezeMaxDays,
      onSale: data.onSale,
    } satisfies Prisma.AbonementTemplateUncheckedUpdateInput;
  }

  private async load(
    db: Tx,
    templateId: string,
  ): Promise<AbonementTemplateWithComposition> {
    return db.abonementTemplate.findUniqueOrThrow({
      where: { id: templateId },
      include: ABONEMENT_TEMPLATE_INCLUDE,
    });
  }

  private async findInBrand(
    brandId: string,
    templateId: string,
    tx?: Tx,
  ): Promise<AbonementTemplateWithComposition> {
    const template = await (tx ?? this.db).abonementTemplate.findFirst({
      where: { id: templateId, brandId },
      include: ABONEMENT_TEMPLATE_INCLUDE,
    });
    if (!template) throw new NotFoundException('Abonement template not found');
    return template;
  }

  private async views(
    brandId: string,
    templates: AbonementTemplateWithComposition[],
    saleLocationId: string | null,
  ): Promise<AbonementTemplateView[]> {
    if (!templates.length) return [];
    const ids = templates.map((template) => template.id);
    const [brandLocations, sold, active] = await Promise.all([
      this.locations.listByBrand(brandId),
      this.db.abonementDetails.groupBy({
        by: ['templateId'],
        where: {
          templateId: { in: ids },
          account: { order: { status: { not: OrderStatus.VOIDED } } },
        },
        _count: { _all: true },
      }),
      this.db.abonementDetails.groupBy({
        by: ['templateId'],
        where: {
          templateId: { in: ids },
          account: { status: LoyaltyAccountStatus.ACTIVE },
        },
        _count: { _all: true },
      }),
    ]);
    const names = new Map(
      brandLocations.map((location) => [location.id, location.name]),
    );
    const count = (rows: typeof sold) =>
      new Map(rows.map((row) => [row.templateId, row._count._all]));
    const soldBy = count(sold);
    const activeBy = count(active);
    const currency = brandLocations[0]?.currency ?? '';
    return templates.map((template) => {
      const locationIds = new Set(
        activeLines(template).flatMap((line) =>
          activeLineServices(line).map((service) => service.locationId),
        ),
      );
      const levels = template.levels
        .filter((row) => !row.removedAt)
        .map((row) => row.priceLevel)
        .sort(
          (a, b) =>
            Number(b.isDefault) - Number(a.isDefault) ||
            a.sortOrder - b.sortOrder ||
            a.name.localeCompare(b.name),
        );
      return {
        template,
        currency,
        soldCount: soldBy.get(template.id) ?? 0,
        activeCount: activeBy.get(template.id) ?? 0,
        visitPrices: new Map(
          templateSaleCounters(template, saleLocationId).map((counter) => [
            counter.templateLineId,
            counter.visitPrice,
          ]),
        ),
        locations: [...locationIds]
          .filter((id) => names.has(id))
          .map((id) => ({
            id,
            name: names.get(id)!,
            levels: levels
              .filter((level) => level.locationId === id)
              .map(({ id: levelId, name, isDefault }) => ({
                id: levelId,
                name,
                isDefault,
              })),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  }

  /** The event of a created or changed template; an update that changed nothing publishes none. */
  private async publish(
    tx: Tx,
    type: DomainEventType<{ templateId: string }>,
    eventType: AuditEvent,
    before: AbonementTemplateWithComposition | null,
    after: AbonementTemplateWithComposition,
    actor: AuditActor,
  ): Promise<void> {
    const snapshot = (template: AbonementTemplateWithComposition) =>
      auditSnapshot(
        {
          ...template,
          price: MoneyUtils.format(template.price),
          lines: activeLines(template)
            .map(
              (line) =>
                `${line.title}${line.visits ? ` × ${line.visits}` : ''}: ${activeLineServices(
                  line,
                )
                  .map((service) => service.title)
                  .join(', ')}`,
            )
            .join('; '),
          priceLevelIds: template.levels
            .filter((row) => !row.removedAt)
            .map((row) => row.priceLevelId)
            .sort()
            .join(','),
        },
        AUDIT_FIELDS,
      );
    const changes = before
      ? auditSnapshotChanges(snapshot(before), snapshot(after))
      : undefined;
    if (before && changes?.length === 0) return;
    await this.publisher.publish(tx, type, {
      brandId: after.brandId,
      actor,
      subject: { type: AuditEntity.ABONEMENT_TEMPLATE, id: after.id },
      data: { templateId: after.id },
      audit: {
        entityType: AuditEntity.ABONEMENT_TEMPLATE,
        entityId: after.id,
        eventType,
        actionType: before ? AuditActionType.MODIFY : AuditActionType.CREATE,
        payload: { title: after.name, changes },
      },
    });
  }
}
