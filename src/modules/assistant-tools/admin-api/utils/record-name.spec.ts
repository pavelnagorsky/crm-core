import { recordName } from './record-name.js';

it.each([
  [{ name: 'Стрижка', text: null }, 'Стрижка'],
  [{ firstName: 'Анна', lastName: 'К' }, 'Анна К'],
  [{ number: 12, clientFirstName: 'Анна', clientLastName: null }, '№ 12, Анна'],
  [
    { authorFirstName: 'Анна', text: `${'о'.repeat(80)}!` },
    `Анна, «${'о'.repeat(80)}...»`,
  ],
  [{ id: '1' }, null],
  [null, null],
])('names %j', (record, name) => {
  expect(recordName(record)).toBe(name);
});
