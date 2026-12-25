import { INTERNAL_ERROR } from '../../assistant-tools/constants/tool-error-messages.js';
import { ACTION_LOST, actionEnd } from './action-end.js';

describe('actionEnd', () => {
  it('done: tells what the client gets', () => {
    expect(actionEnd({ text: 'ok', notice: 'Сообщим' })).toEqual({
      status: 'DONE',
      result: 'Сообщим',
    });
    expect(actionEnd({ text: 'ok' }).result).toBeNull();
  });

  it('refused: only the words for the person', () => {
    const refused = { text: 'Занято. Возьмите start_at.', isError: true };
    expect(actionEnd({ ...refused, forPerson: 'Занято.' })).toEqual({
      status: 'FAILED',
      result: 'Занято.',
    });
    expect(actionEnd(refused).result).toMatch(/^Не получилось/);
  });

  it('broken: nobody knows whether it was saved', () => {
    const broken = { text: 'x', isError: true, errorCode: INTERNAL_ERROR };
    expect(actionEnd(broken)).toEqual(ACTION_LOST);
  });
});
