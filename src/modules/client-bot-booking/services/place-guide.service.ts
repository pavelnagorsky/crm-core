import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotLinkTarget } from '../../client-bot/interfaces/client-bot-link-target.interface.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { DraftStep } from '../interfaces/draft-step.interface.js';
import { chosenPlace } from '../rules/chosen-place.js';
import {
  contactsScreen,
  placesAnswer,
  todayText,
} from '../rules/place-screens.js';
import { closedScreen } from '../rules/refusal-screens.js';
import { inviteScreen, repeatChoice } from '../rules/welcome-screens.js';
import { BotGuests } from './bot-guests.service.js';
import { BotPerformers } from './bot-performers.service.js';
import { BotPlaces } from './bot-places.service.js';
import { LastVisits } from './last-visits.service.js';

/** Which location a person means, how to book there and how to find it. */
@Injectable()
export class PlaceGuide {
  constructor(
    private readonly places: BotPlaces,
    private readonly brands: BrandService,
    private readonly chats: ClientBotChats,
    private readonly phones: ClientBotPhones,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
    private readonly hours: LocationHoursService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly performers: BotPerformers,
    private readonly guests: BotGuests,
    private readonly lastVisits: LastVisits,
  ) {}

  /** «Записаться»: how to do it here, or which location first. */
  async invite(
    step: DraftStep,
    target: ClientBotLinkTarget = {},
  ): Promise<void> {
    const { chat, now } = step;
    const { brandId } = chat.bot;
    const open = await this.places.open(brandId);
    if (!open.length)
      return this.answer(step, {
        screen: closedScreen(
          await this.places.phoneOf(brandId, chat.locationId),
        ),
      });
    const place = chosenPlace(open, target.locationId ?? chat.locationId);
    if (!place) return this.answer(step, placesAnswer(open, 'book'));
    const guest = await this.guests.of(chat, now);
    const [hasDialogs, { services }, performer] = await Promise.all([
      this.registry.acceptsDialogs(brandId, {
        isGuest: !guest.phone,
        isTest: step.isTest,
      }),
      this.catalog.loadForBooking(place.id),
      target.staffId ? this.performers.find(place, target.staffId) : null,
    ]);
    const isPlain = !target.serviceId && !target.staffId;
    const last =
      hasDialogs && isPlain && !guest.isBanned
        ? await this.lastVisits.requestOf(
            guest,
            place,
            await this.messages.sourceOf(chat.id),
          )
        : null;
    await this.answer(step, {
      choices: last ? [repeatChoice(place, last)] : [],
      screen: inviteScreen({
        place,
        hasDialogs,
        service:
          services.find(({ id }) => id === target.serviceId)?.title ?? null,
        performer,
        example: services[0]?.title ?? null,
      }),
    });
  }

  /** «Контакты». */
  async contacts(step: DraftStep): Promise<void> {
    const { chat, now } = step;
    const { brandId } = chat.bot;
    const all = await this.places.listed(brandId);
    if (!all.length) return;
    const place = chosenPlace(all, chat.locationId);
    if (!place) return this.answer(step, placesAnswer(all, 'contacts'));
    const [salon, guest, today] = await Promise.all([
      this.brands.findName(brandId),
      this.phones.guestOf(chat.id, undefined, now),
      this.today(place, now),
    ]);
    await this.answer(step, {
      screen: contactsScreen({
        salon: salon ?? place.name,
        place,
        today,
        phone: guest?.phone ?? null,
        hasOthers: all.length > 1,
      }),
    });
  }

  async askPlace(step: DraftStep): Promise<void> {
    await this.answer(
      step,
      placesAnswer(await this.places.listed(step.chat.bot.brandId), 'contacts'),
    );
  }

  /** The location is remembered for the chat. */
  async choose(
    step: DraftStep,
    locationId: string,
    next: 'book' | 'contacts',
  ): Promise<void> {
    await this.chats.chooseLocation(step.chat.id, locationId);
    const chat = { ...step.chat, locationId };
    if (next === 'contacts') return this.contacts({ ...step, chat });
    // A link that brought them here still says which service they want.
    const {
      source: _source,
      locationId: _place,
      ...target
    } = await this.messages.lastStart(chat.id);
    return this.invite({ ...step, chat }, target);
  }

  private async today(place: BotPlace, now: Date): Promise<string> {
    const date = TimeUtils.zonedDateStr(now, place.timezone);
    const [today] = this.hours.byDate(
      await this.hours.read(place.id),
      date,
      date,
    );
    return todayText(today.day, TimeUtils.dateToMinutes(now, place.timezone));
  }

  private async answer(
    { chat, instead }: DraftStep,
    answer: Pick<ClientBotAnswer, 'screen' | 'choices'>,
  ): Promise<void> {
    await this.messages.answer(chat.id, { ...answer, instead });
  }
}
