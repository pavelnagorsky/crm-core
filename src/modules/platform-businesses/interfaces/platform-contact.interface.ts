import { PlatformContactKind } from '../enums/platform-contact-kind.enum.js';

export interface PlatformContact {
  kind: PlatformContactKind;
  name: string | null;
  /** A phone, or an email for `OWNER_EMAIL`. */
  value: string;
}
