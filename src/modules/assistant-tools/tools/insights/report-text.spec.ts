import {
  countLine,
  daysText,
  deltaText,
  moneyLine,
  percentLine,
  percentText,
  quantityText,
  relativeChange,
} from './report-text.js';
import { changesLine, revenueDrivers } from './revenue-movers.js';
import { plain } from './testing/insights-context.js';

describe('report text', () => {
  it('words changes as the product plan asks', () => {
    expect(plain(moneyLine('Выручка', 18420, 20240, 'BYN'))).toBe(
      'Выручка: 18 420,00 BYN, было 20 240,00 BYN, на 9% меньше.',
    );
    expect(countLine('Визиты', 312, 325)).toBe('Визиты: 312, было 325.');
    expect(percentLine('Загрузка', 63, 71)).toBe('Загрузка: 63%, было 71%.');
    expect(percentLine('Загрузка', 63.25, null)).toBe('Загрузка: 63,3%.');
    expect(relativeChange(10, 0)).toBe('раньше не было');
    expect(relativeChange(100, 100.2)).toBe('почти столько же');
    expect(deltaText(12.4)).toBe('на 12% больше');
    expect(deltaText(null)).toBeNull();
  });

  it('never prints raw floats', () => {
    expect(percentText(0.6333 * 100)).toBe('63,3%');
    expect(quantityText('1.500')).toBe('1,5');
    expect(daysText(1)).toBe('1 день');
    expect(daysText(24)).toBe('24 дня');
    expect(daysText(5)).toBe('5 дней');
    expect(daysText(2.46)).toBe('2,5 дня');
  });

  it('splits a revenue change into visits and the average check exactly', () => {
    const line = revenueDrivers(
      { visits: 312, avgCheck: 59.04, revenue: 18420 },
      { visits: 325, avgCheck: 62.28, revenue: 20240 },
      'BYN',
    );
    expect(plain(line!)).toBe(
      'Что повлияло: визитов меньше - минус 809,64 BYN, средний чек ниже - минус 1 010,36 BYN.',
    );
    expect(
      revenueDrivers(
        { visits: 3, avgCheck: 10, revenue: 30 },
        { visits: 0, avgCheck: 0, revenue: 0 },
        'BYN',
      ),
    ).toBeNull();
  });

  it('names the biggest changes first and skips the unchanged', () => {
    const line = changesLine(
      'Сотрудники',
      [
        { name: 'Ольга', difference: 300 },
        { name: 'Ирина', difference: 0 },
        { name: 'Мария', difference: -900 },
        { name: 'Анна', difference: 50 },
      ],
      'BYN',
    );
    expect(plain(line!)).toBe(
      'Сотрудники: Мария - минус 900,00 BYN, Ольга - плюс 300,00 BYN.',
    );
    expect(changesLine('Сотрудники', [], 'BYN')).toBeNull();
  });
});
