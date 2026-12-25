import { Location } from '@prisma/client';
import { BookingCreateDraft } from '../../../bookings/interfaces/booking-create-draft.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import {
  bookingWhen,
  localStart,
  serviceLines,
} from './booking-action-support.js';
import { CreateBookingInput } from './create-booking.input.js';

/** The booking create_booking would write, in the words of a card; `notice` is what the client will get. */
export function createBookingPreview(
  { client, startAt, endAt, items, total }: BookingCreateDraft,
  notice: string,
  input: CreateBookingInput,
  location: Location,
  now: Date,
): ToolPreviewResult {
  const name = [client.firstName, client.lastName].filter(Boolean).join(' ');
  return {
    preview: {
      titles: {
        ask: 'Записать?',
        done: 'Записано',
        notDone: 'Запись не создана',
      },
      // By a phone the person typed: a mistake in it is seen before the press.
      subject: input.client_id ? name : `${name}, ${input.phone}`,
      when: bookingWhen(startAt, endAt, location, now),
      changes: [],
      lines: [
        ...serviceLines(items, total, location),
        ...(!input.client_id && client.id
          ? ['Клиент с этим телефоном уже есть в базе.']
          : []),
        ...(input.note ? [`Заметка: ${input.note}`] : []),
      ],
      quote: null,
      place: location.name,
      notice,
      confirm: [{ label: 'Записать', danger: false }],
      drop: 'Не записывать',
      other: input.group_session_id ? null : 'Другое время',
    },
    // A class may be moved before the press: its time and master are compared then.
    pinned: {
      expected_total: total,
      start_at: localStart(startAt, location),
      staff_ids: items.map((item) => item.staffId),
    },
  };
}
