import { Injectable } from '@nestjs/common';
import {
  AuditEntity,
  AuditEvent,
  GroupSession,
  LocationFeature,
  ServiceKind,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { DomainEventAudit } from '../../../domain-events/interfaces/domain-event-audit.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CreateGroupSessionDto } from '../../dto/create-group-session.dto.js';
import { CreatedGroupSessions } from '../../interfaces/created-group-sessions.interface.js';
import { SessionPlan } from '../../interfaces/session-plan.interface.js';
import { sessionInterval } from '../../rules/series-dates.rules.js';
import { GroupSessionEventsService } from '../events/group-session-events.service.js';
import { GroupSessionChecks } from './group-session-checks.service.js';
import { GroupSessionPlanner } from './group-session-planner.service.js';
import { GroupSessionStore } from './group-session-store.service.js';

/** One session or a weekly series with the sessions of its first weeks (tech plan, 6.1). */
@Injectable()
export class GroupSessionCreateService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
    private readonly planner: GroupSessionPlanner,
    private readonly checks: GroupSessionChecks,
    private readonly store: GroupSessionStore,
    private readonly events: GroupSessionEventsService,
  ) {}

  async create(
    locationId: string,
    dto: CreateGroupSessionDto,
    actor: AuditActor,
    now = new Date(),
  ): Promise<CreatedGroupSessions> {
    const [service] = await this.catalog.resolveServicesForBooking(locationId, [
      dto.serviceId,
    ]);
    if (service.kind !== ServiceKind.GROUP)
      throw new AppException(ErrorCode.GROUP_SESSION_SERVICE_NOT_GROUP);
    const { timezone } = await this.locations.getLocale(locationId);
    const startAt = new Date(dto.startAt);
    const date = TimeUtils.zonedDateStr(startAt, timezone);
    const place = {
      staffId: dto.staffId,
      startMinute: TimeUtils.dateToMinutes(startAt, timezone),
      durationMinutes: dto.durationMinutes ?? service.durationMinutes!,
      seats: dto.seats ?? service.groupSeats!,
    };
    const staffNames = await this.staff.namesByIds([dto.staffId]);

    return withTransactionRetry('group-session-create', () =>
      this.db.$transaction(
        async (tx) => {
          await this.locations.lockActive(tx, locationId);
          await this.locations.assertFeature(
            locationId,
            LocationFeature.GROUPS,
            tx,
          );
          await this.checks.assertPerforms(
            tx,
            locationId,
            service.id,
            dto.staffId,
          );
          const plan = dto.repeat
            ? await this.planner.series(
                tx,
                locationId,
                dto.repeat,
                date,
                TimeUtils.zonedDateStr(now, timezone),
              )
            : await this.planner.single(tx, locationId, date);
          const drafts = plan.dates.map((day) => ({
            staffId: place.staffId,
            seats: place.seats,
            seriesDate: plan.rule ? day : null,
            ...sessionInterval(
              day,
              place.startMinute,
              place.durationMinutes,
              timezone,
            ),
          }));
          await this.checks.holdStaffTime(tx, locationId, drafts, timezone);
          const owner = {
            locationId,
            serviceId: service.id,
            createdByUserId: actor.id ?? null,
          };
          const series = plan.rule
            ? await tx.groupSeries.create({
                data: { ...owner, ...place, ...plan.rule },
              })
            : null;
          const seriesId = series?.id ?? null;
          const sessions = await this.store.insert(
            tx,
            { ...owner, seriesId, openedAt: now },
            drafts,
          );
          // One journal entry per action: on the first session, with the rule of the series.
          const audit = this.audit(
            sessions[0],
            service.title,
            staffNames.get(dto.staffId) ?? '',
            plan.rule,
          );
          for (const [index, session] of sessions.entries())
            await this.events.created(
              tx,
              session,
              actor,
              index === 0 ? audit : null,
            );
          return { sessions, seriesId, closedDates: plan.closedDates };
        },
        { timeout: 30_000 },
      ),
    );
  }

  private audit(
    session: GroupSession,
    serviceTitle: string,
    staffName: string,
    rule: SessionPlan['rule'],
  ): DomainEventAudit {
    return {
      entityType: AuditEntity.GROUP_SESSION,
      entityId: session.id,
      eventType: AuditEvent.GROUP_SESSION_CREATED,
      actionType: AuditActionType.CREATE,
      payload: {
        serviceTitle,
        staffName,
        startAt: session.startAt.toISOString(),
        endAt: session.endAt.toISOString(),
        seats: session.seats,
        ...(rule && {
          weekdays: rule.weekdays,
          endsOn: rule.endsOn
            ? TimeUtils.dateOnlyStr(new Date(rule.endsOn))
            : null,
        }),
      },
    };
  }
}
