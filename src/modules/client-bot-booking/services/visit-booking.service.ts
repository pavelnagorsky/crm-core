import { Injectable, Logger } from '@nestjs/common';
import { ClientBotDraft } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { BookingCommands } from '../../bookings/booking-commands.js';
import { BookingChannel } from '../../bookings/enums/booking-channel.enum.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { BookingCreateDraft } from '../../bookings/interfaces/booking-create-draft.interface.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { BookingMessageKind } from '../../client-notifications/telegram/enums/booking-message-kind.enum.js';
import { bookingMessageDraft } from '../../client-notifications/telegram/rules/booking-message-draft.js';
import { DatabaseService } from '../../../database/database.service.js';
import { OLD_BUTTON } from '../../client-bot/constants/client-bot.constants.js';
import { DraftOutcome } from '../enums/draft-outcome.enum.js';
import { DraftRefusal } from '../enums/draft-refusal.enum.js';
import { BotGuest } from '../interfaces/bot-guest.interface.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { DraftContent } from '../interfaces/draft-content.interface.js';
import { DraftStep } from '../interfaces/draft-step.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { closestDay, notBookedThen } from '../rules/closest-day.js';
import { draftRefusal } from '../rules/draft-refusal.js';
import { isKindShown } from '../../booking-channels/rules/performers-shown.js';
import { goneText } from '../rules/performer-words.js';
import {
  isNameRefused,
  profileName,
  typedForWhom,
  typedName,
} from '../rules/person-name.js';
import {
  closedScreen,
  failedScreen,
  refusalScreen,
} from '../rules/refusal-screens.js';
import { visitBookingRequest } from '../rules/visit-booking-request.js';
import { askForWhomScreen, askNameScreen } from '../rules/visit-prompts.js';
import {
  noTimesAnswer,
  sharePhoneScreen,
  testDoneScreen,
  timesAnswer,
  visitCardScreen,
} from '../rules/visit-screens.js';
import { BotDrafts } from './bot-drafts.service.js';
import { BotFreeTime } from './bot-free-time.service.js';
import { BotGuests } from './bot-guests.service.js';
import { BotPerformers } from './bot-performers.service.js';
import { BotPlaces } from './bot-places.service.js';
import { BotServices } from './bot-services.service.js';
import { BotVisitLimits } from './bot-visit-limits.service.js';
import { PlaceGuide } from './place-guide.service.js';
import { VisitCards } from './visit-cards.service.js';

const NEAREST = 'Ближайшее свободное:';
/** The total is what the person is about to agree to. */
const NOT_AGREED = { idempotencyKey: '', expectedTotal: '0' };

/**
 * Booking in a chat: times, the card, «Записаться». Rules, prices and the booking itself are those of the booking page;
 * nothing is booked without the button.
 */
@Injectable()
export class VisitBooking {
  private readonly logger = new Logger(VisitBooking.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly places: BotPlaces,
    private readonly guests: BotGuests,
    private readonly drafts: BotDrafts,
    private readonly freeTime: BotFreeTime,
    private readonly performers: BotPerformers,
    private readonly services: BotServices,
    private readonly cards: VisitCards,
    private readonly limits: BotVisitLimits,
    private readonly commands: BookingCommands,
    private readonly visits: ClientVisitsReadService,
    private readonly chats: ClientBotChats,
    private readonly phones: ClientBotPhones,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
    private readonly guide: PlaceGuide,
  ) {}

