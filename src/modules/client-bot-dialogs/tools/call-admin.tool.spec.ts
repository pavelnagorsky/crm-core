import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { context } from '../testing/fixtures.js';
import { CallAdminTool } from './call-admin.tool.js';

const ask = vi.fn();
const tool = new CallAdminTool({ ask } as unknown as ClientConversations);

describe('CallAdminTool', () => {
  beforeEach(() => ask.mockReset());

  it('passes on at once what only a person decides', async () => {
    const result = await tool.run({ because: 'person' }, context());
    if (!('ending' in result)) throw new Error('no ending');
    expect(result.ending.isPassedOn).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    await result.ending.act();
    expect(ask).toHaveBeenCalledOnce();
  });

  it('looks into the data once more before it says there is no answer', async () => {
    const talk = context();
    expect(await tool.run({ because: 'no_data' }, talk)).toHaveProperty(
      'forModel',
    );
    expect(await tool.run({ because: 'no_data' }, talk)).toHaveProperty(
      'ending',
    );
  });
});
