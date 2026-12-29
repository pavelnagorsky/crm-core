import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TeamBookingDraft, TeamBookingDraftStep } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DAYS_AHEAD } from '../constants/team-bot-booking.constants.js';
import { BookingDraftTextDto } from '../dto/booking-draft-text.dto.js';
import { ChangeBookingDraftDto } from '../dto/change-booking-draft.dto.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { DraftAnswer } from '../interfaces/draft-answer.interface.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import {
  keptDay,
  knownClient,
  newClient,
  openedStep,
  pickedDay,
  pickedService,
  pickedServices,
  pickedStaff,
  pickedTime,
  withoutClient,
} from '../rules/draft-answers.js';
import {
  chosenServices,
  isDurationOf,
  isHourly,
  performersOf,
} from '../rules/draft-services.js';
import { shownDayOf } from '../rules/draft-step.js';
import { typedMinutes } from '../rules/typed-minutes.js';
import { DraftClients } from './draft-clients.service.js';
import { DraftServiceChoice } from './draft-service-choice.service.js';
import { DraftTimes } from './draft-times.service.js';
import { DraftVisits } from './draft-visits.service.js';

const NOT_UNDERSTOOD = {
  data: null,
  extras: { notice: BookingDraftNotice.NOT_UNDERSTOOD },
} satisfies DraftAnswer;

const NOTHING = { data: null, extras: {} } satisfies DraftAnswer;

/** What a button or a text means on the step of the draft. */
@Injectable()
export class DraftAnswers {
  constructor(
    private readonly clients: ClientsService,
    private readonly draftClients: DraftClients,
    private readonly services: DraftServiceChoice,
    private readonly times: DraftTimes,
    private readonly visits: DraftVisits,
  ) {}

  async pressed(
    draft: TeamBookingDraft,
    dto: ChangeBookingDraftDto,
    context: DraftContext,
  ): Promise<DraftAnswer> {
    const { day, time, ...others } = dto;
    const given = Object.values(others).filter((value) => value !== undefined);
    if (given.length + (day || time ? 1 : 0) !== 1)
      throw new BadRequestException('Exactly one answer is expected');
    if (day || time) return this.date(day, time, draft, context);
    if (dto.clientId) {
      const { brandId } = context.location;
      if (!(await this.clients.findForBooking(brandId, dto.clientId)))
        throw new NotFoundException('Client not found');
      return { data: knownClient(dto.clientId), extras: {} };
    }
    if (dto.newClient)
      return {
        data: newClient({ name: draft.clientName, phone: draft.clientPhone }),
        extras: {},
      };
    if (dto.anonymous) return { data: withoutClient(), extras: {} };
    if (dto.serviceFirst)
      return { data: { serviceFirst: true, editing: null }, extras: {} };
    if (dto.lastVisit) return this.lastVisit(draft, context);
    if (dto.serviceId) return this.service(dto.serviceId, draft, context);
    if (dto.durationMinutes)
      return this.duration(dto.durationMinutes, draft, context);
    if (dto.step) return this.step(dto.step, draft, context);
    return this.staff(dto.staffId ?? null, draft, context);
  }

  async typed(
    draft: TeamBookingDraft,
    step: TeamBookingDraftStep,
    { text, day, time }: BookingDraftTextDto,
    context: DraftContext,
  ): Promise<DraftAnswer> {
    const minutes =
      step === TeamBookingDraftStep.DURATION ? typedMinutes(text) : null;
    // «2 часа» is a length here and an hour of the day elsewhere.
    if (minutes) return this.duration(minutes, draft, context);
    // «завтра в 15» is about the time on every step, it is not a client's name.
    if (day || time) {
      const isAsked =
        step === TeamBookingDraftStep.TIME ||
        step === TeamBookingDraftStep.CHECK;
      const answer = await this.date(day, time, draft, context, isAsked);
      return time && isAsked && answer.data
        ? {
            ...answer,
            extras: { misfit: BookingDraftNotice.NOT_FREE },
          }
        : answer;
    }
    switch (step) {
      case TeamBookingDraftStep.CLIENT:
        return this.draftClients.typed(draft, text, context);
      case TeamBookingDraftStep.SERVICE:
      case TeamBookingDraftStep.ADD_SERVICE: {
        const ids = this.services.typed(draft, text, context);
        if (ids.length === 1) return this.service(ids[0], draft, context);
        return {
          data: null,
          extras: ids.length
            ? { foundServiceIds: ids }
            : { notice: BookingDraftNotice.NOT_FOUND },
        };
      }
      case TeamBookingDraftStep.STAFF: {
        const start = text.trim().toLowerCase();
        const named = performersOf(context.catalog, draft.serviceIds).filter(
          ({ name }) => ` ${name.toLowerCase()}`.includes(` ${start}`),
        );
        return named.length === 1
          ? this.staff(named[0].id, draft, context)
          : NOT_UNDERSTOOD;
      }
      default:
        return NOT_UNDERSTOOD;
    }
  }

