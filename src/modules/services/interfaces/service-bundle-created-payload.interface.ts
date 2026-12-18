export interface ServiceBundleCreatedPayload {
  title: string;
  pricingMode: string;
  executionMode: string;
  itemTitles: string;
  fixedPrice?: string;
  currency?: string;
  /** For how many people; absent for one. */
  people?: number;
}
