/** Which future bookings of an abonement to release: local days, both inclusive. */
export interface AbonementReleaseRequest {
  accountId: string;
  /** YYYY-MM-DD in the location zone; absent - from today. */
  from?: string;
  /** YYYY-MM-DD in the location zone, inclusive; absent - no end. */
  to?: string;
  reason: 'FREEZE' | 'TRANSFER' | 'REFUND' | 'SALE_VOIDED';
}
