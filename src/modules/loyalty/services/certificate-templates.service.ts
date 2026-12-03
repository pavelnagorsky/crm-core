import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Location, OrderStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AUDIT_EVENT } from '../../audit/constants/audit.constants.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditLogEvent } from '../../audit/interfaces/audit-log-event.interface.js';
import {
  auditSnapshot,
  auditSnapshotChanges,
} from '../../audit/utils/audit-snapshot.js';
import { LocationService } from '../../location/services/location.service.js';
import { CertificateSaleTerms } from '../interfaces/certificate-sale-terms.interface.js';
import { CertificateTemplateData } from '../interfaces/certificate-template-data.interface.js';
import { CertificateTemplateInput } from '../interfaces/certificate-template-input.interface.js';
import { CertificateTemplateView } from '../interfaces/certificate-template-view.interface.js';
import { CertificateTemplateWithLocations } from '../interfaces/certificate-template-with-locations.interface.js';
import {
  certificateSaleAmount,
  certificateTemplateData,
} from '../rules/certificate-template.rules.js';

type Tx = Prisma.TransactionClient;

const TEMPLATE_INCLUDE = {
  locations: { select: { locationId: true } },
} satisfies Prisma.CertificateTemplateInclude;

const AUDIT_FIELDS = [
  'name',
  'amountType',
  'amount',
  'minAmount',
  'maxAmount',
  'validityValue',
  'validityUnit',
  'forServices',
  'forProducts',
  'allLocations',
  'locationIds',
  'terms',
  'onSale',
] as const;

