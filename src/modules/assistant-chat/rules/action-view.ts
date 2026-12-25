import { AssistantAction, AssistantActionStatus } from '@prisma/client';
import { ToolPreview } from '../../assistant-tools/interfaces/tool-preview.interface.js';
import { TelegramActionView } from '../../telegram/interfaces/telegram-action-view.interface.js';

export const previewOf = (action: Pick<AssistantAction, 'preview'>) =>
  action.preview as unknown as ToolPreview;

/** How the action looks in the chat now. */
export function actionView(
  action: AssistantAction,
  now: Date,
): TelegramActionView {
  const {
    titles,
    subject,
    when,
    changes,
    lines,
    quote,
    place,
    notice,
    confirm,
    drop,
    other,
  } = previewOf(action);
  const facts = { subject, when, changes, lines, quote, place };
  const view = {
    id: action.id,
    notice: null,
    confirm: [],
    other: null,
    drop,
  };
  const { WAITING, RUNNING, DONE, FAILED, DROPPED } = AssistantActionStatus;
  switch (action.status) {
    case WAITING:
      return action.expiresAt > now
        ? {
            ...view,
            state: 'waiting',
            text: { ...facts, tone: 'check', title: titles.ask },
            notice,
            confirm: confirm.map(({ label, danger }) => ({ label, danger })),
            other: other ? { label: other, request: action.requestId } : null,
          }
        : {
            ...view,
            state: 'expired',
            text: { ...facts, tone: 'wait', title: titles.notDone },
          };
    case RUNNING:
      return {
        ...view,
        state: 'unclear',
        text: { ...facts, tone: 'wait', title: 'Ещё выполняется' },
        notice: 'Нажмите «Проверить» через несколько секунд.',
      };
    case DONE:
      return {
        ...view,
        state: 'final',
        text: { ...facts, tone: 'good', title: titles.done },
        notice: action.result,
      };
    case FAILED:
      return {
        ...view,
        state: 'final',
        text: { ...facts, tone: 'bad', title: titles.notDone },
        notice: action.result,
      };
    case DROPPED:
      return {
        ...view,
        state: 'final',
        // The person's own choice, not a failure.
        text: { ...facts, tone: 'check', title: titles.notDone },
      };
  }
}

/** The same for the model, as the answer to its own call. */
export function actionForModel(action: AssistantAction, now: Date): string {
  const { titles, subject, when, changes, lines } = previewOf(action);
  const what = [
    subject,
    when,
    ...changes.map(({ label, value }) => `${label}: ${value}`),
    ...lines,
  ]
    .filter(Boolean)
    .join('; ');
  const outcome = {
    [AssistantActionStatus.WAITING]:
      action.expiresAt > now
        ? 'кнопку ещё не нажали'
        : 'кнопку не нажали, она устарела',
    [AssistantActionStatus.RUNNING]: 'выполняется',
    [AssistantActionStatus.DONE]: action.result
      ? `${titles.done}: ${action.result}`
      : titles.done,
    [AssistantActionStatus.FAILED]: `${titles.notDone}: ${action.result ?? ''}`,
    [AssistantActionStatus.DROPPED]: `${titles.notDone}: человек отказался`,
  }[action.status];
  return `Человек увидел карточку «${titles.ask}» с кнопкой: ${what}. Итог: ${outcome}.`;
}
