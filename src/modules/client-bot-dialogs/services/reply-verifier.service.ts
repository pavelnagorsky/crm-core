import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { AiModel } from '../../ai-model/ai-model.js';
import { AiRunUsage } from '../../ai-model/interfaces/ai-run-usage.interface.js';
import { askModel } from '../../ai-model/rules/ask-model.js';
import { Talk } from '../interfaces/talk.interface.js';
import { VERIFY_PROMPT } from '../rules/verify-prompt.js';

const verdictSchema = z.object({
  statement: z.string(),
  verdict: z.enum(['ok', 'no_source', 'person']),
});

/**
 * Whether the salon has really said what the bot is about to say. `replyFault` knows sums, times and promises by their
 * look; «да, с собакой можно» looks like nothing, so a second, separate question to the model compares it with the data.
 */
@Injectable()
export class ReplyVerifier {
  private readonly logger = new Logger(ReplyVerifier.name);

  constructor(private readonly model: AiModel) {}

  /** What is wrong with the reply, for the model that wrote it; null: it may be sent. */
  async faultOf(
    reply: string,
    /** What the client gets right after it; null: nothing. */
    after: string | null,
    data: string,
    talk: Talk,
    spent: AiRunUsage,
    signal: AbortSignal,
  ): Promise<string | null> {
    const said = await askModel(
      this.model,
      {
        messages: [
          { role: 'system', content: VERIFY_PROMPT },
          {
            role: 'user',
            content: JSON.stringify({
              data,
              talk: talk.before,
              question: talk.fresh,
              reply,
              ...(after && { after }),
            }),
          },
        ],
        tools: [],
        mayCallTools: false,
        signal,
      },
      spent,
    );
    const checked = readVerdict(said.text);
    if (checked?.verdict === 'ok') return null;
    this.logger.log(`reply is held back: ${checked?.verdict ?? 'unreadable'}`);
    // An answer nobody has checked is not sent either.
    if (!checked) return 'Ответ не удалось проверить по данным.';
    return checked.verdict === 'person'
      ? `Это решает только сотрудник: «${checked.statement}». Если вопрос клиента отвечен и без этих слов, убери их и ответь без инструмента. Если нет, вызови call_admin, а известное положи в say.`
      : `В данных салона этого нет: «${checked.statement}». Убери это. Если без этого ответа на вопрос нет, вызови call_admin.`;
  }
}

function readVerdict(text: string): z.output<typeof verdictSchema> | null {
  try {
    const json: unknown = JSON.parse(text.match(/\{.*\}/su)?.[0] ?? '');
    return verdictSchema.safeParse(json).data ?? null;
  } catch {
    return null;
  }
}
