import { AssistantActionStatus } from '@prisma/client';
import { INTERNAL_ERROR } from '../../assistant-tools/constants/tool-error-messages.js';
import { ToolResult } from '../../assistant-tools/interfaces/tool-result.interface.js';

const { DONE, FAILED } = AssistantActionStatus;

const NOT_DONE = 'Не получилось. Напишите ещё раз, что сделать.';

/** Nobody knows how it ended, so the words never ask to repeat it. */
export const ACTION_LOST = {
  status: FAILED,
  result: 'Не знаем, сохранилось ли это. Проверьте в кабинете Klendo.',
};

/** The end of an action in the words for the person. */
export function actionEnd(result: ToolResult): {
  status: AssistantActionStatus;
  result: string | null;
} {
  if (!result.isError) return { status: DONE, result: result.notice ?? null };
  // It broke somewhere: maybe after the write.
  if (result.errorCode === INTERNAL_ERROR) return ACTION_LOST;
  return { status: FAILED, result: result.forPerson ?? NOT_DONE };
}
