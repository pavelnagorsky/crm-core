import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { OwnVisits } from '../../client-bot-booking/services/own-visits.service.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { dayMistake, wishOf } from '../rules/visit-wish.js';
import { alsoAskAdmin, say } from './beside.js';
import { NO_BOOKING } from './tool-words.js';

const input = z.object({
  booking: z.string().describe('Ref from "bookings".'),
  day: z.iso.date().optional().describe('YYYY-MM-DD from "days".'),
  time: z.iso.time({ precision: -1 }).optional().describe('HH:mm, about when.'),
  after: z.iso
    .time({ precision: -1 })
    .optional()
    .describe('HH:mm, not earlier.'),
  before: z.iso
    .time({ precision: -1 })
    .optional()
    .describe('HH:mm, not later.'),
  say,
  also_ask_admin: alsoAskAdmin,
});

@Injectable()
export class MoveBookingTool implements ClientTool<typeof input> {
  readonly name = 'move_booking';
  readonly description =
    'Shows free times to move a booking of the client to, the client chooses and confirms by buttons. The services and the master stay the same: to change them - call_admin. Ends the answer.';
  readonly input = input;

  constructor(private readonly visits: OwnVisits) {}

  run(
    { booking: ref, ...wanted }: z.output<typeof input>,
    { step, facts, bookings }: DialogContext,
  ): Promise<ClientToolAnswer> {
    const booking = bookings.find((item) => item.ref === ref);
    const mistake = booking ? dayMistake(wanted.day, facts) : NO_BOOKING;
    if (!booking || mistake) return Promise.resolve({ forModel: mistake! });
    const { only: _only, ...wish } = wishOf(wanted);
    return Promise.resolve({
      ending: { act: () => this.visits.offerMove(step, booking.id, wish) },
    });
  }
}
