import { ADMIN_API_TOOLS } from '../admin-api/admin-api-tools.js';
import { AiSection } from '../enums/ai-section.enum.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { INSIGHTS_TOOLS } from '../tools/insights/insights-tools.js';
import { OPERATIONS_TOOLS } from '../tools/operations/operations-tools.js';
import { sectionPermissions } from '../utils/tool-sections.js';
import { TOOL_SECTIONS } from './tool-sections.js';

/** Every tool of the module with empty dependencies: only its declarations are read, `run` is never called. */
const TOOLS: AssistantTool[] = [
  ...OPERATIONS_TOOLS,
  ...INSIGHTS_TOOLS,
  ...ADMIN_API_TOOLS,
].map(
  (type) =>
    new (type as unknown as new (...deps: object[]) => AssistantTool)(
      ...Array.from({ length: type.length }, () => ({})),
    ),
);

const sectionOfTool = (name: string) =>
  TOOL_SECTIONS.filter((row) => row.tools.includes(name));

describe('tool sections', () => {
  it('names every tool once', () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => name === name.toLowerCase())).toBe(true);
  });

  it('has one row per section', () => {
    expect(TOOL_SECTIONS.map((row) => row.section).sort()).toEqual(
      Object.values(AiSection).sort(),
    );
  });

  it('lists only tools that exist', () => {
    const names = new Set(TOOLS.map((tool) => tool.name));
    for (const row of TOOL_SECTIONS)
      for (const name of row.tools) expect(names.has(name)).toBe(true);
  });

  it.each(TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s takes its permissions from the table',
    (name, tool) => {
      if (tool.audience === ToolAudience.PLATFORM) {
        expect(tool.permissions).toEqual([]);
        expect(sectionOfTool(name)).toEqual([]);
        return;
      }
      expect(tool.permissions.length).toBeGreaterThan(0);
      const rows = sectionOfTool(name);
      // get_context reads the location itself and belongs to no section
      if (!rows.length) return expect(name).toBe('get_context');
      expect(rows).toHaveLength(1);
      expect(tool.permissions).toEqual(sectionPermissions(rows[0].section));
    },
  );
});
