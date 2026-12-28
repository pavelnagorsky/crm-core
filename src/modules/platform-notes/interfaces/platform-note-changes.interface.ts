export interface PlatformNoteChanges {
  text?: string;
  /** Null removes the day; a new day opens the follow-up again. */
  followUpOn?: string | null;
}
