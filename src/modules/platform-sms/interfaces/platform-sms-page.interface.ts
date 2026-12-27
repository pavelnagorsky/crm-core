import { PlatformSmsCounts } from './platform-sms-counts.interface.js';
import { PlatformSmsRow } from './platform-sms-row.interface.js';

export interface PlatformSmsPage {
  rows: PlatformSmsRow[];
  brandNames: Map<string, string>;
  counts: PlatformSmsCounts;
}
