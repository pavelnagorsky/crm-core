import { File } from '@prisma/client';

/** Who issued the certificate: the brand and its requisites for the blank. */
export interface CertificateIssuerView {
  brandName: string;
  logo: Pick<File, 'id' | 'fileName' | 'url'> | null;
  legalName: string | null;
  taxId: string | null;
  legalAddress: string | null;
}
