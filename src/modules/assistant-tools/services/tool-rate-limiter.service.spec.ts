import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { MemorySlidingWindowStore } from '../../../shared/rate-limit/stores/memory-sliding-window.store.js';
import { ToolKind } from '../enums/tool-kind.enum.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { ToolContext } from '../interfaces/tool-context.interface.js';
import { ToolRateLimiter } from './tool-rate-limiter.service.js';

const ctx = {
  connectionId: 'conn-1',
  kind: AiConnectionKind.BRAND,
  level: AiAccessLevel.WRITE,
} as ToolContext;

const read = { name: 'list_bookings', kind: ToolKind.READ } as AssistantTool;
const create = {
  name: 'create_booking',
  kind: ToolKind.WRITE,
} as AssistantTool;
const cancel = {
  name: 'cancel_booking',
  kind: ToolKind.WRITE,
  cancelsOrMoves: true,
} as AssistantTool;

/** Each call in its own minute: only the daily limits count. */
function setup() {
  const store = new MemorySlidingWindowStore();
  const limiter = new ToolRateLimiter(store);
  const minute = store.tryAcquire.bind(store);
  vi.spyOn(store, 'tryAcquire').mockImplementation((key, limit, windowMs) =>
    key.startsWith('ai-tool:minute:')
      ? Promise.resolve(true)
      : minute(key, limit, windowMs),
  );
  return limiter;
}

describe('ToolRateLimiter', () => {
  it('stops cancellations and moves at 30 a day, other actions go on', async () => {
    const limiter = setup();
    for (let i = 0; i < 30; i++)
      expect(await limiter.refusal(cancel, ctx)).toBeNull();
    expect(await limiter.refusal(cancel, ctx)).toMatch(
      /лимит отмен и переносов исчерпан: 30/,
    );
    expect(await limiter.refusal(create, ctx)).toBeNull();
  });

  it('stops all actions at 100 a day, cancellations included, reading goes on', async () => {
    const limiter = setup();
    for (let i = 0; i < 20; i++) await limiter.refusal(cancel, ctx);
    for (let i = 0; i < 80; i++)
      expect(await limiter.refusal(create, ctx)).toBeNull();
    expect(await limiter.refusal(create, ctx)).toMatch(
      /лимит изменений исчерпан: 100/,
    );
    expect(await limiter.refusal(read, ctx)).toBeNull();
  });
});
