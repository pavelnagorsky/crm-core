import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';

/** The header both sides prove themselves with. */
export function basicAuthorization({
  shopId,
  secretKey,
}: Pick<BepaidSettings, 'shopId' | 'secretKey'>): string {
  return `Basic ${Buffer.from(`${shopId}:${secretKey}`).toString('base64')}`;
}
