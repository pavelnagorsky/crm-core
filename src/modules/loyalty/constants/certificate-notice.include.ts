import { Prisma } from '@prisma/client';

/** What a notice to the client of a certificate reads: its client and the location snapshot. */
export const CERTIFICATE_NOTICE_INCLUDE = {
  locations: { select: { locationId: true } },
  client: {
    select: { firstName: true, lastName: true, phone: true, email: true },
  },
} satisfies Prisma.LoyaltyAccountInclude;

export type CertificateNoticeRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof CERTIFICATE_NOTICE_INCLUDE;
}>;
