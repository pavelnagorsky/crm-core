import { AiSettings } from '../../ai-allowance/services/ai-settings.service.js';
import { AiCompletionInput } from '../interfaces/ai-model.interface.js';
import { AiRefusal } from './ai-model.js';
import { OpenAiChatModel } from './openai-chat.model.js';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

const settings = {
  config: { baseUrl: 'https://ai.test/v1/', apiKey: 'secret', model: 'm' },
} as AiSettings;
const input = (patch: Partial<AiCompletionInput> = {}): AiCompletionInput => ({
  messages: [{ role: 'user', content: 'Кто завтра?' }],
  tools: [{ name: 'get_day', description: 'd', parameters: {} }],
  mayCallTools: true,
  signal: new AbortController().signal,
  ...patch,
});
const ok = (message: object | undefined, more: object = {}) =>
  new Response(JSON.stringify({ choices: [{ message }], ...more }));

describe('OpenAiChatModel', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const sent = () =>
    JSON.parse(fetchMock.mock.calls.at(-1)![1]!.body as string) as Record<
      string,
      unknown
    >;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks the service and reads the text, the calls and what was spent', async () => {
    fetchMock.mockResolvedValue(
      ok(
        {
          content: ' Сейчас ',
          tool_calls: [
            { id: 'c', function: { name: 'get_day', arguments: '{}' } },
          ],
        },
        { usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.001 } },
      ),
    );
    expect(await new OpenAiChatModel(settings).complete(input())).toEqual({
      text: 'Сейчас',
      isCut: false,
      toolCalls: [{ id: 'c', name: 'get_day', arguments: '{}' }],
      usage: { inputTokens: 10, outputTokens: 2, cost: 0.001 },
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://ai.test/v1/chat/completions',
    );
    expect(sent()).toMatchObject({ model: 'm', tool_choice: 'auto' });
  });

  it('switches the thinking of the model off', async () => {
    fetchMock.mockResolvedValue(ok({ content: 'Трое' }));
    await new OpenAiChatModel(settings).complete(input());
    expect(sent()).toMatchObject({ reasoning: { effort: 'none' } });
  });

  it('sends back calls with their answers, on the last step without new ones', async () => {
    fetchMock.mockResolvedValue(ok({ content: 'Трое' }));
    const call = { id: 'c', name: 'get_day', arguments: '{"a":1}' };
    await new OpenAiChatModel(settings).complete(
      input({
        mayCallTools: false,
        messages: [
          { role: 'assistant', content: '', toolCalls: [call] },
          { role: 'tool', callId: 'c', content: 'три записи' },
        ],
      }),
    );
    expect(sent()).toMatchObject({
      tool_choice: 'none',
      messages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'c',
              type: 'function',
              function: { name: 'get_day', arguments: '{"a":1}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'c', content: 'три записи' },
      ],
    });
  });

  it('takes what a service leaves out or counts its own way', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'length',
              message: { content: 'Тр', tool_calls: [{}] },
            },
          ],
          usage: { prompt_tokens: 10.7, completion_tokens: -1, cost: '0.1' },
        }),
      ),
    );
    expect(await new OpenAiChatModel(settings).complete(input())).toEqual({
      text: 'Тр',
      isCut: true,
      toolCalls: [{ id: 'call0', name: '', arguments: '' }],
      usage: {
        inputTokens: 10,
        outputTokens: 0,
        cost: expect.closeTo(0.000_01),
      },
    });
  });

  it('estimates the money when the service tells nothing', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Да' } }] }),
      ),
    );
    const { usage } = await new OpenAiChatModel(settings).complete(input());
    expect(usage.cost).toBeGreaterThan(0);
  });

  it('repeats once when the service is busy', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(ok({ content: 'Трое' }));
    const { text } = await new OpenAiChatModel(settings).complete(input());
    expect(text).toBe('Трое');
  });

  it('fails on a refusal without a repeat', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    await expect(
      new OpenAiChatModel(settings).complete(input()),
    ).rejects.toThrow('answered 401');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tells a service it never reached from one that broke off', async () => {
    const failure = (code: string) =>
      new TypeError('fetch failed', {
        cause: Object.assign(new Error(code), { code }),
      });
    fetchMock.mockRejectedValueOnce(failure('ECONNREFUSED'));
    await expect(
      new OpenAiChatModel(settings).complete(input()),
    ).rejects.toBeInstanceOf(AiRefusal);
    fetchMock.mockRejectedValueOnce(failure('ECONNRESET'));
    await expect(
      new OpenAiChatModel(settings).complete(input()),
    ).rejects.not.toBeInstanceOf(AiRefusal);
  });

  const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.001 };
  it.each([
    [
      'an error inside 200',
      ok({ content: 'x' }, { error: { message: 'Анна' }, usage }),
    ],
    ['no message', ok(undefined, { usage })],
    [
      'an answer that broke off with an error',
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'error',
              error: { message: 'Анна' },
              message: { content: 'Завтра 5 записей: 10:00' },
            },
          ],
          usage,
        }),
      ),
    ],
  ])('reads %s as an empty answer that is paid for', async (_, response) => {
    fetchMock.mockResolvedValue(response);
    expect(await new OpenAiChatModel(settings).complete(input())).toEqual({
      text: '',
      isCut: false,
      toolCalls: [],
      usage: { inputTokens: 10, outputTokens: 2, cost: 0.001 },
    });
  });
});
