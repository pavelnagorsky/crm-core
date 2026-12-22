import { BlockList, isIP } from 'node:net';

/**
 * Addresses a metadata download never connects to: local, private, shared, link-local, multicast and reserved
 * networks, and every IPv6 form that carries an IPv4 address (mapped, compatible, NAT64, 6to4).
 */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  BLOCKED.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  BLOCKED.addSubnet(network, prefix, 'ipv6');
BLOCKED.addAddress('::1', 'ipv6');

/**
 * IPv4-mapped IPv6 (`::ffff:a.b.c.d`). A BlockList subnet for it would match every IPv4 address too, so it is
 * recognised from the canonical form instead.
 */
function isIpv4Mapped(address: string): boolean {
  return new URL(`http://[${address}]`).hostname.startsWith('[::ffff:');
}

/** True for an address that is not public, and for anything that is not an IP address at all. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return BLOCKED.check(address, 'ipv4');
  if (family === 6)
    return isIpv4Mapped(address) || BLOCKED.check(address, 'ipv6');
  return true;
}
