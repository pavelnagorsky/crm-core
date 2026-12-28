export interface StaffClientWaitingNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  clientName: string;
  /** Null: a photo without words. */
  messageText: string | null;
  /** The chat in «Диалоги». */
  dialogUrl: string;
}
