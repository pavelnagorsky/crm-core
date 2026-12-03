import { CertificateTemplateWithLocations } from './certificate-template-with-locations.interface.js';

/** A template with what the cabinet shows next to it. */
export interface CertificateTemplateView {
  template: CertificateTemplateWithLocations;
  /** Active locations of the template; empty with allLocations. */
  locations: { id: string; name: string }[];
  /** Currency of the brand locations. */
  currency: string;
  /** Sold certificates, without the ones voided with their sale. */
  soldCount: number;
}
