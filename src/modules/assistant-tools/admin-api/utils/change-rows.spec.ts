import { changeRows } from './change-rows.js';

describe('changeRows', () => {
  it('leaves out what stays the same and shows the old value of the rest', () => {
    expect(
      changeRows(
        {
          name: 'Центр',
          isActive: false,
          comment: 'Вход со двора',
          days: ['MON'],
        },
        { name: 'Центр', isActive: true, comment: null, days: ['MON'] },
      ),
    ).toEqual([
      { label: 'comment', value: 'пусто → Вход со двора' },
      { label: 'isActive', value: 'да → нет' },
    ]);
  });

  it('writes nested data in words and nothing is lost', () => {
    expect(
      changeRows(
        {
          hours: [
            { day: 'MONDAY', from: '09:00' },
            { day: 'SUNDAY', from: null },
          ],
          tags: [],
        },
        null,
      ),
    ).toEqual([
      {
        label: 'hours',
        value: 'day: MONDAY, from: 09:00; day: SUNDAY, from: пусто',
      },
      { label: 'tags', value: 'пусто' },
    ]);
  });

  it('shows a field the current record does not have', () => {
    expect(changeRows({ reason: 'x' }, { name: 'y' })).toEqual([
      { label: 'reason', value: 'x' },
    ]);
  });

  it('says what leaves a list, not only what is added', () => {
    const monday = { weekday: 1, open: '09:00' };
    const saturday = { weekday: 6, open: '10:00' };
    expect(changeRows({ week: [saturday] }, { week: [monday] })).toEqual([
      {
        label: 'week',
        value:
          'убрать: open: 09:00, weekday: 1. добавить: open: 10:00, weekday: 6',
      },
    ]);
    expect(changeRows({ ids: ['b', 'a'] }, { ids: ['a', 'b'] })).toEqual([
      { label: 'ids', value: 'новый порядок: b; a' },
    ]);
  });

  it('names the inner field that changes, a lost one too', () => {
    expect(
      changeRows(
        { form: { color: 'red', size: 1 } },
        { form: { color: 'blue', size: 1, note: 'x' } },
      ),
    ).toEqual([
      { label: 'form.color', value: 'blue → red' },
      { label: 'form.note', value: 'x → пусто' },
    ]);
  });
});
