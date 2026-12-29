import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiModel } from '../../ai-model/ai-model.js';
import { nothingSpent } from '../../ai-model/rules/ask-model.js';
import { NOW } from '../testing/fixtures.js';
import { ReplyVerifier } from './reply-verifier.service.js';

const complete = vi.fn();
const verifier = new ReplyVerifier({
  name: 'model',
  complete,
} as unknown as AiModel);

const faultWhen = (text: string) => {
  complete.mockResolvedValue({
    text,
    toolCalls: [],
    isCut: false,
    usage: { inputTokens: 10, outputTokens: 1, cost: 0 },
  });
  return verifier.faultOf(
    'Да, вай-фай есть.',
    null,
    '{}',
    {
      before: [],
      fresh: ['Есть вай-фай?'],
      lastId: 'message',
      until: NOW,
      serverButtons: [],
    },
    nothingSpent(),
    new AbortController().signal,
  );
};

describe('ReplyVerifier', () => {
  beforeEach(() => vi.resetAllMocks());

  it('lets words with a source through', async () =>
    expect(await faultWhen('{"statement":"","verdict":"ok"}')).toBeNull());

  it('names the words without a source', async () =>
    expect(
      await faultWhen('{"statement":"вай-фай есть","verdict":"no_source"}'),
    ).toContain('вай-фай есть'));

  it('sends to a person what only a person decides', async () =>
    expect(
      await faultWhen('```json\n{"statement":"","verdict":"person"}\n```'),
    ).toContain('call_admin'));

  it('holds back what it could not check', async () =>
    expect(await faultWhen('Всё хорошо')).not.toBeNull());
});
