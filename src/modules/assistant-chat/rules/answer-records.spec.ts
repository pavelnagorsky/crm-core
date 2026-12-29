import { ToolRecord } from '../../assistant-tools/interfaces/tool-record.interface.js';
import { answerRecords } from './answer-records.js';

const visit = (
  id: string,
  name: string,
  time: string,
  day = '25 декабря',
): ToolRecord => ({
  kind: 'booking',
  id,
  clientId: `of-${id}`,
  name,
  day,
  time,
});
const client = (id: string, name: string): ToolRecord => ({
  kind: 'client',
  id,
  name,
});
const labels = (answer: string, read: ToolRecord[]) =>
  answerRecords(answer, read).map(({ label }) => label);

describe('answerRecords', () => {
  it('gives the bookings in the order of the answer', () => {
    const read = [
      visit('1', 'Анна Ковалёва', '14:00'),
      visit('2', 'Ольга', '12:00'),
      visit('3', 'Ирина Лис', '16:00'),
    ];
    expect(
      answerRecords('Завтра двое:\n- 12:00 Ольга\n- 14:00 Анна, стрижка', read),
    ).toEqual([
      { kind: 'booking', id: '2', label: '12:00 Ольга' },
      { kind: 'booking', id: '1', label: '14:00 Анна Ковалёва' },
    ]);
  });

  it.each([
    'Анна Ковалёва не была 5 недель.',
    'У Анны Ковалёвой 3 визита.',
    'Напишите Анне Ковалевой.',
    'Ковалёва Анна была 12 мая.',
  ])('finds the client in: %s', (answer) => {
    expect(answerRecords(answer, [client('a', 'Анна Ковалёва')])).toEqual([
      { kind: 'client', id: 'a', label: 'Анна Ковалёва' },
    ]);
  });

  it.each([
    'Анна свободна в 14:00.',
    'Анна Петрова и Ольга Ковалёва.',
    'Аннушка Ковалёва.',
    'Клиентов нет.',
  ])('takes nobody else for the client: %s', (answer) => {
    expect(answerRecords(answer, [client('a', 'Анна Ковалёва')])).toEqual([]);
  });

  it('knows a short name from a longer one', () => {
    const read = [client('a', 'Аня'), client('b', 'Анна')];
    expect(labels('Пришла Анна.', read)).toEqual(['Анна']);
    expect(labels('Спросите Аню.', read)).toEqual(['Аня']);
  });

  it('a booking named without its time opens the client', () => {
    const read = [visit('1', 'Анна Ковалёва', '14:00')];
    expect(answerRecords('Последней придёт Анна Ковалёва.', read)).toEqual([
      { kind: 'client', id: 'of-1', label: 'Анна Ковалёва' },
    ]);
  });

  it('a client with a booking among the buttons is not there twice', () => {
    const read = [
      visit('1', 'Анна Ковалёва', '14:00'),
      client('of-1', 'Анна Ковалёва'),
    ];
    expect(labels('14:00 Анна Ковалёва', read)).toEqual([
      '14:00 Анна Ковалёва',
    ]);
  });

  it('tells the days apart', () => {
    const read = [
      visit('1', 'Анна', '14:00', '5 декабря'),
      visit('2', 'Анна', '14:00', '25 декабря'),
      visit('3', 'Ольга', '15:00', '26 декабря'),
    ];
    expect(labels('25 декабря, 14:00 Анна', read)).toEqual(['14:00 Анна']);
    expect(
      labels('25 декабря, 14:00 Анна\n26 декабря, 15:00 Ольга', read),
    ).toEqual(['25 декабря, 14:00 Анна', '26 декабря, 15:00 Ольга']);
    // «Сегодня» is a day too: Анна stays.
    expect(
      labels('Сегодня: 14:00 Анна\n26 декабря: 15:00 Ольга', read.slice(1)),
    ).toEqual(['25 декабря, 14:00 Анна', '26 декабря, 15:00 Ольга']);
  });

  it('takes the namesake with the last name the answer has', () => {
    const read = [
      visit('1', 'Анна Ковалёва', '14:00'),
      visit('2', 'Анна Петрова', '14:00'),
    ];
    expect(labels('14:00 Анна Петрова, стрижка', read)).toEqual([
      '14:00 Анна Петрова',
    ]);
    expect(labels('14:00 Анна, стрижка', read)).toHaveLength(2);
  });

  it('tells full namesakes apart by the last visit', () => {
    const read: ToolRecord[] = [
      { kind: 'client', id: 'a', name: 'Анна Лис', lastVisit: '5 мая' },
      { kind: 'client', id: 'b', name: 'Анна Лис', lastVisit: '12 мая' },
    ];
    expect(labels('Есть две Анны Лис.', read)).toEqual([
      'Анна Лис, 5 мая',
      'Анна Лис, 12 мая',
    ]);
  });

  it('knows a double last name', () => {
    expect(
      labels('Была Анна Петрова-Лис.', [client('a', 'Анна Петрова-Лис')]),
    ).toEqual(['Анна Петрова-Лис']);
  });

  it('keeps up to 20', () => {
    const read = Array.from({ length: 25 }, (_, i) =>
      client(`${i}`, `Анна Б${i}`),
    );
    expect(
      answerRecords(read.map(({ name }) => name).join('\n'), read),
    ).toHaveLength(20);
  });
});
