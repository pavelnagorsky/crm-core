import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow, isInHistory } from '../../../shared/time/action-clock.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { DomainEventInput } from '../interfaces/domain-event-input.interface.js';
import { DomainEventType } from '../interfaces/domain-event-type.interface.js';

/** Locations whose brand the publisher remembers; a location never moves to another brand. */
const BRAND_CACHE_SIZE = 5_000;

/**
 * The one call a module makes when something happened: the event row and its audit entry join the
 * transaction of the change. Rolled back - neither exists; committed - the relay hands the event to
 * every subscriber, even after a crash.
 */
@Injectable()
export class DomainEventPublisher {
  private readonly brands = new Map<string, string>();

  constructor(
    private readonly audit: AuditService,
    private readonly db: DatabaseService,
  ) {}

  async publish<TData>(
    type: DomainEventType<TData>,
    input: DomainEventInput<TData>,
  ): Promise<string> {
    requireTransaction();
    const occurredAt = input.occurredAt ?? actionNow();
    const locationId = input.locationId ?? null;
    const brandId =
      input.brandId ?? (locationId ? await this.brandOf(locationId) : null);
    const event = await this.db.domainEvent.create({
      data: {
        type: type.type,
        version: type.version,
        brandId,
        locationId,
        actorId: input.actor.id ?? null,
        actorName: input.actor.name,
        actorRole: input.actor.role,
        subjectType: input.subject?.type ?? null,
        subjectId: input.subject?.id ?? null,
        subjectVersion: input.subject?.version ?? null,
        data: input.data as Prisma.InputJsonValue,
        occurredAt,
        deliverAt: input.deliverAt ?? null,
        history: isInHistory(),
      },
      select: { id: true },
    });
    if (input.audit) {
      if (!brandId)
        throw new Error(
          `Domain event ${type.type} has an audit entry but no brand or location`,
        );
      await this.audit.record({
        ...input.audit,
        brandId,
        locationId,
        occurredAt,
        actor: input.actor,
      });
    }
    return event.id;
  }

  /** Read once per location: the brand of a location does not change (F11). */
  private async brandOf(locationId: string): Promise<string | null> {
    const known = this.brands.get(locationId);
    if (known) return known;
    const location = await this.db.location.findUnique({
      where: { id: locationId },
      select: { brandId: true },
    });
    if (!location) return null;
    if (this.brands.size >= BRAND_CACHE_SIZE)
      this.brands.delete(this.brands.keys().next().value!);
    this.brands.set(locationId, location.brandId);
    return location.brandId;
  }
}
