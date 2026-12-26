import { ClientBotDialog, ClientBotRequest } from '@prisma/client';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';

/** The model may be asked now, or why not. Null: the question is no longer the last one. */
export type DialogOpened =
  | { dialog: ClientBotDialog; request: ClientBotRequest }
  | { refusal: DialogRefusal }
  | null;
