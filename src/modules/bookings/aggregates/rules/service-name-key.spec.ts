import { serviceNameKey } from './service-name-key.js';

describe('serviceNameKey', () => {
  it.each([
    'Мужская стрижка',
    '  мужская   СТРИЖКА ',
    'Мужская стрижка.',
    '«Мужская» - стрижка!',
    'Мужская\u00a0стрижка',
    'Мужская/стрижка',
  ])('%s is the same service', (title) => {
    expect(serviceNameKey(title)).toBe('мужская стрижка');
  });

  it('reads «ё» as «е» and keeps numbers', () => {
    expect(serviceNameKey('Удаление волос: ещё 2 зоны')).toBe(
      'удаление волос еще 2 зоны',
    );
  });

  it('does not guess synonyms or word order', () => {
    expect(serviceNameKey('Стрижка мужская')).not.toBe(
      serviceNameKey('Мужская стрижка'),
    );
    expect(serviceNameKey('Маникюр + покрытие')).toBe('маникюр покрытие');
  });

  it('a name without words is no service', () => {
    expect(serviceNameKey(' *** ')).toBeNull();
  });
});
