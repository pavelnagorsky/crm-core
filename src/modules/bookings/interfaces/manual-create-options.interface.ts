/** What the caller of a manual create may do, from its permissions. */
export interface ManualCreateOptions {
  /** With booking.own:write only: the staff member who must take one of the services. */
  ownStaffId?: string;
  /** sale.price.override:write: custom prices and discount picks. */
  canOverridePrice: boolean;
  /** inventory:write: missing stock of sold products is received (adjustMissingStock). */
  canAdjustStock: boolean;
}