  /** `isAsked`: it answers the open step. Otherwise it is kept for its own. */
  private async date(
    day: string | undefined,
    time: string | undefined,
    draft: TeamBookingDraft,
    context: DraftContext,
    isAsked = true,
  ): Promise<DraftAnswer> {
    const { today } = context;
    if (day && day < today)
      return { data: null, extras: { notice: BookingDraftNotice.PAST } };
    if (day && day > TimeUtils.addDaysStr(today, DAYS_AHEAD))
      return NOT_UNDERSTOOD;
    const known =
      day ??
      shownDayOf(draft) ??
      (isAsked
        ? // The first day with free time is on the screen.
          (await this.times.view(draft, context)).times.day
        : null) ??
      today;
    if (!isAsked)
      return {
        data: time ? pickedTime(time, known) : keptDay(draft, known),
        extras: {},
      };
    return {
      data: time
        ? { ...pickedTime(time, known), editing: null }
        : { editing: null, ...pickedDay(draft, known) },
      extras: {},
    };
  }

  private async lastVisit(
    { clientId }: TeamBookingDraft,
    context: DraftContext,
  ): Promise<DraftAnswer> {
    const visit = clientId && (await this.visits.last(clientId, context));
    return visit
      ? {
          data: {
            ...pickedServices(visit.serviceIds),
            staffId: visit.staffId,
          },
          extras: { misfit: BookingDraftNotice.NO_FIT },
        }
      : {
          data: null,
          extras: { notice: BookingDraftNotice.SERVICE_GONE },
        };
  }

  private service(
    id: string,
    draft: TeamBookingDraft,
    context: DraftContext,
  ): DraftAnswer {
    // Its second press comes when the service is added already.
    if (draft.serviceIds.includes(id) && !draft.editing) return NOTHING;
    return this.services
      .offered(draft, context)
      .some((service) => service.id === id)
      ? {
          data: pickedService(draft, id),
          extras: { misfit: BookingDraftNotice.NO_FIT },
        }
      : { data: null, extras: { notice: BookingDraftNotice.SERVICE_GONE } };
  }

  private duration(
    minutes: number,
    draft: TeamBookingDraft,
    context: DraftContext,
  ): DraftAnswer {
    const hourly = hourlyOf(draft, context);
    return hourly && isDurationOf(hourly, minutes)
      ? {
          data: { durationMinutes: minutes, editing: null },
          extras: { misfit: BookingDraftNotice.NO_FIT },
        }
      : NOT_UNDERSTOOD;
  }

  private staff(
    staffId: string | null,
    draft: TeamBookingDraft,
    { catalog, ownStaffId }: DraftContext,
  ): DraftAnswer {
    if (ownStaffId) return { data: { editing: null }, extras: {} };
    const isThere =
      !staffId ||
      performersOf(catalog, draft.serviceIds).some(({ id }) => id === staffId);
    return isThere
      ? {
          data: pickedStaff(staffId),
          extras: { misfit: BookingDraftNotice.NO_FIT },
        }
      : { data: null, extras: { notice: BookingDraftNotice.STAFF_GONE } };
  }

  private step(
    step: TeamBookingDraftStep,
    draft: TeamBookingDraft,
    context: DraftContext,
  ): DraftAnswer {
    const isAbsent =
      (step === TeamBookingDraftStep.STAFF && !!context.ownStaffId) ||
      (step === TeamBookingDraftStep.DURATION && !hourlyOf(draft, context));
    return isAbsent ? NOTHING : { data: openedStep(draft, step), extras: {} };
  }
}

const hourlyOf = (
  { serviceIds }: TeamBookingDraft,
  { catalog }: DraftContext,
) => chosenServices(catalog, serviceIds).find(isHourly);
