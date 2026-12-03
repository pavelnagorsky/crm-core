import {
  CERTIFICATE_CODE_ALPHABET,
  PUBLIC_TOKEN_ALPHABET,
} from '../constants/loyalty.constants.js';
import {
  certificatePublicUrl,
  formatCertificateCode,
  formatCertificateSerial,
  generateCertificateCode,
  generatePublicToken,
  normalizeCertificateCode,
} from './certificate-code.rules.js';

describe('certificate code rules', () => {
  it('generates 7 characters of the alphabet without confusable ones', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCertificateCode();
      expect(code).toHaveLength(7);
      for (const char of code) expect(CERTIFICATE_CODE_ALPHABET).toContain(char);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it('takes characters by the random index', () => {
    expect(generateCertificateCode(() => 0)).toBe('2222222');
    expect(
      generateCertificateCode((max) => max - 1),
    ).toBe('ZZZZZZZ');
  });

  it('generates an 11-character public token without look-alike characters', () => {
    const token = generatePublicToken();
    expect(token).toHaveLength(11);
    for (const char of token) expect(PUBLIC_TOKEN_ALPHABET).toContain(char);
    for (const char of '0Oo1Il') expect(PUBLIC_TOKEN_ALPHABET).not.toContain(char);
  });

  it.each([
    ['K7M-4QX2', 'K7M4QX2'],
    ['k7m4qx2', 'K7M4QX2'],
    [' k7m 4qx-2 ', 'K7M4QX2'],
    ['K7M--4QX2', 'K7M4QX2'],
  ])('normalizes %j', (input, expected) => {
    expect(normalizeCertificateCode(input)).toBe(expected);
  });

  it.each(['', 'K7M4QX', 'K7M4QX22', 'K0M4QX2', 'KOM4QX2', 'K1M4QX2', 'KIM4QX2', 'KLM4QX2', 'K7M_4QX'])(
    'rejects %j',
    (input) => {
      expect(normalizeCertificateCode(input)).toBeNull();
    },
  );

  it('formats the code and the serial number', () => {
    expect(formatCertificateCode('K7M4QX2')).toBe('K7M-4QX2');
    expect(formatCertificateSerial(124)).toBe('№ 000124');
    expect(formatCertificateSerial(1234567)).toBe('№ 1234567');
  });

  it('builds the public link from the frontend domain', () => {
    expect(certificatePublicUrl('https://klendo.by/', 'Ab3dE7kQ9z')).toBe(
      'https://klendo.by/c/Ab3dE7kQ9z',
    );
    expect(certificatePublicUrl('http://localhost:8083', 'Ab3dE7kQ9z')).toBe(
      'http://localhost:8083/c/Ab3dE7kQ9z',
    );
    expect(certificatePublicUrl('klendo.by', 'Ab3dE7kQ9z')).toBe(
      'https://klendo.by/c/Ab3dE7kQ9z',
    );
  });
});
