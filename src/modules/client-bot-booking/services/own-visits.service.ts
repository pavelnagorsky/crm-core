import { Injectable, Logger } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import {
  LATE_AFTER_MS,
  statusAfterClientMove,
} from '../../bookings/rules/booking-client.rules.js';
import { BookingClientService } from '../../bookings/services/booking-client.service.js';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { BookingMessageKind } from '../../client-notifications/telegram/enums/booking-message-kind.enum.js';
import { bookingMessageDraft } from '../../client-notifications/telegram/rules/booking-message-draft.js';
import { visitActions } from '../../client-notifications/telegram/rules/visit-buttons.js';
import { LocationService } from '../../location/services/location.service.js';
import { SHOWN_VISITS } from '../constants/client-bot-booking.constants.js';
import { DraftRefusal } from '../enums/draft-refusal.enum.js';
import { DraftStep } from '../interfaces/draft-step.interface.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { MoveTarget } from '../interfaces/move-target.interface.js';
import { OwnVisit } from '../interfaces/own-visit.interface.js';
import { changeRefusal, isAhead } from '../rules/change-refusal.js';
import { closestDay } from '../rules/closest-day.js';
import { draftRefusal } from '../rules/draft-refusal.js';
import {
  cancelQuestion,
  changedMeanwhileScreen,
  failedChangeScreen,
  guestPageScreen,
  moveQuestion,
  moreVisitsScreen,
  moveTimesAnswer,
  noVisitsScreen,
  ownVisitScreen,
  phoneForVisitsScreen,
  refusedChangeScreen,
} from '../rules/own-visit-screens.js';
import { testDoneScreen } from '../rules/visit-screens.js';
import { BotFreeTime } from './bot-free-time.service.js';
import { BotGuestPage } from './bot-guest-page.service.js';
import { BotGuests } from './bot-guests.service.js';
import { BotPlaces } from './bot-places.service.js';

/**
 * «Мои записи»: shown, moved and cancelled by the rules of the page of the booking. Every step finds the booking among
 * those of the person again: a button lives longer than the right to press it.
 */
@Injectable()
export class OwnVisits {
  private readonly logger = new Logger(OwnVisits.name);

  constructor(
    private readonly guests: BotGuests,
    private readonly places: BotPlaces,
    private readonly visits: ClientVisitsReadService,
    private readonly bookings: BookingClientService,
    private readonly freeTime: BotFreeTime,
    private readonly locations: LocationService,
    private readonly messages: ClientBotMessages,
    private readonly guestPage: BotGuestPage,
  ) {}

  async list(step: DraftStep): Promise<void> {
    const { chat, dialogId, now } = step;
    const say = (answer: Pick<ClientBotAnswer, 'screen' | 'bookingId'>) =>
      this.messages.answer(chat.id, { ...answer, dialogId });
    const guest = await this.guests.of(chat, now);
    const { phone, visits } = guest;
    // A visit that has just begun is there for those who are late.
    const upcoming = await this.visits.upcoming(
      visits,
      SHOWN_VISITS + 1,
      new Date(now.getTime() - LATE_AFTER_MS),
    );
    // One after another: the nearest stays above.
    for (const booking of upcoming.slice(0, SHOWN_VISITS))
      await say({
        screen: ownVisitScreen(await this.withPlace(booking, now), now),
        bookingId: booking.id,
      });
    if (upcoming.length > SHOWN_VISITS)
      await say({ screen: moreVisitsScreen() });
    if (!phone)
      await say({
        screen: phoneForVisitsScreen(
          await this.guestPage.publicUrl(chat.bot.brandId),
          upcoming.length > 0,
        ),
      });
    else if (!upcoming.length) await say({ screen: noVisitsScreen(phone) });
    const pageUrl = await this.guestPage.urlFor(guest);
    if (pageUrl) await say({ screen: guestPageScreen(pageUrl) });
  }

  /** Null: there is no such booking of this person. */
  async find(
    { chat, now }: Pick<DraftStep, 'chat' | 'now'>,
    bookingId: string,
  ): Promise<OwnVisit | null> {
    const { visits } = await this.guests.of(chat, now);
    const booking = await this.visits.find(visits, bookingId);
    return booking && this.withPlace(booking, now);
  }

  /** False here and below: there is no such booking of this person. */
  async show(step: DraftStep, bookingId: string): Promise<boolean> {
    return this.withVisit(step, bookingId, async (visit) =>
      this.answer(step, visit, { screen: ownVisitScreen(visit, step.now) }),
    );
  }