  /**
   * Times to choose from: those of the wish, else the nearest ones, with a word about it. False: there are none, and the
   * person is told.
   */
  async offerTimes(
    step: DraftStep,
    place: BotPlace,
    request: VisitRequest,
    wish: FreeTimeWish,
    title?: string | ((shown: string) => string),
  ): Promise<boolean> {
    const visit = {
      ...request,
      startAt: null,
      sessionId: null,
      preferredStaffIds: [],
    };
    const performer = await this.services.performerKind(place.id, visit);
    // To anyone else, with the reason above the times.
    const withoutPerformer = () =>
      this.offerTimes(
        step,
        place,
        { ...visit, staffId: null },
        wish,
        goneText(place, performer),
      );
    if (visit.staffId && !(await this.performers.find(place, visit.staffId)))
      return withoutPerformer();
    let found: Awaited<ReturnType<typeof closestDay>>;
    try {
      found = await closestDay(
        wish,
        { timezone: place.timezone, now: step.now },
        (attempt) => this.freeTime.find(place, visit, attempt, step.now),
      );
    } catch (error) {
      // They are booked online, but not for this service any more.
      if (visit.staffId && draftRefusal(error) === DraftRefusal.NO_PERFORMER)
        return withoutPerformer();
      await this.answer(step, { screen: this.failure(step, place, error) });
      return false;
    }
    const reason =
      typeof title === 'function' ? found && title(found.day.date) : title;
    const about = {
      place,
      request: visit,
      performer,
      services: await this.services.text(place.id, visit),
      title: reason ?? found?.instead ?? undefined,
    };
    await this.answer(
      step,
      found
        ? timesAnswer(
            {
              ...about,
              day: found.day,
              wish: found.wish,
              lead: found.instead ? NEAREST : leadOf(wish),
            },
            step.now,
          )
        : noTimesAnswer(about),
    );
    return found !== null;
  }

  /** The same by the id of the location: it may have closed since the message. */
  async offerTimesIn(
    step: DraftStep,
    locationId: string,
    request: VisitRequest,
    wish: FreeTimeWish,
  ): Promise<void> {
    const place = await this.openPlace(step, locationId);
    if (place) await this.offerTimes(step, place, request, wish);
  }

  /** The phone has come: the visit that waited for it goes on. False: nothing did. */
  async resume(step: DraftStep): Promise<boolean> {
    const draft = await this.drafts.findLast(step.chat.id, step.now);
    if (!draft) return false;
    await this.prepare(step, draft.locationId, contentOf(draft).visit);
    return true;
  }

  /** The time is chosen: the card with «Записаться», or the phone first. */
  async prepare(
    step: DraftStep,
    locationId: string,
    visit: VisitRequest,
    oldTotal: string | null = null,
  ): Promise<DraftOutcome> {
    const { chat, dialogId, now } = step;
    const place = await this.openPlace(step, locationId);
    if (!place) return DraftOutcome.REFUSED;
    const guest = await this.guests.of(chat, now);
    if (guest.isBanned)
      return this.refuse(step, place, visit, DraftRefusal.BANNED);
    const wait = (asks: 'name' | null) =>
      this.drafts.create(
        chat.id,
        { locationId, content: { visit, asks }, total: null },
        now,
      );
    if (!guest.phone) {
      if (!(await this.isFree(step, place, visit)))
        return this.refuse(step, place, visit, DraftRefusal.TAKEN);
      await wait(null);
      // The button that shares a phone stands under the input field: a message of its own.
      await this.messages.answer(chat.id, {
        screen: sharePhoneScreen(place),
        dialogId,
      });
      return DraftOutcome.PHONE;
    }
    const firstName = nameOf(guest, visit, chat.name);
    if (!firstName) {
      const { id } = await wait('name');
      await this.chats.expectName(chat.id, id);
      await this.messages.answer(chat.id, {
        screen: askNameScreen(),
        dialogId,
      });
      return DraftOutcome.PHONE;
    }
    try {
      const booking = await this.commands.draftPublic(
        locationId,
        visitBookingRequest(
          visit,
          whoOf(guest, firstName, guest.phone),
          NOT_AGREED,
        ),
        this.attribution(chat.botId),
        trafficOf(visit),
        this.trusted(guest, guest.phone, visit),
      );
      const agreed = {
        ...visit,
        preferredStaffIds: agreedStaffIds(place, booking),
      };
      const { id } = await this.drafts.create(
        chat.id,
        {
          locationId,
          content: { visit: agreed, asks: null },
          total: booking.total,
        },
        now,
      );
      const card = await this.cards.make(id, place, agreed, booking, {
        firstName,
        phone: guest.phone,
        client: guest.client,
        oldTotal,
      });
      await this.answer(step, { screen: visitCardScreen(card, now) });
      return DraftOutcome.SHOWN;
    } catch (error) {
      return this.fail(step, place, visit, error);
    }
  }

