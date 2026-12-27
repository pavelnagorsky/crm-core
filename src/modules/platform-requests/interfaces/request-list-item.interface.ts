import { PlatformRequest } from '@prisma/client';
import { NamedRef } from './named-ref.interface.js';

export interface RequestListItem {
  request: PlatformRequest;
  user: NamedRef | null;
  business: NamedRef | null;
  attachments: number;
}
