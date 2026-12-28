import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { OwnVisits } from '../../client-bot-booking/services/own-visits.service.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { alsoAskAdmin, say } from './beside.js';

const input = z.object({ say, also_ask_admin: alsoAskAdmin });

@Injectable()
export class MyBookingsTool implements ClientTool<typeof input> {
  readonly name = 'my_bookings';
  readonly description =
    'Shows the client their upcoming bookings with buttons to move and cancel, or asks for the phone when it is not shared. Ends the answer.';
  readonly input = input;

  constructor(private readonly visits: OwnVisits) {}

  run(_: unknown, { step }: DialogContext): Promise<ClientToolAnswer> {
    return Promise.resolve({
      ending: { act: () => this.visits.list(step) },
    });
  }
}
