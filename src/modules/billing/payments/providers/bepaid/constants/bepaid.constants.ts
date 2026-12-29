export const BEPAID_CODE = 'bepaid';

export const BEPAID_CHECKOUT_URL = 'https://checkout.bepaid.by';
export const BEPAID_GATEWAY_URL = 'https://gateway.bepaid.by';

/** Of the two services: pages and transactions. */
export const BEPAID_CHECKOUT_VERSION = '2';
export const BEPAID_GATEWAY_VERSION = '3';

/** A bank may think for long over a charge. A question of ours has somebody waiting for the answer. */
export const BEPAID_MOVE_TIMEOUT_MS = 30_000;
export const BEPAID_READ_TIMEOUT_MS = 8_000;

/** Our payment rules sell in Belarus only; another country is another shop. */
export const BEPAID_COUNTRY = 'BY';
export const BEPAID_CURRENCY = 'BYN';

/** Seconds before the page returns the payer by itself. */
export const BEPAID_AUTO_RETURN_SECONDS = 3;
