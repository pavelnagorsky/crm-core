import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';

/** What narrows and orders the certificates of a brand. */
export interface CertificateFilter {
  search?: string;
  status?: CertificateStatusFilter;
  /** The sale location. */
  locationId?: string;
  clientId?: string;
  orderBy?: CertificateOrderBy;
  orderDirection?: OrderDirection;
}
