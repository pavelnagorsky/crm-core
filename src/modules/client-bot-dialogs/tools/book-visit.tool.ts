import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { FOR_WHOM_LENGTH } from '../../client-bot-booking/constants/client-bot-booking.constants.js';
import { VisitRequest } from '../../client-bot-booking/interfaces/visit-request.interface.js';
import { VisitBooking } from '../../client-bot-booking/services/visit-booking.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { VISIT_SERVICES } from '../constants/dialog-limits.constants.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';
import { SalonMaster } from '../interfaces/salon-master.interface.js';
import { SalonService } from '../interfaces/salon-service.interface.js';
import { dayMistake, wishOf } from '../rules/visit-wish.js';
import { alsoAskAdmin, say } from './beside.js';
import {
  ANSWER_IN_WORDS,
  FOR_SEVERAL,
  NO_MASTER,
  NO_SERVICE,
} from './tool-words.js';

const input = z.object({
  services: z
    .array(z.string())
    .min(1)
    .max(VISIT_SERVICES)
    .describe(
      'Refs of the services of one visit, only those the client has named or agreed to: never another one instead of a missing one. A bundle («b…») goes alone.',
    ),
  master: z.string().optional().describe('Ref of the master the client named.'),
  day: z.iso.date().optional().describe('YYYY-MM-DD from "days".'),
  time: z.iso
    .time({ precision: -1 })
    .optional()
    .describe('HH:mm, the exact start the client named: «в 15:00».'),
  after: z.iso
    .time({ precision: -1 })
    .optional()
    .describe('HH:mm, not earlier.'),
  before: z.iso
    .time({ precision: -1 })
    .optional()
    .describe('HH:mm, not later.'),
  minutes: z
    .int()
    .positive()
    .optional()
    .describe('Only for a service booked by the hour: the whole length.'),
  promo_code: z.string().max(40).optional(),
  certificate_code: z.string().max(40).optional(),
  for_whom: z
    .string()
    .max(FOR_WHOM_LENGTH)
    .optional()
    .describe('«дочь Маша», when the visit is not for the client.'),
  say,
  also_ask_admin: alsoAskAdmin,
});

/** Free times as buttons, or the card of the visit when the day and the time are named. */
@Injectable()
export class BookVisitTool implements ClientTool<typeof input> {
  readonly name = 'book_visit';
  readonly description =
    'Shows the client free times of the services as buttons with masters and prices, or, when both day and time are given, the ready visit with the button «Записаться». Ends the answer. Only when the client wants to come: a question «сколько стоит», «сколько длится», «кто делает» is answered in words.';
  readonly input = input;

  private readonly logger = new Logger(BookVisitTool.name);

  constructor(
    private readonly booking: VisitBooking,
    private readonly messages: ClientBotMessages,
  ) {}

  async run(
    wanted: z.output<typeof input>,
    { step, facts, asksInWords, isForSeveral }: DialogContext,
  ): Promise<ClientToolAnswer> {
    if (asksInWords) return { forModel: ANSWER_IN_WORDS };
    if (isForSeveral) return { forModel: FOR_SEVERAL };
    const chosen = wanted.services.map((ref) =>
      facts.services.find((service) => service.ref === ref),
    );
    if (!chosen.every((service) => service !== undefined))
      return { forModel: NO_SERVICE };
    const master =
      wanted.master === undefined
        ? null
        : facts.masters.find(({ ref }) => ref === wanted.master);
    if (master === undefined) return { forModel: NO_MASTER };
    const mistake =
      servicesMistake(chosen, wanted.minutes) ??
      (master && masterMistake(chosen, master, facts)) ??
      dayMistake(wanted.day, facts);
    if (mistake) return { forModel: mistake };

    const visit = await this.visitOf(step.chat.id, chosen, master, wanted);
    const { day, time, after, before } = wanted;
    // Why this time was offered; no words of the client in it.
    this.logger.log(
      `visit wish: chatId=${step.chat.id} day=${day} time=${time} after=${after} before=${before} services=${chosen.length} master=${master?.id}`,
    );
    // The time of a class is the time of the schedule: it is chosen by a button.
    if (day && time && !chosen[0].isGroup)
      return {
        ending: {
          act: () =>
            this.booking.prepare(step, facts.place.id, {
              ...visit,
              startAt: `${day}T${time}:00`,
            }),
        },
      };
    return {
      ending: {
        act: () =>
          this.booking.offerTimes(step, facts.place, visit, wishOf(wanted)),
      },
    };
  }

  private async visitOf(
    chatId: string,
    chosen: SalonService[],
    master: SalonMaster | null,
    wanted: z.output<typeof input>,
  ): Promise<VisitRequest> {
    const source = await this.messages.sourceOf(chatId);
    const bundle = chosen.find(({ isBundle }) => isBundle);
    const { minutes } = wanted;
    return {
      serviceIds: bundle ? [] : chosen.map(({ id }) => id),
      bundleId: bundle?.id ?? null,
      durations: minutes
        ? chosen.flatMap(({ id, hourly }) =>
            hourly ? [{ serviceId: id, minutes }] : [],
          )
        : [],
      staffId: master?.id ?? null,
      preferredStaffIds: [],
      sessionId: null,
      startAt: null,
      promoCode: wanted.promo_code?.trim() || null,
      certificateCode: wanted.certificate_code?.trim() || null,
      withoutAbonement: false,
      forWhom: wanted.for_whom?.trim() || null,
      firstName: null,
      source,
    };
  }
}

function servicesMistake(
  chosen: SalonService[],
  minutes: number | undefined,
): string | null {
  if (new Set(chosen).size !== chosen.length)
    return 'Одна услуга указана дважды.';
  if (
    chosen.length > 1 &&
    chosen.some(({ isBundle, isGroup }) => isBundle || isGroup)
  )
    return 'Комплекс и занятие в группе записывают отдельно от других услуг. Начните с одного.';
  const hourly = chosen.find((service) => service.hourly);
  if (!hourly?.hourly) return null;
  const { min, max, step } = hourly.hourly;
  return minutes &&
    minutes >= min &&
    minutes <= max &&
    (minutes - min) % step === 0
    ? null
    : `«${hourly.title}» записывают на время от ${min} до ${max} минут с шагом ${step}. Уточните, на сколько.`;
}

function masterMistake(
  chosen: SalonService[],
  master: SalonMaster,
  { masters }: SalonFacts,
): string | null {
  // Who does the services of a bundle is known to the booking.
  const missing = chosen.find(
    ({ id, isBundle }) => !isBundle && !master.serviceIds.has(id),
  );
  if (!missing) return null;
  const able = masters
    .filter(({ serviceIds }) => serviceIds.has(missing.id))
    .map(({ name }) => name);
  return `${master.name} не делает «${missing.title}». Делают: ${able.join(', ') || 'никто из списка'}. Скажите об этом и предложите другого мастера.`;
}
