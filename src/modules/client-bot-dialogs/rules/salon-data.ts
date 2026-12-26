import { weekdayDayText } from '../../../shared/time/date-text.js';
import { durationText } from '../../../shared/time/duration-text.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { LISTED_SERVICES } from '../constants/dialog-limits.constants.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';
import { SalonService } from '../interfaces/salon-service.interface.js';

/** The location for the model. No clock in it: the service of the model keeps the beginning of a request. */
export function salonData(facts: SalonFacts) {
  const { place, services, masters } = facts;
  const refById = new Map(services.map(({ id, ref }) => [id, ref]));
  const more = services.length - LISTED_SERVICES;
  return {
    salon: facts.salon,
    location: placeData(place),
    ...(facts.others.length && {
      other_locations: facts.others.map(({ name, address }) => ({
        name,
        address,
      })),
    }),
    word_for_a_master: place.terms.person.nom,
    services: services.slice(0, LISTED_SERVICES).map(serviceLine),
    ...(more > 0 && {
      services_not_listed: `ещё ${more}, найдите через find_services`,
    }),
    masters: masters.map(({ ref, name, role, serviceIds }) => ({
      ref,
      name,
      role,
      services: [...serviceIds].flatMap((id) => refById.get(id) ?? []),
    })),
    promotions: facts.promotions,
    changing_a_booking: facts.changeRule,
    about: facts.about,
  };
}

/** The clock and the days of the location. */
export function daysData(
  { place, days, hasHours, today, lastDay }: SalonFacts,
  now: Date,
) {
  return {
    today,
    days: days.map(({ day, hours }) => ({
      day,
      name: weekdayDayText(day, place.timezone, now),
      ...(hasHours && { hours: hours ?? 'закрыто' }),
    })),
    ...(!hasHours && {
      hours: 'не указаны, свободные дни знает только book_visit',
    }),
    booking_is_open_until: lastDay,
  };
}

export function serviceLine(service: SalonService) {
  const { ref, title, category, price, minutes, hourly, isGroup, isBundle } =
    service;
  return {
    ref,
    title,
    ...(category && { category }),
    price,
    ...(minutes && { length: durationText(minutes) }),
    ...(hourly && {
      length: `на выбор от ${durationText(hourly.min)} до ${durationText(hourly.max)}, шаг ${durationText(hourly.step)}`,
    }),
    ...(isGroup && { kind: 'занятие в группе по расписанию' }),
    ...(isBundle && { kind: 'комплекс' }),
  };
}

function placeData({ name, city, address, phone, mapUrl, pageUrl }: BotPlace) {
  return {
    name,
    city,
    address,
    phone,
    map: mapUrl,
    booking_page: pageUrl,
  };
}
