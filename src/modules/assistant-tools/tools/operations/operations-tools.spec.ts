import { Type } from '@nestjs/common';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { OPERATIONS_TOOLS } from './operations-tools.js';

function instance(tool: Type<AssistantTool>): AssistantTool {
  return Reflect.construct(tool, []) as AssistantTool;
}

describe('OPERATIONS_TOOLS', () => {
  const tools = OPERATIONS_TOOLS.map(instance);

  it('declare permissions on every tool', () => {
    for (const tool of tools)
      expect(tool.permissions.length).toBeGreaterThan(0);
  });

  it('have unique snake_case names and English descriptions', () => {
    const names = tools.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(tool.description).toMatch(/^[\x20-\x7E]+$/);
    }
  });
});
