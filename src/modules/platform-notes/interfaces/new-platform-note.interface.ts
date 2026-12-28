import { PlatformNoteSubject } from './platform-note-subject.interface.js';

export interface NewPlatformNote extends PlatformNoteSubject {
  text: string;
  /** Calendar day `YYYY-MM-DD` to return to the question. */
  followUpOn?: string | null;
}
