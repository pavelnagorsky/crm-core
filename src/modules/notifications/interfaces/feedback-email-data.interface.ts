import { PlatformRequestKind } from '@prisma/client';

/** A form of the marketing site as its emails show it. */
export interface FeedbackEmailData {
  requestId: string;
  /** Texts of the letters: a demo or a move. */
  variant: PlatformRequestKind;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  adminLink: string;
}
