/** Names the audience line of a one-off mailing is written with, by id. */
export interface MailingAudienceNames {
  locations: ReadonlyMap<string, string>;
  staff: ReadonlyMap<string, string>;
  services: ReadonlyMap<string, string>;
  levels: ReadonlyMap<string, string>;
}
