import { z } from 'zod';
import { ToolAudience } from '../../assistant-tools/enums/tool-audience.enum.js';
import { CabinetPage } from '../../assistant-tools/enums/cabinet-page.enum.js';
import { ToolKind } from '../../assistant-tools/enums/tool-kind.enum.js';
import { ToolRecord } from '../../assistant-tools/interfaces/tool-record.interface.js';
import { ToolResult } from '../../assistant-tools/interfaces/tool-result.interface.js';
import { ToolExecutor } from '../../assistant-tools/services/tool-executor.service.js';
import {
  ADMIN_MAX_STEPS,
  MAX_STEPS,
} from '../constants/assistant-chat.constants.js';
import {
  AiCompletion,
  AiCompletionInput,
  AiToolCall,
} from '../../ai-model/interfaces/ai-model.interface.js';
import { AiModel } from '../../ai-model/ai-model.js';
import { AssistantContextService } from './assistant-context.service.js';
import { AiRefusal } from '../../ai-model/ai-model.js';
import { AssistantDialogService } from './assistant-dialog.service.js';

const usage = { inputTokens: 10, outputTokens: 1, cost: 0.5 };
const says = (text: string, isCut = false): AiCompletion => ({
  text,
  isCut,
  toolCalls: [],
  usage,
});
const calls = (...toolCalls: AiToolCall[]): AiCompletion => ({
  text: '',
  isCut: false,
  toolCalls,
  usage,
});
const call = (name: string, input: unknown = {}): AiToolCall => ({
  id: name,
  name,
  arguments: typeof input === 'string' ? input : JSON.stringify(input),
});

const offered = {
  preview: { titles: { ask: 'Записать?' }, other: 'Другое время' },
  input: { full: true },
};

const ANNA: ToolRecord = { kind: 'client', id: 'anna', name: 'Анна Ковалёва' };
const OLGA: ToolRecord = { kind: 'client', id: 'olga', name: 'Ольга Лис' };

function setup(
  steps: AiCompletion[],
  checked: object = offered,
  audiences = [ToolAudience.SALON],
  talk: { text?: string; records?: object[] } = {},
) {
  const asked: AiCompletionInput[] = [];
  const complete = vi.fn((input: AiCompletionInput) => {
    asked.push({ ...input, messages: [...input.messages] });
    return Promise.resolve(steps[Math.min(asked.length, steps.length) - 1]);
  });
  const model = { name: 'm', complete } as AiModel;
  const execute = vi.fn((name: string): Promise<ToolResult> =>
    Promise.resolve({
      text: name === 'get_context' ? 'Локон, Центр' : 'Анна, +375 29 123-45-67',
      records: [ANNA, OLGA],
    }),
  );
  const preview = vi.fn(() => Promise.resolve(checked));
  const tools = {
    execute,
    visible: () => [
      { name: 'get_context', description: 'c', input: z.object({}) },
      { name: 'get_day', description: 'd', input: z.object({}) },
      {
        name: 'create_booking',
        description: 'b',
        kind: ToolKind.WRITE,
        input: z.object({}),
      },
    ],
    preview,
  } as unknown as ToolExecutor;
  const contexts = {
    build: () => Promise.resolve({ ctx: { audiences }, personName: 'Ольга' }),
  } as unknown as AssistantContextService;
  const spending = { steps: 0, inputTokens: 0, outputTokens: 0, cost: 0 };
  const progress: string[] = [];
  const stop = new AbortController();
  const answer = () =>
    new AssistantDialogService(
      contexts,
      { line: () => Promise.resolve('Открыта запись Анны') } as never,
      {
        open: () => [CabinetPage.SERVICES],
        link: () => ({ label: 'Открыть услуги', url: 'https://klendo.by' }),
      } as never,
      tools,
      model,
    ).answer({
      request: { userId: 'u', brandId: 'b', text: talk.text ?? 'Кто завтра?' },
      history: [
        {
          id: 'r',
          text: 'Привет',
          answer: 'Здравствуйте',
          choices: [],
          clarifies: false,
          records: (talk.records ?? null) as never,
          finishedAt: null,
          action: null,
        },
      ],
      spending,
      signal: stop.signal,
      onProgress: (text) => progress.push(text),
    });
  return {
    answer,
    asked,
    complete,
    execute,
    preview,
    spending,
    progress,
    stop,
  };
}

