import { lookup } from 'node:dns';
import { isBlockedAddress } from './blocked-address.js';
import { safeLookup } from './safe-lookup.js';

vi.mock('node:dns', () => ({ lookup: vi.fn() }));

describe('isBlockedAddress', () => {
  it.each([
    '0.1.2.3',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.254',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '224.0.0.1',
    '239.255.255.250',
    '255.255.255.255',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:8.8.8.8',
    '0:0:0:0:0:ffff:7f00:1',
    '::127.0.0.1',
    '64:ff9b::a00:1',
    '2002:a00:1::',
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    '8.8.8.8',
    '93.184.216.34',
    '172.32.0.1',
    '100.128.0.1',
    '2606:4700::1111',
  ])('lets the public %s through', (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe('safeLookup', () => {
  const resolve = (addresses: { address: string; family: number }[]) =>
    vi
      .mocked(lookup)
      .mockImplementation(((
        _host: string,
        _options: unknown,
        callback: (error: null, rows: typeof addresses) => void,
      ) => callback(null, addresses)) as unknown as typeof lookup);

  it('hands the checked public addresses to the socket', () => {
    resolve([{ address: '93.184.216.34', family: 4 }]);
    const single = vi.fn();
    safeLookup('example.com', {}, single);
    expect(single).toHaveBeenCalledWith(null, '93.184.216.34', 4);
    const all = vi.fn();
    safeLookup('example.com', { all: true }, all);
    expect(all).toHaveBeenCalledWith(null, [
      { address: '93.184.216.34', family: 4 },
    ]);
  });

  it('refuses a host when any of its addresses is not public', () => {
    resolve([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ]);
    const callback = vi.fn();
    safeLookup('rebind.example', { all: true }, callback);
    expect(callback.mock.calls[0][0]).toMatchObject({ code: 'EADDRBLOCKED' });
  });
});