  /** «Записаться». The note for the button. */
  async confirm(
    step: DraftStep,
    draft: ClientBotDraft,
  ): Promise<string | null> {
    const { chat, now } = step;
    const { visit } = contentOf(draft);
    const guest = await this.guests.of(chat, now);
    const place = await this.openPlace(step, draft.locationId);
    if (!place) return null;
    if (guest.isBanned) {
      await this.drafts.drop(draft.id);
      await this.refuse(step, place, visit, DraftRefusal.BANNED);
      return null;
    }
    const firstName = nameOf(guest, visit, chat.name);
    // The phone was forgotten or taken over after the card: it is asked for again.
    if (!guest.phone || !firstName || draft.total === null) {
      await this.prepare(step, draft.locationId, visit);
      return null;
    }
    if (step.isTest) {
      await this.drafts.drop(draft.id);
      await this.answer(step, { screen: testDoneScreen('BOOKED') });
      return null;
    }
    if (!(await this.drafts.startConfirming(draft.id))) return OLD_BUTTON;
    const total = draft.total.toFixed(2);
    const request = visitBookingRequest(
      visit,
      whoOf(guest, firstName, guest.phone),
      { idempotencyKey: draft.idempotencyKey, expectedTotal: total },
    );
    const trusted = this.trusted(guest, guest.phone, visit);
    const book = () =>
      this.commands.createPublic(
        draft.locationId,
        request,
        this.attribution(chat.botId),
        trafficOf(visit),
        { ip: 'unknown', trusted },
      );
    let booking: BookingWithItems;
    try {
      // Refused, maybe because a parallel press has just booked it: asked again, the same key gives that booking.
      booking = await book().catch((error: unknown) => {
        if (draftRefusal(error)) return book();
        throw error;
      });
    } catch (error) {
      const refusal = draftRefusal(error);
      // After a failure the same card is confirmed again: the booking may have been made.
      if (refusal && !(await this.drafts.drop(draft.id))) return null;
      if (refusal === DraftRefusal.PRICE || refusal === DraftRefusal.TEAM)
        await this.prepare(step, draft.locationId, visit, total);
      else await this.fail(step, place, visit, error, draft.id);
      return null;
    }
    await this.tellBooked(step, draft.id, booking.id);
    return null;
  }

  /** The next text may be the name that was asked for. False: it is about something else. */
  async takeText(step: DraftStep, text: string): Promise<boolean> {
    const { chat, now } = step;
    if (!chat.namesDraftId) return false;
    const draft = await this.drafts.findLive(chat.id, chat.namesDraftId, now);
    await this.chats.expectName(chat.id, null);
    if (!draft) return false;
    const { visit, asks } = contentOf(draft);
    if (isNameRefused(text) && draft.total !== null) {
      await this.backToCard(step, draft);
      return true;
    }
    const answer = asks === 'forWhom' ? typedForWhom(text) : typedName(text);
    if (!answer) return false;
    await this.prepare(step, draft.locationId, {
      ...visit,
      [asks === 'forWhom' ? 'forWhom' : 'firstName']: answer,
    });
    return true;
  }

  /** The next text is about something else. */
  async forgetName(chatId: string): Promise<void> {
    await this.chats.expectName(chatId, null);
  }

  /** «Изменить имя», «Записать другого человека». */
  async ask(
    step: DraftStep,
    draft: ClientBotDraft,
    asks: 'name' | 'forWhom',
  ): Promise<void> {
    const { visit } = contentOf(draft);
    await this.drafts.setContent(draft.id, { visit, asks });
    await this.chats.expectName(step.chat.id, draft.id);
    await this.messages.answer(step.chat.id, {
      screen:
        asks === 'name' ? askNameScreen(draft.id) : askForWhomScreen(draft.id),
    });
  }

