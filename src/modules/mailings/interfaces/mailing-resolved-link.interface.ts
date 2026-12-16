/** Where a mailing link leads (docs/mailings-api.md, section 6). */
export interface MailingResolvedLink {
  /** After /b/: `slug` of a location page or `slug/bookingSlug` in a network page. */
  path: string;
  serviceId: string | null;
  staffId: string | null;
  promotion: { id: string; code: string | null } | null;
  utm: { source: string; medium: string; campaign: string };
}
