/** A location's account at an SMS service; `secret` is plain text here and never leaves the server. */
export interface SmsCredentials {
  login: string;
  secret: string;
}
