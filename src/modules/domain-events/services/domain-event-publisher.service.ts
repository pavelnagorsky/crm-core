import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../audit/services/audit.service.js';
import { DomainEventInput } from '../interfaces/domain-event-input.interface.js';
import { DomainEventType } from '../interfaces/domain-event-type.interface.js';

/**
 * The one call a module makes when something happened: the event row and its audit entry join the
 * transaction of the change. Rolled back - neither exists; committed - the relay hands the event to
 * every subscriber, even after a crash.
 */
@Injectable()
export class DomainEventPublisher {
  constructor(private readonly audit: AuditService) {}

  async publish<TData>(
    tx: Prisma.TransactionClient,
    type: DomainEventType<TData>,
    input: DomainEventInput<TData>,
  ): Promise<string> {
    const occurredAt = input.occurredAt ?? new Date();
    const locationId = input.locationId ?? null;
    const brandId =
      input.brandId ?? (locationId ? await this.brandOf(tx, locationId) : null);
    const event = await tx.domainEvent.create({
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
        data: input.data as Prisma.InputJsonValue,
        occurredAt,
      },
      select: { id: true },
    });
    if (input.audit) {
      if (!brandId)
        throw new Error(
          `Domain event ${type.type} has an audit entry but no brand or location`,
        );
      await this.audit.record(tx, {
        ...input.audit,
        brandId,
        locationId,
        occurredAt,
        actor: input.actor,
      });
    }
    return event.id;
  }

  private async brandOf(
    tx: Prisma.TransactionClient,
    locationId: string,
  ): Promise<string | null> {
    const location = await tx.location.findUnique({
      where: { id: locationId },
      select: { brandId: true },
    });
    return location?.brandId ?? null;
  }
}
