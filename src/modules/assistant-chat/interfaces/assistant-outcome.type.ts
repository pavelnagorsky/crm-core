import { AssistantRequestStatus } from '@prisma/client';
import { AssistantAnswer } from './assistant-answer.interface.js';

/** How a request ended. */
export type AssistantOutcome =
  | { status: typeof AssistantRequestStatus.DONE; answer: AssistantAnswer }
  | { status: typeof AssistantRequestStatus.STOPPED }
  | { status: typeof AssistantRequestStatus.FAILED; errorCode: string };
