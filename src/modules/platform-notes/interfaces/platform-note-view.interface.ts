import { PlatformNote } from '@prisma/client';

export interface PlatformNoteView extends PlatformNote {
  authorName: string | null;
}
