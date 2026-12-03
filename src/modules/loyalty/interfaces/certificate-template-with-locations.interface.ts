import { CertificateTemplate } from '@prisma/client';

export interface CertificateTemplateWithLocations extends CertificateTemplate {
  locations: { locationId: string }[];
}
