import { registerDecorator, ValidationArguments } from 'class-validator';
import {
  REPLY_LENGTH,
  REPLY_PARTS,
} from '../constants/conversation.constants.js';
import { ReplyClientDialogDto } from '../dto/reply-client-dialog.dto.js';

/** Says something, in words or with a photo, and fits a message of Telegram. */
export function IsReply() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isReply',
      target: target.constructor,
      propertyName,
      validator: {
        validate: (lines: unknown, { object }: ValidationArguments) =>
          isReply(lines, !!(object as ReplyClientDialogDto).photoId),
        defaultMessage: () =>
          `an answer has a text or a photo, up to ${REPLY_LENGTH} characters`,
      },
    });
}

function isReply(lines: unknown, hasPhoto: boolean): boolean {
  if (!Array.isArray(lines)) return false;
  const spans = lines.flatMap(
    (line: { spans?: { text?: unknown }[] } | null) => line?.spans ?? [],
  );
  const text = spans.map((span) => String(span?.text ?? '')).join('');
  return (
    (hasPhoto || !!text.trim()) &&
    text.length + lines.length <= REPLY_LENGTH &&
    spans.length <= REPLY_PARTS
  );
}
