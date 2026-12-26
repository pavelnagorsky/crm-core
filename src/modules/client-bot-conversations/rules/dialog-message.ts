import {
  ClientBotAuthor,
  ClientBotMessage,
  ClientBotMessageStatus,
} from '@prisma/client';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { TextSpan } from '../../client-bot/interfaces/text-span.interface.js';
import { lineText } from '../../client-bot/rules/client-screen.js';
import { ClientDialogMessageKind } from '../enums/client-dialog-message-kind.enum.js';
import { ClientDialogMessageStatus } from '../enums/client-dialog-message-status.enum.js';
import { StaffAnswerPayload } from '../interfaces/staff-answer-payload.interface.js';

const { PENDING, SENDING, FAILED } = ClientBotMessageStatus;

export function kindOf({
  author,
  kind,
  photoKey,
}: ClientBotMessage): ClientDialogMessageKind {
  if (author === ClientBotAuthor.STAFF && photoKey)
    return ClientDialogMessageKind.PHOTO;
  return author === ClientBotAuthor.CLIENT && kind in ClientDialogMessageKind
    ? (kind as ClientDialogMessageKind)
    : ClientDialogMessageKind.TEXT;
}

export function staffLines({ payload }: ClientBotMessage): TextSpan[][] {
  return (payload as unknown as StaffAnswerPayload).lines;
}

/** An answer of the salon gets its `text` when it is sent; before that the words are in the payload. */
export function textOf(message: ClientBotMessage): string | null {
  const { author, text } = message;
  if (text || author !== ClientBotAuthor.STAFF) return text || null;
  return staffLines(message).map(lineText).join('\n') || null;
}

/** Words on the buttons under the message, for a look only. */
export function buttonsOf({ author, payload }: ClientBotMessage): string[] {
  if (author !== ClientBotAuthor.BOT) return [];
  const { screen } = payload as unknown as { screen?: ClientScreen };
  return screen?.buttons?.flat().map(({ label }) => label) ?? [];
}

export function statusOf({
  status,
  telegramMessageId,
}: ClientBotMessage): ClientDialogMessageStatus {
  if (status === FAILED) return ClientDialogMessageStatus.FAILED;
  // One already in the chat may be pending again: its words are being changed.
  return (status === PENDING || status === SENDING) && !telegramMessageId
    ? ClientDialogMessageStatus.SENDING
    : ClientDialogMessageStatus.SENT;
}
