import { AssistantAction, AssistantActionStatus } from '@prisma/client';
import { OfferedAction } from '../interfaces/offered-action.interface.js';
import { ToolPreview } from '../../assistant-tools/interfaces/tool-preview.interface.js';
import { TelegramActionView } from '../../telegram/interfaces/telegram-action-view.interface.js';

export const previewOf = (action: Pick<AssistantAction, 'preview'>) =>
  action.preview as unknown as ToolPreview;

/** The choices of the request that offered it: something else instead, then the rest of the request. */
export const actionChoices = ({
  preview,
  rest,
}: Pick<OfferedAction, 'preview' | 'rest'>): string[] =>
  [preview.other, rest].filter((choice) => choice !== null);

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
    next: null,
  };
  const ended = {
    ...view,
    state: 'final' as const,
    next: action.rest
      ? {
          label: action.rest,
          request: action.requestId,
          index: other ? 1 : 0,
        }
      : null,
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
        ...ended,
        text: { ...facts, tone: 'good', title: titles.done },
        notice: action.result,
      };
    case FAILED:
      return {
        ...ended,
        text: { ...facts, tone: 'bad', title: titles.notDone },
        notice: action.result,
      };
    case DROPPED:
      return {
        ...ended,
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
    [AssistantActionStatus.DROPPED]: `${titles.notDone}: карточка закрыта, человек отказался или попросил другое`,
  }[action.status];
  const isWaiting = action.status === AssistantActionStatus.WAITING;
  const rest = action.rest
    ? ` Осталось из просьбы: «${action.rest}», ${isWaiting ? 'кнопка для этого появится после первой. Новая карточка закроет эту: если просьба та же, повтори это в rest_of_request' : 'для этого под карточкой своя кнопка'}.`
    : '';
  return `Человек увидел карточку «${titles.ask}» с кнопкой: ${what}. Итог: ${outcome}.${rest}`;
}
