export interface SmsGatewayMessage {
  /** E.164 */
  phone: string;
  text: string;
  sender: string;
}
