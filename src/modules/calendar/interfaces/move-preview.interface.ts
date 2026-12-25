export interface MovePreview {
  /** The visit fits at the new time, as in the calendar. */
  available: boolean;
  /** The client gets a message about the move. */
  notifiesClient: boolean;
}
