import { Injectable } from '@nestjs/common';
import {
  Client,
  StaffKind,
  TeamBookingDraft,
  TeamBookingDraftStatus,
  TeamBookingDraftStep,
} from '@prisma/client';
import { BookingCreateDraft } from '../../bookings/interfaces/booking-create-draft.interface.js';
import { BookingDraftDto } from '../dto/booking-draft.dto.js';
import { DraftUnfinishedDto } from '../dto/draft-unfinished.dto.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { BookingDraftViewStep } from '../enums/booking-draft-view-step.enum.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { DraftData } from '../interfaces/draft-data.type.js';
import { DraftExtras } from '../interfaces/draft-extras.interface.js';
import { staleAnswer } from '../rules/draft-staleness.js';
import {
  chosenServices,
  durationsOf,
  isHourly,
  performersOf,
} from '../rules/draft-services.js';
import { stepOf } from '../rules/draft-step.js';
import { BookingDraftRows } from './booking-draft-rows.service.js';
import { DraftChecks, refusalOf } from './draft-checks.service.js';
import { clientView, DraftClients } from './draft-clients.service.js';
import {
  DraftServiceChoice,
  serviceView,
} from './draft-service-choice.service.js';
import { DraftTimes } from './draft-times.service.js';

/** The draft as the bot draws it. What has become impossible since is asked again. */
@Injectable()
export class BookingDraftViews {
  constructor(
    private readonly rows: BookingDraftRows,
    private readonly clients: DraftClients,
    private readonly services: DraftServiceChoice,
    private readonly times: DraftTimes,
    private readonly checks: DraftChecks,
  ) {}

  /** Null: a parallel answer has changed, finished or dropped the draft. */
  async view(
    saved: TeamBookingDraft,
    context: DraftContext,
    extras: DraftExtras = {},
  ): Promise<BookingDraftDto | null> {
    if (saved.status === TeamBookingDraftStatus.DONE)
      return { ...blank(saved, context), step: BookingDraftViewStep.DONE };
    let draft: TeamBookingDraft | null = saved;
    let notice = extras.notice ?? null;
    const client = await this.clients.chosen(saved, context);
    const stale = staleAnswer(saved, client, context);
    if (stale) {
      draft = await this.rows.change(saved, stale.data, context.now);
      notice = stale.notice;
    }
    if (!draft) return null;
    let step = this.step(draft, context);
    if (step === TeamBookingDraftStep.CHECK) {
      const checked = await this.check(draft, context);
      if (!checked) return null;
      draft = checked.draft;
      if (checked.prepared)
        return {
          ...this.common(draft, client, context),
          step,
          notice,
          check: await this.checks.view(
            draft,
            checked.prepared,
            client,
            context,
          ),
        };
      notice = extras.misfit ?? BookingDraftNotice.TAKEN;
      step = this.step(draft, context);
    }
    return this.stepView(draft, step, notice, client, context, extras);
  }

  /** Something of it cannot be booked any more. */
  async isStale(
    draft: TeamBookingDraft,
    context: DraftContext,
  ): Promise<boolean> {
    const client = await this.clients.chosen(draft, context);
    return staleAnswer(draft, client, context) !== null;
  }

  step(
    draft: TeamBookingDraft,
    { catalog }: DraftContext,
  ): TeamBookingDraftStep {
    return stepOf(draft, {
      hourly: chosenServices(catalog, draft.serviceIds).some(isHourly),
    });
  }

  private async stepView(
    draft: TeamBookingDraft,
    step: TeamBookingDraftStep,
    notice: BookingDraftNotice | null,
    client: Client | null,
    context: DraftContext,
    extras: DraftExtras,
  ): Promise<BookingDraftDto> {
    const view = { ...this.common(draft, client, context), step, notice };
    switch (step) {
      case TeamBookingDraftStep.CLIENT:
        return {
          ...view,
          clients: this.clients.view(
            draft,
            extras,
            await this.unfinished(extras.unfinished ?? null, context),
          ),
        };
      case TeamBookingDraftStep.SERVICE:
      case TeamBookingDraftStep.ADD_SERVICE:
        return {
          ...view,
          catalog: await this.services.view(draft, context, extras),
        };
      case TeamBookingDraftStep.DURATION: {
        const hourly = chosenServices(context.catalog, draft.serviceIds).find(
          isHourly,
        );
        return { ...view, durations: hourly ? durationsOf(hourly) : [] };
      }
      case TeamBookingDraftStep.STAFF:
        return {
          ...view,
          team: performersOf(context.catalog, draft.serviceIds).map(
            ({ id, name }) => ({ id, name }),
          ),
        };
      default: {
        const { times, tooLong } = await this.times.view(draft, context);
        return {
          ...view,
          times,
          notice: notice ?? (tooLong ? BookingDraftNotice.TOO_LONG : null),
        };
      }
    }
  }

  /** What the person sees is kept: «Записать» books exactly it. Null: changed meanwhile. */
  private async check(
    draft: TeamBookingDraft,
    context: DraftContext,
  ): Promise<{
    draft: TeamBookingDraft;
    prepared: BookingCreateDraft | null;
  } | null> {
    let prepared: BookingCreateDraft | null = null;
    let data: DraftData | null;
    try {
      prepared = await this.checks.prepare(draft, context);
      const staffIds = prepared.items.map(({ staffId }) => staffId);
      const isSame =
        draft.total?.toFixed(2) === prepared.total &&
        staffIds.join() === draft.staffIds.join();
      data = isSame ? null : { staffIds, total: prepared.total };
    } catch (error) {
      if (refusalOf(error) !== BookingDraftNotice.TAKEN) throw error;
      data = { time: null };
    }
    const changed = data
      ? await this.rows.change(draft, data, context.now)
      : draft;
    return changed && { draft: changed, prepared };
  }

  private common(
    draft: TeamBookingDraft,
    client: Client | null,
    context: DraftContext,
  ): BookingDraftDto {
    const { catalog } = context;
    const staff = catalog.staff.find(({ id }) => id === draft.staffId);
    const services = chosenServices(catalog, draft.serviceIds);
    return {
      ...blank(draft, context),
      client: clientView(draft, client),
      services: services.map(serviceView),
      staff: staff ? { id: staff.id, name: staff.name } : null,
      performerKind:
        services[0]?.performerKind ?? staff?.kind ?? StaffKind.PERSON,
    };
  }

  private async unfinished(
    draft: TeamBookingDraft | null,
    context: DraftContext,
  ): Promise<DraftUnfinishedDto | null> {
    if (!draft) return null;
    // It may be of another business.
    const client =
      draft.locationId === context.location.id
        ? await this.clients.chosen(draft, context)
        : null;
    return {
      id: draft.id,
      client: clientView(draft, client)?.name ?? draft.clientName,
      day: draft.day,
      time: draft.time,
    };
  }
}

function blank(
  draft: TeamBookingDraft,
  { location, today }: DraftContext,
): BookingDraftDto {
  return {
    id: draft.id,
    version: draft.version,
    step: BookingDraftViewStep.CLIENT,
    notice: null,
    location: { id: location.id, name: location.name },
    today,
    client: null,
    services: [],
    durationMinutes: draft.durationMinutes,
    staff: null,
    performerKind: StaffKind.PERSON,
    day: draft.day,
    time: draft.time,
    messageId: draft.messageId,
    clients: null,
    catalog: null,
    durations: null,
    team: null,
    times: null,
    check: null,
    bookingId: draft.bookingId,
  };
}