describe('AssistantDialogService', () => {
  it.each(['INTERNAL', 'RATE_LIMITED'])(
    'answers nothing without the dates and the locations: %s',
    async (errorCode) => {
      const run = setup([says('Трое')]);
      run.execute.mockResolvedValue({ text: '', errorCode } as never);
      await expect(run.answer()).rejects.toThrow(errorCode);
      expect(run.asked).toHaveLength(0);
    },
  );

  it('sends an answer given without the tools back to look at the data', async () => {
    const run = setup([
      says('Завтра записей нет'),
      calls(call('get_day')),
      says('Завтра 3 записи'),
    ]);
    expect(await run.answer()).toMatchObject({ text: 'Завтра 3 записи' });
    expect(run.asked[1].messages.slice(-2)).toEqual([
      { role: 'assistant', content: 'Завтра записей нет', toolCalls: [] },
      { role: 'user', content: expect.stringContaining('без инструментов') },
    ]);
  });

  it('sends it back only once', async () => {
    const run = setup([says('Здравствуйте!'), says('Здравствуйте.')]);
    expect(await run.answer()).toMatchObject({ text: 'Здравствуйте.' });
    expect(run.asked).toHaveLength(2);
  });

  it('answers a foreign request with the words of the server', async () => {
    const run = setup([calls(call('off_topic'))]);
    expect(await run.answer()).toMatchObject({
      text: expect.stringContaining('только с работой салона'),
    });
  });

  it('asks to write a faulty answer again, and then gives none', async () => {
    const run = setup([
      calls(call('get_day')),
      says('Вызвал get_day'),
      says('Завтра 3 записи'),
    ]);
    expect(await run.answer()).toMatchObject({ text: 'Завтра 3 записи' });
    const twice = setup([calls(call('get_day')), says('Вызвал get_day')]);
    expect(await twice.answer()).toMatchObject({
      text: expect.stringContaining('Не получилось'),
    });
  });

  it('checks the words above the choices too', async () => {
    const run = setup([
      calls(
        call('offer_choices', {
          text: '```js```',
          choices: ['Да'],
          clarifies: false,
        }),
      ),
      says('Завтра 3 записи'),
    ]);
    expect(await run.answer()).toMatchObject({ text: 'Завтра 3 записи' });
  });

  it('takes an answer after a tool as it is', async () => {
    const run = setup([calls(call('get_day')), says('Завтра 3 записи')]);
    expect(await run.answer()).toMatchObject({ text: 'Завтра 3 записи' });
    expect(run.asked).toHaveLength(2);
  });

  it('knows the business and the talk before the question', async () => {
    const run = setup([says('Трое')]);
    expect(await run.answer()).toEqual({
      text: 'Трое',
      choices: [],
      clarifies: false,
      records: [],
    });
    const [{ messages, tools }] = run.asked;
    expect(messages.map(({ role }) => role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages[0]).toHaveProperty(
      'content',
      expect.stringContaining('Локон, Центр'),
    );
    expect(tools.map(({ name }) => name)).toEqual([
      'get_day',
      'create_booking',
      'offer_choices',
      'off_topic',
      'not_here',
    ]);
  });

  it('gives the model what a tool found, without contacts, and counts every step', async () => {
    const run = setup([calls(call('get_day')), says('Анна')]);
    await run.answer();
    const found = run.asked[1].messages.at(-1);
    expect(found).toMatchObject({ role: 'tool', callId: 'get_day' });
    expect(JSON.stringify(found)).not.toContain('123-45-67');
    expect(run.progress).toEqual(['Смотрю расписание...', 'Думаю...']);
    expect(run.spending).toEqual({
      steps: 2,
      inputTokens: 20,
      outputTokens: 2,
      cost: 1,
    });
  });

  it('ends with buttons when the model offers them', async () => {
    const offered = { text: 'К кому?', choices: ['Ольга'], clarifies: true };
    const run = setup([calls(call('offer_choices', offered))]);
    expect(await run.answer()).toEqual(offered);
    expect(run.asked).toHaveLength(1);
  });

  it('keeps the list the model wrote next to the buttons', async () => {
    const next = { text: 'Что дальше?', choices: ['Ещё'], clarifies: false };
    const run = setup([
      calls(call('get_day')),
      { ...calls(call('offer_choices', next)), text: '- Анна\n- Ольга' },
    ]);
    expect(await run.answer()).toEqual({
      ...next,
      text: '- Анна\n- Ольга\n\nЧто дальше?',
      records: [],
    });
  });

  it('never shows buttons under nothing but «what next»', async () => {
    const next = { text: 'Что дальше?', choices: ['Ещё'], clarifies: false };
    const run = setup([
      calls(call('get_day')),
      calls(call('offer_choices', next)),
      says('Анна и Ольга'),
    ]);
    expect(await run.answer()).toMatchObject({ text: 'Анна и Ольга' });
    expect(run.asked[2].messages.at(-1)).toMatchObject({
      content: expect.stringContaining('весь ответ') as string,
    });
  });

  it('never answers with a bare «what next» in words either', async () => {
    const run = setup([
      calls(call('get_day')),
      says('Что дальше?'),
      says('Анна и Ольга'),
    ]);
    expect(await run.answer()).toMatchObject({ text: 'Анна и Ольга' });
  });

  it('takes a real question that the model marked as a next step', async () => {
    const start = {
      text: 'С чего начнём?',
      choices: ['Отменить Анну', 'Записать Ольгу'],
      clarifies: false,
    };
    const run = setup([calls(call('offer_choices', start))]);
    expect(await run.answer()).toEqual({ ...start, records: [] });
  });

  it.each(['offer_choices', 'off_topic'])(
    'reads what the tools found before it ends with %s',
    async (ending) => {
      const input = { text: 'Кого?', choices: ['Анна'], clarifies: true };
      const run = setup([
        calls(call('get_day'), call(ending, input)),
        says('Завтра Анна'),
      ]);
      expect(await run.answer()).toMatchObject({ text: 'Завтра Анна' });
      expect(run.execute).toHaveBeenCalledWith(
        'get_day',
        {},
        expect.anything(),
      );
      expect(run.asked[1].messages.at(-1)).toMatchObject({
        callId: ending,
        content: expect.stringContaining('сначала прочитай') as string,
      });
    },
  );

  it('offers an action and never does it', async () => {
    const run = setup([calls(call('create_booking', { a: 1 }))]);
    expect(await run.answer()).toEqual({
      text: 'Записать?',
      choices: ['Другое время'],
      clarifies: false,
      action: { tool: 'create_booking', ...offered, rest: null },
    });
    expect(run.preview).toHaveBeenCalledWith(
      'create_booking',
      { a: 1 },
      expect.anything(),
    );
    expect(run.execute).toHaveBeenCalledTimes(1);
  });

  it('lets the model answer when the action is not possible', async () => {
    const run = setup([calls(call('create_booking')), says('Занято')], {
      refusal: { text: '14:00 уже занято.' },
    });
    expect(await run.answer()).toMatchObject({ text: 'Занято' });
    expect(run.asked[1].messages.at(-1)).toMatchObject({
      role: 'tool',
      content: '14:00 уже занято.',
    });
  });

  it('tells the model about broken JSON and does not send it back', async () => {
    const run = setup([calls(call('get_day', '{"day":')), says('Трое')]);
    await run.answer();
    expect(run.execute).toHaveBeenCalledTimes(1);
    expect(run.asked[1].messages.at(-1)).toMatchObject({
      content: expect.stringContaining('Неверный вход') as string,
    });
    expect(run.asked[1].messages.at(-2)).toMatchObject({
      toolCalls: [{ arguments: '{}' }],
    });
  });

  it('runs at most five tools of one step but answers every call', async () => {
    const many = Array.from({ length: 7 }, () => call('get_day'));
    const run = setup([calls(...many), says('Трое')]);
    await run.answer();
    expect(run.execute).toHaveBeenCalledTimes(1 + 5);
    expect(
      run.asked[1].messages.filter(({ role }) => role === 'tool'),
    ).toHaveLength(7);
  });

  it('asks for the answer on the last step, twice, and fails when there is none', async () => {
    const run = setup([calls(call('get_day'))]);
    await expect(run.answer()).rejects.toThrow('empty answer');
    expect(run.asked.map(({ mayCallTools }) => mayCallTools)).toEqual([
      ...Array.from({ length: MAX_STEPS - 1 }, () => true),
      false,
      false,
    ]);
  });

  it('asks for words on the last step: there are no more tools', async () => {
    const run = setup([calls(call('get_day'))]);
    await expect(run.answer()).rejects.toThrow();
    const roles = run.asked.map(({ messages }) => messages.at(-1)!.role);
    expect(roles).toEqual([
      'user',
      ...Array.from({ length: MAX_STEPS - 2 }, () => 'tool'),
      'user',
      'user',
    ]);
    // Some services refuse a question right after the answer of a tool.
    expect(run.asked.at(-1)!.messages.slice(-3)).toMatchObject([
      { role: 'tool' },
      { role: 'assistant' },
      { content: expect.stringContaining('Инструментов больше нет') as string },
    ]);
  });

  it('asks once more after an empty answer and counts both', async () => {
    const run = setup([calls(call('get_day')), says(''), says('Трое')]);
    expect(await run.answer()).toMatchObject({ text: 'Трое' });
    expect(run.spending.steps).toBe(3);
  });

  it('tells the person that the service cut the answer', async () => {
    const { text } = await setup([says('Записи: Анна, Ве', true)]).answer();
    expect(text).toContain('Анна, Ве...');
    expect(text).toContain('это его начало');
  });

  it('gives the model a mistake in the buttons to fix', async () => {
    const twins = { text: 'Кто?', choices: ['Анна', 'Анна'], clarifies: true };
    const run = setup([calls(call('offer_choices', twins)), says('Какая?')]);
    expect(await run.answer()).toMatchObject({ text: 'Какая?' });
    expect(run.asked[1].messages.at(-1)).toMatchObject({
      content: expect.stringMatching(
        /не увидел.*отличаться.*весь ответ/,
      ) as string,
    });
  });

  it('does not check an action with broken JSON', async () => {
    const run = setup([calls(call('create_booking', '{"a":')), says('Кого?')]);
    await run.answer();
    expect(run.preview).not.toHaveBeenCalled();
    expect(run.asked[1].messages.at(-1)).toMatchObject({
      content: expect.stringContaining('Неверный вход') as string,
    });
  });

  it('stops reading when the tools gave too much', async () => {
    const day = () => call('get_day');
    const run = setup([calls(day(), day(), day(), day(), day()), says('Трое')]);
    run.execute.mockResolvedValue({ text: 'я'.repeat(20_000) });
    await run.answer();
    const { messages, mayCallTools } = run.asked[1];
    expect(mayCallTools).toBe(false);
    const read = messages
      .filter(({ role }) => role === 'tool')
      .map(({ content }) => content.length);
    expect(read.every((length) => length < 12_100)).toBe(true);
    expect(messages.at(-3)).toMatchObject({
      content: expect.stringMatching(/^Ответ обрезан/) as string,
    });
  });

  it('cuts a long list of a tool by a line and says so', async () => {
    const run = setup([calls(call('get_day')), says('Много')]);
    run.execute.mockResolvedValue({ text: 'Анна [id=1]\n'.repeat(2_000) });
    await run.answer();
    expect(run.asked[1].messages.at(-1)?.content).toMatch(
      /\[id=1\]\n\nОтвет обрезан, показано не всё/,
    );
  });

  it('offers none of several actions at once', async () => {
    const run = setup([
      calls(call('create_booking', { a: 1 }), call('create_booking', { a: 2 })),
      says('С чего начнём?'),
    ]);
    expect(await run.answer()).toMatchObject({ text: 'С чего начнём?' });
    expect(run.preview).not.toHaveBeenCalled();
    expect(
      run.asked[1].messages.filter(({ role }) => role === 'tool'),
    ).toHaveLength(2);
  });

  it('cuts a long answer by a line', async () => {
    const run = setup([says(`${'строка\n'.repeat(1_000)}`)]);
    const { text } = await run.answer();
    expect(text.length).toBeLessThan(3_700);
    expect(text).toMatch(/строка\n\nОтвет длинный/);
  });

  it('does not ask the model after «stop»', async () => {
    const run = setup([says('Трое')]);
    run.stop.abort();
    await expect(run.answer()).rejects.toThrow();
    expect(run.asked).toHaveLength(0);
  });

  it('counts an answer broken off by «stop»: the service bills it', async () => {
    const run = setup([says('Трое')]);
    run.complete.mockImplementation(() => {
      run.stop.abort();
      return Promise.reject(new Error('aborted'));
    });
    await expect(run.answer()).rejects.toThrow('aborted');
    expect(run.spending.steps).toBe(1);
    expect(run.spending.cost).toBeGreaterThan(0);
  });

  it('counts nothing when the service refused', async () => {
    const run = setup([says('Трое')]);
    run.complete.mockRejectedValue(new AiRefusal('ai model answered 401'));
    await expect(run.answer()).rejects.toThrow('401');
    expect(run.spending.cost).toBe(0);
  });

  it('counts an answer lost on the way', async () => {
    const run = setup([says('Трое')]);
    run.complete.mockRejectedValue(new TypeError('terminated'));
    await expect(run.answer()).rejects.toThrow('terminated');
    expect(run.spending.cost).toBeGreaterThan(0);
  });

  it('gives an admin of the platform the whole API and time to find the operation', async () => {
    const admin = setup([calls(call('get_day'))], offered, [
      ToolAudience.SALON,
      ToolAudience.PLATFORM,
    ]);
    await expect(admin.answer()).rejects.toThrow('empty answer');
    expect(admin.asked.filter((input) => input.mayCallTools)).toHaveLength(
      ADMIN_MAX_STEPS - 1,
    );
    expect(admin.asked[0].messages[0]).toHaveProperty(
      'content',
      expect.stringMatching(/administrator of the whole[\s\S]*\(brandId\): b/),
    );
    const member = setup([says('Трое')]);
    await member.answer();
    expect(JSON.stringify(member.asked[0].messages[0])).not.toMatch(
      /administrator of the whole|brandId/,
    );
  });

  it('never saves a contact the model was not shown', async () => {
    const run = setup([
      calls(call('create_booking', { phone: '[телефон скрыт]' })),
      says('Это делают в кабинете'),
    ]);
    await run.answer();
    expect(run.preview).not.toHaveBeenCalled();
    expect(run.asked[1].messages.at(-1)).toHaveProperty(
      'content',
      expect.stringContaining('скрытый телефон'),
    );
  });

  it('keeps the start of an answer that is one long line', async () => {
    const run = setup([calls(call('get_day')), says('Да')]);
    run.execute.mockImplementation(() =>
      Promise.resolve({ text: `Статус 200.\n${'[1,2]'.repeat(5_000)}` }),
    );
    await run.answer();
    const { content } = run.asked[1].messages.at(-1) as { content: string };
    expect(content.length).toBeGreaterThan(11_000);
    expect(content).toContain('Ответ обрезан');
  });
});

describe('what goes with the answer', () => {
  it('gives the clients it names as buttons', async () => {
    const run = setup([calls(call('get_day')), says('Придёт Анна Ковалёва.')]);
    expect(await run.answer()).toMatchObject({
      records: [{ kind: 'client', id: 'anna', label: 'Анна Ковалёва' }],
    });
  });

  it('gives none next to a question', async () => {
    const run = setup([
      calls(call('get_day')),
      says('Анна Ковалёва или Ольга Лис?'),
    ]);
    const answer = await run.answer();
    expect(answer.clarifies).toBe(true);
    expect(answer.records).toBeUndefined();
  });

  it('«ещё» never shows the model what the person has seen', async () => {
    const run = setup(
      [calls(call('get_day')), says('Больше никого.')],
      offered,
      [ToolAudience.SALON],
      { text: 'Ещё', records: [{ id: 'anna' }] },
    );
    run.execute.mockResolvedValue({
      text: 'Анна [client_id=anna]\nОльга [client_id=olga]',
    } as never);
    await run.answer();
    const read = run.asked[1].messages.at(-1)?.content;
    expect(read).not.toContain('Анна');
    expect(read).toContain('Ольга');
  });

  it('says what is not done here and where it is', async () => {
    const run = setup([
      calls(call('not_here', { what: 'Изменить цену', page: 'services' })),
    ]);
    expect(await run.answer()).toMatchObject({
      text: 'Изменить цену здесь нельзя, это делают в Klendo.',
      link: { label: 'Открыть услуги' },
    });
  });

  it('keeps the rest of the request with the action, the tool never sees it', async () => {
    const run = setup([
      calls(
        call('create_booking', { a: 1, rest_of_request: 'отменить Ольгу' }),
      ),
    ]);
    expect(await run.answer()).toMatchObject({
      choices: ['Другое время', 'отменить Ольгу'],
      action: { rest: 'отменить Ольгу' },
    });
    expect(run.preview).toHaveBeenCalledWith(
      'create_booking',
      { a: 1 },
      expect.anything(),
    );
  });

  it('knows what the person has opened', async () => {
    const run = setup([says('Привет'), says('Привет')]);
    await run.answer();
    expect(run.asked[0].messages[0].content).toContain('Открыта запись Анны');
  });

  it.each([
    [[calls(call('off_topic'))]],
    [[calls(call('get_day')), says('Вызвал get_day')]],
  ])('an answer of no use is free', async (steps) => {
    expect((await setup(steps).answer()).isFree).toBe(true);
  });
});
