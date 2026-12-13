/** Where a mailing link leads (docs/mailings-api.md, section 6). */
export interface MailingResolvedLink {
  slug: string;
  serviceId: string | null;
  staffId: string | null;
  promotion: { id: string; code: string | null } | null;
  utm: { source: string; medium: string; campaign: string };
}
