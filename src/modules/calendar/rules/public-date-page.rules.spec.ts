import { publicDatePage } from './public-date-page.rules.js';

const page = (from?: string, to?: string) =>
  publicDatePage({ from, to }, '2026-12-10', '2027-01-08');

describe('publicDatePage', () => {
  it.each([
    [
      'nothing asked: 14 days from today',
      undefined,
      undefined,
      '2026-12-10',
      '2026-12-23',
    ],
    ['only from', '2026-12-20', undefined, '2026-12-20', '2027-01-02'],
    ['only to', undefined, '2026-12-30', '2026-12-17', '2026-12-30'],
    [
      'clamped to today',
      '2026-12-01',
      '2026-12-12',
      '2026-12-10',
      '2026-12-12',
    ],
    [
      'clamped to the window',
      '2027-01-05',
      '2027-01-20',
      '2027-01-05',
      '2027-01-08',
    ],
  ])('%s', (_, from, to, first, last) => {
    expect(page(from, to)).toEqual({ from: first, to: last });
  });

  it('has nothing outside the window', () => {
    expect(page('2027-01-09', '2027-01-20')).toBeNull();
    expect(page('2026-12-01', '2026-12-09')).toBeNull();
  });
});
