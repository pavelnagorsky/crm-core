import { Injectable } from '@nestjs/common';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { screenText } from '../../client-bot/rules/client-screen.js';
import { BotGuest } from '../../client-bot-booking/interfaces/bot-guest.interface.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { ownVisitScreen } from '../../client-bot-booking/rules/own-visit-screens.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import { LISTED_BOOKINGS } from '../constants/dialog-limits.constants.js';
import { DialogBooking } from '../interfaces/dialog-booking.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { Talk } from '../interfaces/talk.interface.js';
import { asksForPhone } from '../rules/dialog-screens.js';
import { asksInWords } from '../rules/asks-in-words.js';
import { isForSeveral } from '../rules/is-for-several.js';
import { needsPerson } from '../rules/needs-person.js';
import { refsOf } from '../rules/refs.js';
import { SalonFactsService } from './salon-facts.service.js';

/** Gathers what one answer works with. */
@Injectable()
export class DialogContexts {
  constructor(
    private readonly salons: SalonFactsService,
    private readonly visits: ClientVisitsReadService,
    private readonly places: BotPlaces,
  ) {}

  async of(
    step: DraftStep & { chat: ClientBotChatWithBot },
    guest: BotGuest,
    place: BotPlace,
    places: readonly BotPlace[],
    { before, fresh }: Pick<Talk, 'before' | 'fresh'>,
  ): Promise<DialogContext> {
    const [facts, bookings] = await Promise.all([
      this.salons.of(place, places, step.now),
      this.bookingsOf(guest, step.now),
    ]);
    return {
      step,
      guest,
      facts,
      bookings,
      isPhoneAsked: asksForPhone(
        before.findLast(({ who }) => who === 'bot')?.text ?? '',
      ),
      asksInWords: asksInWords(fresh),
      isForPerson: needsPerson(fresh),
      isForSeveral: isForSeveral(fresh),
      hasLookedUp: false,
    };
  }

  private async bookingsOf(
    { visits }: BotGuest,
    now: Date,
  ): Promise<DialogBooking[]> {
    const upcoming = await this.visits.upcoming(visits, LISTED_BOOKINGS, now);
    const refs = refsOf(
      upcoming.map(({ id }) => id),
      'v',
    );
    return Promise.all(
      upcoming.map(async (booking) => ({
        ref: refs.get(booking.id)!,
        id: booking.id,
        text: screenText(
          ownVisitScreen(
            {
              booking,
              place: await this.places.find(booking.locationId),
              // The model reads the words, buttons are not its business.
              changeWay: null,
              canBeLate: false,
            },
            now,
          ),
        ),
      })),
    );
  }
}
