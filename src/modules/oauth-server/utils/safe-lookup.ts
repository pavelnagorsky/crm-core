import { lookup, LookupAddress, LookupOptions } from 'node:dns';
import { isBlockedAddress } from './blocked-address.js';

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * `lookup` for `https.request`: resolves the host, refuses it when any of its addresses is not public, and hands the
 * checked addresses to the socket. The socket connects to exactly what was checked, so a DNS answer cannot change
 * between the check and the connection. Handles both `all: true` (happy eyeballs) and single-address calls.
 */
export function safeLookup(
  hostname: string,
  options: LookupOptions,
  callback: LookupCallback,
): void {
  lookup(
    hostname,
    { all: true, family: options.family ?? 0 },
    (error, addresses) => {
      if (error) return callback(error, []);
      if (
        !addresses.length ||
        addresses.some((row) => isBlockedAddress(row.address))
      ) {
        const blocked: NodeJS.ErrnoException = new Error(
          `address of ${hostname} is not public`,
        );
        blocked.code = 'EADDRBLOCKED';
        return callback(blocked, []);
      }
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    },
  );
}
