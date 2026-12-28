import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { OwnVisits } from '../../client-bot-booking/services/own-visits.service.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { alsoAskAdmin, say } from './beside.js';
import { NO_BOOKING } from './tool-words.js';

const input = z.object({
  booking: z.string().describe('Ref from "bookings".'),
  say,
  also_ask_admin: alsoAskAdmin,
});

@Injectable()
export class CancelBookingTool implements ClientTool<typeof input> {
  readonly name = 'cancel_booking';
  readonly description =
    'Asks the client to confirm by a button that a booking is cancelled. Ends the answer.';
  readonly input = input;

  constructor(private readonly visits: OwnVisits) {}

  run(
    { booking: ref }: z.output<typeof input>,
    { step, bookings }: DialogContext,
  ): Promise<ClientToolAnswer> {
    const booking = bookings.find((item) => item.ref === ref);
    return Promise.resolve(
      booking
        ? { ending: { act: () => this.visits.askCancel(step, booking.id) } }
        : { forModel: NO_BOOKING },
    );
  }
}
