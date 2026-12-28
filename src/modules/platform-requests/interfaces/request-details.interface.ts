import { PlatformRequest, PlatformRequestEvent } from '@prisma/client';
import { SignedPrivateFile } from '../../files/interfaces/signed-private-file.interface.js';
import { PossibleUser } from './possible-user.interface.js';
import { RequestListItem } from './request-list-item.interface.js';
import { RequestMessageView } from './request-message-view.interface.js';

export interface RequestDetails extends RequestListItem {
  messages: RequestMessageView[];
  events: PlatformRequestEvent[];
  files: SignedPrivateFile[];
  possibleUser: PossibleUser | null;
  previous: PlatformRequest[];
  /** The mailbox a reply leaves from: the client's answer comes there. */
  replyMailbox: string;
}