  async offerMove(
    step: DraftStep,
    bookingId: string,
    wish: FreeTimeWish = {},
  ): Promise<boolean> {
    return this.withChangeable(step, bookingId, 'move', async (visit) =>
      this.moveTimes(step, visit, {
        ...wish,
        from:
          wish.from ??
          TimeUtils.zonedDateStr(visit.booking.startAt, visit.place.timezone),
      }),
    );
  }

  async askMove(
    step: DraftStep,
    bookingId: string,
    to: MoveTarget,
    isPriceNew = false,
  ): Promise<boolean> {
    return this.withChangeable(
      step,
      bookingId,
      'move',
      async (visit, waitsAgain) =>
        this.answer(
          step,
          visit,
          moveQuestion(visit, to, waitsAgain, step.now, isPriceNew),
        ),
    );
  }

  async move(
    step: DraftStep,
    bookingId: string,
    to: MoveTarget,
  ): Promise<boolean> {
    const tellMoved = () =>
      this.tell(step, bookingId, (status) =>
        status === BookingStatus.PENDING
          ? BookingMessageKind.MOVE_REQUESTED
          : BookingMessageKind.MOVED,
      );
    return this.withVisit(step, bookingId, async (visit) => {
      // Pressed twice: the new time may be too close to be changed again.
      if (isMovedTo(visit, to, step.now)) return tellMoved();
      return this.change(step, visit, 'move', async () => {
        if (step.isTest) return this.answerTest(step, visit);
        try {
          await this.bookings.rescheduleByClient(
            visit.booking,
            to.sessionId
              ? { groupSessionId: to.sessionId, expectedTotal: to.total }
              : { startAt: to.startAt, expectedTotal: to.total },
            { viaBot: true },
          );
        } catch (error) {
          const fresh = await this.reread(step, visit);
          if (isMovedTo(fresh, to, step.now)) return tellMoved();
          return this.failMove(step, fresh, to, error);
        }
        await tellMoved();
      });
    });
  }

  async askCancel(step: DraftStep, bookingId: string): Promise<boolean> {
    return this.withChangeable(step, bookingId, 'cancel', async (visit) =>
      this.answer(step, visit, { screen: cancelQuestion(visit, step.now) }),
    );
  }

  async cancel(step: DraftStep, bookingId: string): Promise<boolean> {
    const tellCancelled = () =>
      this.tell(step, bookingId, () => BookingMessageKind.CANCELLED);
    return this.withVisit(step, bookingId, async (visit) => {
      // Pressed twice, or the first press was cut short after the booking was cancelled.
      if (isCancelled(visit)) return tellCancelled();
      return this.change(step, visit, 'cancel', async () => {
        if (step.isTest) return this.answerTest(step, visit);
        try {
          await this.bookings.cancelByClient(visit.booking, {});
        } catch (error) {
          const fresh = await this.reread(step, visit);
          if (isCancelled(fresh)) return tellCancelled();
          return this.fail(step, fresh, error, 'cancel');
        }
        await tellCancelled();
      });
    });
  }

  private async moveTimes(
    step: DraftStep,
    visit: OwnVisit,
    wish: FreeTimeWish,
    title?: string,
  ): Promise<void> {
    const { booking, place } = visit;
    let found: Awaited<ReturnType<typeof closestDay>>;
    try {
      found = await closestDay(
        wish,
        { timezone: place.timezone, now: step.now },
        (attempt) =>
          this.freeTime.findForMove(place, booking, attempt, step.now),
      );
    } catch (error) {
      return this.fail(step, visit, error, 'move');
    }
    await this.answer(
      step,
      visit,
      moveTimesAnswer(
        visit,
        found,
        step.now,
        title ?? found?.instead ?? undefined,
      ),
    );
  }

  private async failMove(
    step: DraftStep,
    visit: OwnVisit,
    to: MoveTarget,
    error: unknown,
  ): Promise<void> {
    const wish = {
      from: to.startAt.slice(0, 10),
      near: TimeUtils.hhmmToMinutes(to.startAt.slice(11, 16)),
    };
    switch (draftRefusal(error)) {
      case DraftRefusal.TAKEN:
        return this.moveTimes(step, visit, wish, 'Это время уже заняли');
      case DraftRefusal.PRICE: {
        let day: FreeDay | null;
        try {
          day = await this.freeTime.findForMove(
            visit.place,
            visit.booking,
            { ...wish, only: true },
            step.now,
          );
        } catch (failure) {
          return this.fail(step, visit, failure, 'move');
        }
        const time = day?.times.find(({ time, session }) =>
          to.sessionId
            ? session?.id === to.sessionId
            : time === to.startAt.slice(11, 16),
        );
        if (!time)
          return this.moveTimes(step, visit, wish, 'Это время уже заняли');
        await this.askMove(
          step,
          visit.booking.id,
          { ...to, total: time.price },
          true,
        );
        return;
      }
      default:
        return this.fail(step, visit, error, 'move');
    }
  }