  /** «Назад к записи», «Записать меня»: the card as it was. */
  async backToCard(step: DraftStep, draft: ClientBotDraft): Promise<void> {
    await this.forgetName(step.chat.id);
    await this.prepare(step, draft.locationId, contentOf(draft).visit);
  }

  async otherTime(step: DraftStep, draft: ClientBotDraft): Promise<void> {
    const { visit } = contentOf(draft);
    await this.offerTimesIn(step, draft.locationId, visit, {
      from: visit.startAt?.slice(0, 10),
    });
  }

  async withoutAbonement(
    step: DraftStep,
    draft: ClientBotDraft,
  ): Promise<void> {
    const { visit } = contentOf(draft);
    await this.prepare(step, draft.locationId, {
      ...visit,
      withoutAbonement: true,
    });
  }

  /** The location when it takes bookings now and the chat may book there; otherwise the person is told. */
  private async openPlace(
    step: DraftStep,
    locationId: string,
  ): Promise<BotPlace | null> {
    const { brandId } = step.chat.bot;
    const place = (await this.places.open(brandId)).find(
      ({ id }) => id === locationId,
    );
    if (place) {
      // Buttons outlive the AI: its trial or term may have ended since the message.
      const guest = await this.phones.guestOf(
        step.chat.id,
        undefined,
        step.now,
      );
      const by = { isGuest: !guest, isTest: step.isTest };
      const chat = { id: step.chat.id, brandId };
      if (await this.registry.booksInChat(chat, by, step.now)) return place;
      await this.guide.invite(step, { locationId });
      return null;
    }
    await this.answer(step, {
      screen: closedScreen(await this.places.phoneOf(brandId, locationId)),
    });
    return null;
  }

  /** The draft is a booking now. Done again after a crash or a second press, it says the same in the same message. */
  async tellBooked(
    { chat, instead, now }: DraftStep,
    draftId: string,
    bookingId: string,
  ): Promise<void> {
    // The version has moved on in the booking transaction, and it is a part of the key of the message.
    const booking = (await this.visits.find(
      { brandId: chat.bot.brandId, clientId: null, bookingIds: [bookingId] },
      bookingId,
    ))!;
    const message = bookingMessageDraft(
      chat.id,
      (booking.status as BookingStatus) === BookingStatus.PENDING
        ? BookingMessageKind.REQUESTED
        : BookingMessageKind.BOOKED,
      booking,
    );
    const messageId = await this.db.$transaction(async (tx) => {
      await this.drafts.setBooked(draftId, bookingId, tx);
      await this.phones.touch(chat.id, tx, now);
      return instead
        ? this.messages.queueReplace(instead, message, tx)
        : this.messages.queue(message, tx);
    });
    if (messageId) await this.messages.deliver(messageId);
    await this.registry.noteBooked(chat.id);
  }

  /** A phone is never asked for a time that cannot be given. What else is wrong the booking says itself. */
  private async isFree(
    { now }: DraftStep,
    place: BotPlace,
    visit: VisitRequest,
  ): Promise<boolean> {
    if (!visit.startAt || visit.sessionId) return true;
    const wish = { ...nearestTo(visit), only: true };
    try {
      const day = await this.freeTime.find(place, visit, wish, now);
      const time = visit.startAt.slice(11, 16);
      return !!day?.times.some((free) => free.time === time);
    } catch (error) {
      if (draftRefusal(error)) return true;
      throw error;
    }
  }

  private async fail(
    step: DraftStep,
    place: BotPlace,
    visit: VisitRequest,
    error: unknown,
    draftId?: string,
  ): Promise<DraftOutcome> {
    const refusal = draftRefusal(error);
    if (refusal)
      return this.refuse(step, place, visit, refusal, {
        error,
        wasOnCard: !!draftId,
      });
    await this.answer(step, {
      screen: this.failure(step, place, error, draftId),
    });
    return DraftOutcome.REFUSED;
  }

