import { uuidV5 } from './uuid-v5.js';

/** The DNS namespace of RFC 9562. */
const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('uuidV5', () => {
  it('matches the reference value', () => {
    expect(uuidV5(DNS, 'www.example.com')).toBe(
      '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    );
  });

  it('gives another id for another name', () => {
    expect(uuidV5(DNS, 'a')).not.toBe(uuidV5(DNS, 'b'));
  });
});