  private async fail(
    step: DraftStep,
    visit: OwnVisit,
    error: unknown,
    action: 'move' | 'cancel',
  ): Promise<void> {
    const { booking } = visit;
    this.logger.warn(
      `change of a booking in a client bot failed: action=${action} chatId=${step.chat.id} bookingId=${booking.id} error=${error instanceof Error ? error.message : String(error)}`,
    );
    const refusal = draftRefusal(error);
    if (refusal === DraftRefusal.CHANGED)
      return this.answer(step, visit, {
        screen: changedMeanwhileScreen(visit, step.now),
      });
    // The time to change it may have run out on the way.
    if (refusal === DraftRefusal.LATE) {
      await this.withChangeable(step, booking.id, action, async (fresh) =>
        this.answer(step, fresh, { screen: failedChangeScreen() }),
      );
      return;
    }
    await this.answer(step, visit, { screen: failedChangeScreen() });
  }

  /** The message becomes the news about the booking as it is now. */
  private async tell(
    step: DraftStep,
    bookingId: string,
    kindOf: (status: BookingStatus) => BookingMessageKind,
  ): Promise<void> {
    const { chat, instead, now } = step;
    const { visits } = await this.guests.of(chat, now);
    const booking = await this.visits.find(visits, bookingId);
    if (!booking) return;
    const message = bookingMessageDraft(
      chat.id,
      kindOf(booking.status as BookingStatus),
      booking,
    );
    if (instead) await this.messages.replace(instead, message);
    else await this.messages.send(message);
  }

  private async withVisit(
    step: DraftStep,
    bookingId: string,
    act: (visit: OwnVisit) => Promise<void>,
  ): Promise<boolean> {
    const visit = await this.find(step, bookingId);
    if (!visit) return false;
    await act(visit);
    return true;
  }

  private withChangeable(
    step: DraftStep,
    bookingId: string,
    action: 'move' | 'cancel',
    act: (visit: OwnVisit, waitsAgain: boolean) => Promise<void>,
  ): Promise<boolean> {
    return this.withVisit(step, bookingId, (visit) =>
      this.change(step, visit, action, (waitsAgain) => act(visit, waitsAgain)),
    );
  }

  /** `act` when the client may change the visit now; otherwise they are told why not. */
  private async change(
    step: DraftStep,
    visit: OwnVisit,
    action: 'move' | 'cancel',
    act: (waitsAgain: boolean) => Promise<void>,
  ): Promise<void> {
    const { booking } = visit;
    const location = await this.locations.getBookingSettings(
      booking.locationId,
    );
    const refusal = changeRefusal(booking, location, step.now);
    if (refusal)
      return this.answer(step, visit, {
        screen: refusedChangeScreen(
          refusal,
          action,
          visit,
          location.clientChangeNoticeMinutes,
        ),
      });
    return act(statusAfterClientMove(booking, location) !== null);
  }

  /** After a failed change: another press or the salon may have been first. */
  private async reread(step: DraftStep, visit: OwnVisit): Promise<OwnVisit> {
    return (await this.find(step, visit.booking.id)) ?? visit;
  }

  private async withPlace(
    booking: OwnVisit['booking'],
    now: Date,
  ): Promise<OwnVisit> {
    const [place, location] = await Promise.all([
      this.places.find(booking.locationId),
      this.locations.getBookingSettings(booking.locationId),
    ]);
    return { booking, place, ...visitActions(booking, location, now) };
  }

  private answerTest(step: DraftStep, visit: OwnVisit): Promise<void> {
    return this.answer(step, visit, { screen: testDoneScreen('CHANGED') });
  }

  private async answer(
    { chat, instead, dialogId }: DraftStep,
    { booking }: OwnVisit,
    answer: Pick<ClientBotAnswer, 'screen' | 'choices'>,
  ): Promise<void> {
    await this.messages.answer(chat.id, {
      ...answer,
      bookingId: booking.id,
      instead,
      dialogId,
    });
  }
}

function isCancelled({ booking }: OwnVisit): boolean {
  return (booking.status as BookingStatus) === BookingStatus.CANCELLED;
}

function isMovedTo(
  { booking, place }: OwnVisit,
  { startAt, sessionId }: MoveTarget,
  now: Date,
): boolean {
  if (!isAhead(booking, now)) return false;
  return sessionId
    ? booking.groupSessionId === sessionId
    : booking.startAt.getTime() ===
        TimeUtils.localToUtc(startAt, place.timezone).getTime();
}