/** Owns CertificateTemplate: brand templates of gift certificates (docs/loyalty-stage1-api.md, section 2). */
@Injectable()
export class CertificateTemplatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async list(
    brandId: string,
    includeOffSale: boolean,
  ): Promise<CertificateTemplateView[]> {
    const templates = await this.db.certificateTemplate.findMany({
      where: { brandId, ...(includeOffSale ? {} : { onSale: true }) },
      include: TEMPLATE_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return this.views(brandId, templates);
  }

  /**
   * Templates a location sells: on sale and valid at the location (all locations, or the
   * location is among its active ones).
   */
  async listForSale(locationId: string): Promise<CertificateTemplateView[]> {
    const location = await this.locations.findById(locationId);
    const templates = await this.db.certificateTemplate.findMany({
      where: {
        brandId: location.brandId,
        onSale: true,
        OR: [{ allLocations: true }, { locations: { some: { locationId } } }],
      },
      include: TEMPLATE_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return this.views(location.brandId, templates);
  }

  async create(
    brandId: string,
    input: CertificateTemplateInput,
    actor: AuditActor,
  ): Promise<CertificateTemplateView> {
    const data = certificateTemplateData(input);
    const brandLocations = await this.locations.listByBrand(brandId);
    if (new Set(brandLocations.map((location) => location.currency)).size > 1)
      throw new AppException(
        ErrorCode.CERTIFICATE_CURRENCY_MIXED,
        HttpStatus.CONFLICT,
      );
    this.assertBrandLocations(data, brandLocations);
    const template = await this.db.certificateTemplate.create({
      data: {
        brandId,
        ...this.columns(data),
        locations: {
          createMany: {
            data: data.locationIds.map((locationId) => ({ locationId })),
          },
        },
      },
      include: TEMPLATE_INCLUDE,
    });
    this.record(AuditEvent.CERTIFICATE_TEMPLATE_CREATED, null, template, actor);
    return (await this.views(brandId, [template]))[0];
  }

  async update(
    brandId: string,
    templateId: string,
    input: CertificateTemplateInput,
    actor: AuditActor,
  ): Promise<CertificateTemplateView> {
    const data = certificateTemplateData(input);
    const old = await this.findInBrand(brandId, templateId);
    this.assertBrandLocations(data, await this.locations.listByBrand(brandId));
    const template = await this.db.$transaction(async (tx) => {
      await tx.certificateTemplateLocation.deleteMany({ where: { templateId } });
      return tx.certificateTemplate.update({
        where: { id: templateId },
        data: {
          ...this.columns(data),
          locations: {
            createMany: {
              data: data.locationIds.map((locationId) => ({ locationId })),
            },
          },
        },
        include: TEMPLATE_INCLUDE,
      });
    });
    this.record(AuditEvent.CERTIFICATE_TEMPLATE_UPDATED, old, template, actor);
    return (await this.views(brandId, [template]))[0];
  }

  /** 409 CERTIFICATE_TEMPLATE_IN_USE when certificates of it were sold. */
  async delete(
    brandId: string,
    templateId: string,
    actor: AuditActor,
  ): Promise<void> {
    const template = await this.findInBrand(brandId, templateId);
    if ((await this.soldCounts([templateId])).get(templateId))
      throw new AppException(
        ErrorCode.CERTIFICATE_TEMPLATE_IN_USE,
        HttpStatus.CONFLICT,
      );
    await this.db.certificateTemplate.delete({ where: { id: templateId } });
    this.eventEmitter.emit(AUDIT_EVENT, {
      brandId,
      entityType: AuditEntity.CERTIFICATE_TEMPLATE,
      entityId: templateId,
      eventType: AuditEvent.CERTIFICATE_TEMPLATE_DELETED,
      actionType: AuditActionType.DELETE,
      occurredAt: new Date(),
      actor,
      payload: { title: template.name },
    } satisfies AuditLogEvent);
  }

  /**
   * The template a location sells, as the terms its certificate copies. 404 for a template of
   * another brand, 409 CERTIFICATE_TEMPLATE_NOT_ON_SALE when it is off sale or not valid at
   * the location (deleted locations do not count), 400 VALIDATION_ERROR `amount` for a RANGE
   * amount out of its bounds.
   */
  async resolveForSale(
    locationId: string,
    templateId: string,
    amount: string | null | undefined,
    tx?: Tx,
  ): Promise<CertificateSaleTerms> {
    const location = await this.locations.findById(locationId, tx);
    const template = await (tx ?? this.db).certificateTemplate.findFirst({
      where: { id: templateId, brandId: location.brandId },
      include: TEMPLATE_INCLUDE,
    });
    if (!template)
      throw new NotFoundException('Certificate template not found');
    const active = new Set(
      (await this.locations.listByBrand(location.brandId)).map(
        (brandLocation) => brandLocation.id,
      ),
    );
    const locationIds = template.allLocations
      ? []
      : template.locations
          .map((row) => row.locationId)
          .filter((id) => active.has(id));
    if (
      !template.onSale ||
      (!template.allLocations && !locationIds.includes(locationId))
    )
      throw new AppException(
        ErrorCode.CERTIFICATE_TEMPLATE_NOT_ON_SALE,
        HttpStatus.CONFLICT,
        { templateId },
      );
    return {
      templateId: template.id,
      name: template.name,
      amount: certificateSaleAmount(template, amount),
      validityValue: template.validityValue,
      validityUnit: template.validityUnit,
      forServices: template.forServices,
      forProducts: template.forProducts,
      allLocations: template.allLocations,
      locationIds,
      terms: template.terms,
    };
  }

  private async findInBrand(
    brandId: string,
    templateId: string,
  ): Promise<CertificateTemplateWithLocations> {
    const template = await this.db.certificateTemplate.findFirst({
      where: { id: templateId, brandId },
      include: TEMPLATE_INCLUDE,
    });
    if (!template)
      throw new NotFoundException('Certificate template not found');
    return template;
  }

  /** Locations of a template without allLocations are active locations of the brand. */
  private assertBrandLocations(
    data: CertificateTemplateData,
    brandLocations: readonly Location[],
  ): void {
    const active = new Set(brandLocations.map((location) => location.id));
    if (data.locationIds.some((id) => !active.has(id)))
      throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
        {
          field: 'locationIds',
          error: 'locationIds must be active locations of the brand',
        },
      ]);
  }

  private columns(data: CertificateTemplateData) {
    return {
      name: data.name,
      amountType: data.amountType,
      amount: data.amount,
      minAmount: data.minAmount,
      maxAmount: data.maxAmount,
      validityValue: data.validityValue,
      validityUnit: data.validityUnit,
      forServices: data.forServices,
      forProducts: data.forProducts,
      allLocations: data.allLocations,
      terms: data.terms,
      onSale: data.onSale,
    } satisfies Prisma.CertificateTemplateUncheckedUpdateInput;
  }

  private async views(
    brandId: string,
    templates: CertificateTemplateWithLocations[],
  ): Promise<CertificateTemplateView[]> {
    if (!templates.length) return [];
    const [brandLocations, sold] = await Promise.all([
      this.locations.listByBrand(brandId),
      this.soldCounts(templates.map((template) => template.id)),
    ]);
    const names = new Map(
      brandLocations.map((location) => [location.id, location.name]),
    );
    const currency = brandLocations[0]?.currency ?? '';
    return templates.map((template) => ({
      template,
      locations: template.allLocations
        ? []
        : template.locations
            .filter((row) => names.has(row.locationId))
            .map((row) => ({
              id: row.locationId,
              name: names.get(row.locationId)!,
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
      currency,
      soldCount: sold.get(template.id) ?? 0,
    }));
  }

  /**
   * Sold certificates per template. A voided sale voids all its certificates (they must be
   * untouched), so the ones of a VOIDED order do not count as sold.
   */
  private async soldCounts(templateIds: string[]): Promise<Map<string, number>> {
    const rows = await this.db.loyaltyAccount.groupBy({
      by: ['templateId'],
      where: {
        templateId: { in: templateIds },
        order: { status: { not: OrderStatus.VOIDED } },
      },
      _count: { _all: true },
    });
    return new Map(
      rows.flatMap((row) =>
        row.templateId ? [[row.templateId, row._count._all] as const] : [],
      ),
    );
  }

  private record(
    eventType: AuditEvent,
    before: CertificateTemplateWithLocations | null,
    after: CertificateTemplateWithLocations,
    actor: AuditActor,
  ): void {
    const snapshot = (template: CertificateTemplateWithLocations) =>
      auditSnapshot(
        {
          ...template,
          locationIds: template.locations
            .map((row) => row.locationId)
            .sort()
            .join(','),
        },
        AUDIT_FIELDS,
      );
    const changes = before
      ? auditSnapshotChanges(snapshot(before), snapshot(after))
      : undefined;
    if (before && changes?.length === 0) return;
    this.eventEmitter.emit(AUDIT_EVENT, {
      brandId: after.brandId,
      entityType: AuditEntity.CERTIFICATE_TEMPLATE,
      entityId: after.id,
      eventType,
      actionType: before ? AuditActionType.MODIFY : AuditActionType.CREATE,
      occurredAt: new Date(),
      actor,
      payload: { title: after.name, changes },
    } satisfies AuditLogEvent);
  }
}
