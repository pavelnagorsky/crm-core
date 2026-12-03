import { SeriesGranularity } from '../../dashboard/enums/series-granularity.enum.js';
import { CertificateLedgerRange } from './certificate-ledger-range.interface.js';

export interface CertificateRevenueSeriesRange extends CertificateLedgerRange {
  granularity: SeriesGranularity;
  timezone: string;
}
