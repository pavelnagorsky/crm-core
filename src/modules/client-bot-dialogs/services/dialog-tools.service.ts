import { Injectable } from '@nestjs/common';
import { AiToolSpec } from '../../ai-model/interfaces/ai-model.interface.js';
import { toolSpec } from '../../ai-model/rules/tool-spec.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { BookVisitTool } from '../tools/book-visit.tool.js';
import { CallAdminTool } from '../tools/call-admin.tool.js';
import { CancelBookingTool } from '../tools/cancel-booking.tool.js';
import { ChangeLocationTool } from '../tools/change-location.tool.js';
import { FindServicesTool } from '../tools/find-services.tool.js';
import { LastVisitTool } from '../tools/last-visit.tool.js';
import { MoveBookingTool } from '../tools/move-booking.tool.js';
import { MyBookingsTool } from '../tools/my-bookings.tool.js';
import { OffTopicTool } from '../tools/off-topic.tool.js';
import { OfferChoicesTool } from '../tools/offer-choices.tool.js';

/** Everything the AI can do for a client. None of it books, moves or cancels: it shows buttons that do. */
@Injectable()
export class DialogTools {
  readonly specs: AiToolSpec[];
  private readonly byName: ReadonlyMap<string, ClientTool>;

  constructor(
    bookVisit: BookVisitTool,
    findServices: FindServicesTool,
    myBookings: MyBookingsTool,
    moveBooking: MoveBookingTool,
    cancelBooking: CancelBookingTool,
    lastVisit: LastVisitTool,
    offerChoices: OfferChoicesTool,
    changeLocation: ChangeLocationTool,
    callAdmin: CallAdminTool,
    offTopic: OffTopicTool,
  ) {
    const tools = [
      bookVisit,
      findServices,
      myBookings,
      moveBooking,
      cancelBooking,
      lastVisit,
      offerChoices,
      changeLocation,
      callAdmin,
      offTopic,
    ] as ClientTool[];
    this.specs = tools.map(toolSpec);
    this.byName = new Map(tools.map((tool) => [tool.name, tool]));
  }

  async run(
    name: string,
    rawInput: unknown,
    context: DialogContext,
  ): Promise<ClientToolAnswer> {
    const tool = this.byName.get(name);
    if (!tool) return { forModel: 'Такого инструмента нет.' };
    const parsed = tool.input.safeParse(rawInput);
    if (parsed.success) return tool.run(parsed.data, context);
    const fields = parsed.error.issues.map(({ path }) => path.join('.'));
    return {
      forModel: `Неверный вход, проверьте по схеме: ${[...new Set(fields)].join(', ') || 'JSON'}.`,
    };
  }
}
