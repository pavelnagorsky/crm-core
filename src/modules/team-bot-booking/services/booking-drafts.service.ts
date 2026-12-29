import { HttpStatus, Injectable } from '@nestjs/common';
import {
  TeamBookingDraft,
  TeamBookingDraftStatus,
  TeamBookingDraftStep,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { DAYS_AHEAD } from '../constants/team-bot-booking.constants.js';
import { BookingDraftTextDto } from '../dto/booking-draft-text.dto.js';
import { BookingDraftDto } from '../dto/booking-draft.dto.js';
import { ChangeBookingDraftDto } from '../dto/change-booking-draft.dto.js';
import { DroppedBookingDraftDto } from '../dto/dropped-booking-draft.dto.js';
import { OpenBookingDraftDto } from '../dto/open-booking-draft.dto.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { DraftAnswer } from '../interfaces/draft-answer.interface.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { DraftData } from '../interfaces/draft-data.type.js';
import { DraftExtras } from '../interfaces/draft-extras.interface.js';
import { knownClient, pickedServices } from '../rules/draft-answers.js';
import { performersOf } from '../rules/draft-services.js';
import { BookingDraftContexts } from './booking-draft-contexts.service.js';
import { BookingDraftRows } from './booking-draft-rows.service.js';
import { BookingDraftViews } from './booking-draft-views.service.js';
import { DraftAnswers } from './draft-answers.service.js';
import { DraftChecks, refusalOf } from './draft-checks.service.js';
import { DraftVisits } from './draft-visits.service.js';

/** «Записать» of the team bot (docs/telegram-bot-api.md, «Making a booking»). */
@Injectable()
export class BookingDrafts {
  constructor(
    private readonly rows: BookingDraftRows,
    private readonly contexts: BookingDraftContexts,
    private readonly views: BookingDraftViews,
    private readonly answers: DraftAnswers,
    private readonly checks: DraftChecks,
    private readonly visits: DraftVisits,
  ) {}

  async open(
    dto: OpenBookingDraftDto,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<BookingDraftDto> {
    const context = await this.contexts.load(dto.locationId, token, now);
    const { draft, unfinished } = await this.rows.create(
      context.linkId,
      dto.locationId,
      await this.start(dto, context),
      now,
    );
    return this.show(draft, context, { unfinished });
  }

  async get(
    id: string,
    token: TokenPayloadDto,
    categoryId?: string,
    now = new Date(),
  ): Promise<BookingDraftDto> {
    const { draft, context } = await this.load(id, token, now);
    return this.show(draft, context, { categoryId });
  }

  /** One pressed button. */
  async change(
    id: string,
    dto: ChangeBookingDraftDto,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<BookingDraftDto> {
    const { draft, context } = await this.load(id, token, now);
    return draft.status === TeamBookingDraftStatus.DONE
      ? this.show(draft, context)
      : this.apply(
          draft,
          await this.answers.pressed(draft, dto, context),
          context,
        );
  }

  /** A text for the draft the person was busy with last; 404 when there is none. */
  async typed(
    dto: BookingDraftTextDto,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<BookingDraftDto> {
    const current = await this.rows.findCurrent(token.sub, now);
    if (!current) gone();
    const { draft, context } = await this.load(current.id, token, now);
    return this.apply(
      draft,
      await this.answers.typed(
        draft,
        this.views.step(draft, context),
        dto,
        context,
      ),
      context,
    );
  }

  async setMessage(
    id: string,
    messageId: number,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<void> {
    const { draft } = await this.load(id, token, now);
    await this.rows.setMessage(draft, messageId, now);
  }

  /**
   * Books what the check showed. A repeated press answers with the same booking; an older check, a taken time, another
   * price or master books nothing and shows the draft again.
   */
  async save(
    id: string,
    version: number,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<BookingDraftDto> {
    const { draft, context } = await this.load(id, token, now);
    if (
      draft.status === TeamBookingDraftStatus.DONE ||
      draft.version !== version ||
      this.views.step(draft, context) !== TeamBookingDraftStep.CHECK ||
      (await this.views.isStale(draft, context))
    )
      return this.show(draft, context);
    let bookingId: string;
    try {
      bookingId = await this.checks.save(draft, context);
    } catch (error) {
      // A parallel press has made it, or the draft was not closed after its booking.
      const made = await this.checks.made(draft);
      if (made) return this.done(draft, made, context);
      const notice = refusalOf(error);
      if (!notice) throw error;
      return this.apply(
        draft,
        {
          data: notice === BookingDraftNotice.TAKEN ? { time: null } : null,
          extras: { notice },
        },
        context,
      );
    }
    return this.done(draft, bookingId, context);
  }

  /** «Не записывать»; a booked one answers with its booking, which stays. */
  drop(id: string, token: TokenPayloadDto): Promise<DroppedBookingDraftDto> {
    return this.rows.drop(id, token.sub);
  }

  /** «Отмена» as a text; 404 when nothing is being booked. */
  async dropCurrent(
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<DroppedBookingDraftDto> {
    const current = await this.rows.findCurrent(token.sub, now);
    if (!current) gone();
    return this.rows.drop(current.id, token.sub);
  }

  private async done(
    draft: TeamBookingDraft,
    bookingId: string,
    context: DraftContext,
  ): Promise<BookingDraftDto> {
    await this.rows.finish(draft.id, bookingId);
    return this.show(
      { ...draft, status: TeamBookingDraftStatus.DONE, bookingId },
      context,
    );
  }

  private async load(
    id: string,
    token: TokenPayloadDto,
    now: Date,
  ): Promise<{ draft: TeamBookingDraft; context: DraftContext }> {
    const locationId = await this.rows.locationOf(id, token.sub);
    if (!locationId) gone();
    const context = await this.contexts.load(locationId, token, now);
    const draft = await this.rows.find(id, context.linkId, now);
    if (!draft) gone();
    return { draft: forPerson(draft, context), context };
  }

  private async apply(
    draft: TeamBookingDraft,
    { data, extras }: DraftAnswer,
    context: DraftContext,
  ): Promise<BookingDraftDto> {
    const changed = data
      ? await this.rows.change(draft, data, context.now)
      : draft;
    return changed
      ? this.show(forPerson(changed, context), context, extras)
      : this.finished(draft.id, context);
  }

  private async show(
    draft: TeamBookingDraft,
    context: DraftContext,
    extras?: DraftExtras,
  ): Promise<BookingDraftDto> {
    return (
      (await this.views.view(draft, context, extras)) ??
      (await this.finished(draft.id, context))
    );
  }

  /** A parallel press has changed, booked or dropped it. */
  private async finished(
    id: string,
    context: DraftContext,
  ): Promise<BookingDraftDto> {
    const draft = await this.rows.find(id, context.linkId, context.now);
    const view = draft && (await this.views.view(draft, context));
    if (!view) gone();
    return view;
  }

  private async start(
    dto: OpenBookingDraftDto,
    context: DraftContext,
  ): Promise<DraftData> {
    const { today, catalog, ownStaffId } = context;
    const booking = dto.bookingId
      ? await this.visits.booking(dto.bookingId, context)
      : null;
    const repeated = booking && this.visits.repeated(booking, context);
    const clientId = dto.clientId ?? booking?.clientId;
    const isAhead =
      !!dto.day &&
      dto.day >= today &&
      dto.day <= TimeUtils.addDaysStr(today, DAYS_AHEAD);
    const staffId =
      ownStaffId ??
      repeated?.staffId ??
      performersOf(catalog, []).find(({ id }) => id === dto.staffId)?.id ??
      null;
    return {
      ...(clientId && knownClient(clientId)),
      ...(repeated && pickedServices(repeated.serviceIds)),
      staffId,
      ...(isAhead && {
        day: dto.day,
        ...(dto.from && dto.to && { windowFrom: dto.from, windowTo: dto.to }),
      }),
    };
  }
}

/** The right of the person is as it is now: with their own bookings only the master is always they. */
function forPerson(
  draft: TeamBookingDraft,
  { ownStaffId }: DraftContext,
): TeamBookingDraft {
  return ownStaffId ? { ...draft, staffId: ownStaffId } : draft;
}

function gone(): never {
  throw new AppException(ErrorCode.BOOKING_DRAFT_GONE, HttpStatus.NOT_FOUND);
}
