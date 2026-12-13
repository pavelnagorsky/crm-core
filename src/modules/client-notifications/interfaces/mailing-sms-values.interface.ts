/** Values of a mailing SMS, see SMS_MAILING_TEXT_VARIABLES; {salon} and {link} are filled by the queue. */
export interface MailingSmsValues {
  /** First name of the client (of the staff member in a test). */
  clientName: string;
  /** Title of the service of the visit; empty for LAPSED, BIRTHDAY and a one-off mailing. Cut to 30 characters with «…». */
  service: string;
  /** Name of the staff member; empty when unknown. */
  staff: string;
}