  private async refuse(
    step: DraftStep,
    place: BotPlace,
    visit: VisitRequest,
    refusal: DraftRefusal,
    { error, wasOnCard }: { error?: unknown; wasOnCard?: boolean } = {},
  ): Promise<DraftOutcome> {
    if (refusal === DraftRefusal.TAKEN) {
      const wish = nearestTo(visit);
      const clock = { timezone: place.timezone, now: step.now };
      await this.offerTimes(
        step,
        place,
        visit,
        wish,
        wasOnCard
          ? 'Это время уже заняли'
          : (shown) => notBookedThen(wish, shown, clock),
      );
      return DraftOutcome.TAKEN;
    }
    // `offerTimes` finds out itself that they are gone, and says so.
    if (refusal === DraftRefusal.NO_PERFORMER && visit.staffId) {
      await this.offerTimes(step, place, visit, nearestTo(visit));
      return DraftOutcome.TAKEN;
    }
    await this.answer(step, { screen: refusalScreen(refusal, place, error) });
    return DraftOutcome.REFUSED;
  }

  /** The words for a refusal with nothing else to offer; anything unknown also goes to the log. */
  private failure(
    { chat }: DraftStep,
    place: BotPlace,
    error: unknown,
    draftId?: string,
  ): ClientScreen {
    const refusal = draftRefusal(error);
    if (refusal) return refusalScreen(refusal, place, error);
    this.logger.error(
      `booking in a client bot failed: chatId=${chat.id} locationId=${place.id} error=${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
    return failedScreen(place, draftId);
  }

  private async answer(
    { chat, instead, dialogId }: DraftStep,
    answer: Pick<ClientBotAnswer, 'screen' | 'choices'>,
  ): Promise<void> {
    await this.messages.answer(chat.id, { ...answer, instead, dialogId });
  }

  private attribution(clientBotId: string) {
    return {
      channel: BookingChannel.BOT,
      bookingPageId: null,
      bookingWidgetId: null,
      clientBotId,
    };
  }

  private trusted(guest: BotGuest, phone: string, visit: VisitRequest) {
    return {
      phone,
      clientId: guest.isLinked ? guest.client!.id : null,
      admitVisit: (tx: Parameters<BotVisitLimits['admit']>[0]) =>
        this.limits.admit(
          tx,
          { ...guest.visits, phone },
          visit.sessionId !== null,
        ),
    };
  }
}

/** Whom the card names: at «Записаться» the same ones must do it. Empty: it names nobody, so anyone may. */
function agreedStaffIds(
  place: BotPlace,
  { items, groupSessionId }: BookingCreateDraft,
): string[] {
  const isNamed = items.some(({ staffKind }) => isKindShown(place, staffKind));
  return isNamed && !groupSessionId ? items.map(({ staffId }) => staffId) : [];
}

function contentOf({ request }: ClientBotDraft): DraftContent {
  return request as unknown as DraftContent;
}

function nameOf(
  { client }: BotGuest,
  visit: VisitRequest,
  profile: string,
): string | null {
  return client?.firstName.trim() || visit.firstName || profileName(profile);
}

function whoOf({ client }: BotGuest, firstName: string, phone: string) {
  return { firstName, lastName: client?.lastName ?? '', phone };
}

function trafficOf({ source }: VisitRequest) {
  return {
    source: (source as TrafficSource | null) ?? TrafficSource.TELEGRAM,
    detail: null,
    touch: null,
  };
}

function nearestTo({ startAt }: VisitRequest): FreeTimeWish {
  return startAt
    ? {
        from: startAt.slice(0, 10),
        near: TimeUtils.hhmmToMinutes(startAt.slice(11, 16)),
      }
    : {};
}

function leadOf({ after, before, near, whole }: FreeTimeWish): string {
  if (near !== undefined && !whole) return NEAREST;
  const from = after ? ` после ${TimeUtils.minutesToHHmm(after)}` : '';
  const to = before ? ` до ${TimeUtils.minutesToHHmm(before)}` : '';
  return `Свободно${from}${to}:`;
}
