import { serviceLines } from './booking-action-support.js';

const line = (serviceTitle: string, abonementAccountId: string | null) => ({
  serviceTitle,
  staffName: 'Мария',
  abonementAccountId,
});
const lines = (...items: ReturnType<typeof line>[]) =>
  serviceLines(items, '0', { currency: 'BYN' }).map((text) =>
    text.replaceAll('\u00a0', ' '),
  );

describe('serviceLines', () => {
  it('says why a visit costs nothing', () => {
    expect(lines(line('Маникюр', 'a'))).toEqual([
      'Маникюр',
      'Мария, 0,00 BYN',
      'По абонементу',
    ]);
  });

  it('names what goes by the abonement when not everything does', () => {
    expect(lines(line('Маникюр', 'a'), line('Педикюр', null)).at(-1)).toBe(
      'По абонементу: Маникюр',
    );
    expect(lines(line('Педикюр', null))).toHaveLength(2);
  });
});
