/** Dialogues an administrator gives back. */
export interface AiDialogsGift {
  /** The paid month that gets them; null: a trial, its counter goes down instead. */
  periodId: string | null;
  dialogs: number;
  reason: string;
}
