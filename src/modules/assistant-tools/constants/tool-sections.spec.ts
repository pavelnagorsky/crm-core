import { ADMIN_API_TOOLS } from '../admin-api/admin-api-tools.js';
import { AiAction } from '../enums/ai-action.enum.js';
import { AiSection } from '../enums/ai-section.enum.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';
import { ToolKind } from '../enums/tool-kind.enum.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { ACTIONS_TOOLS } from '../tools/actions/actions-tools.js';
import { INSIGHTS_TOOLS } from '../tools/insights/insights-tools.js';
import { OPERATIONS_TOOLS } from '../tools/operations/operations-tools.js';
import { actionPermissions, sectionPermissions } from '../utils/tool-access.js';
import { ACTIONS_ERROR_MESSAGES } from '../tools/actions/actions-error-messages.js';
import { TOOL_ACTIONS } from './tool-actions.js';
import { TOOL_SECTIONS } from './tool-sections.js';

/** Every tool of the module with empty dependencies: only its declarations are read, `run` is never called. */
const TOOLS: AssistantTool[] = [
  ...OPERATIONS_TOOLS,
  ...INSIGHTS_TOOLS,
  ...ACTIONS_TOOLS,
  ...ADMIN_API_TOOLS,
].map(
  (type) =>
    new (type as unknown as new (...deps: object[]) => AssistantTool)(
      ...Array.from({ length: type.length }, () => ({})),
    ),
);

const sectionOfTool = (name: string) =>
  TOOL_SECTIONS.filter((row) => row.tools.includes(name));
const actionOfTool = (name: string) =>
  TOOL_ACTIONS.filter((row) => row.tools.includes(name));

describe('tool sections', () => {
  it('names every tool once', () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => name === name.toLowerCase())).toBe(true);
  });

  it('shows every action of a salon to the person before it is done', () => {
    const blind = TOOLS.filter(
      ({ audience, kind, preview }) =>
        audience === ToolAudience.SALON && kind === ToolKind.WRITE && !preview,
    );
    expect(blind.map(({ name }) => name)).toEqual([]);
  });

  it('refuses the person without technical words', () => {
    for (const { text } of Object.values(ACTIONS_ERROR_MESSAGES))
      expect(text).not.toMatch(/[a-z]+_[a-z]+/);
  });

  it('has one row per section', () => {
    expect(TOOL_SECTIONS.map((row) => row.section).sort()).toEqual(
      Object.values(AiSection).sort(),
    );
  });

  it('has one row per action', () => {
    expect(TOOL_ACTIONS.map((row) => row.action).sort()).toEqual(
      Object.values(AiAction).sort(),
    );
  });

  it('lists only tools that exist, read tools as sections and write tools as actions', () => {
    const kinds = new Map(TOOLS.map((tool) => [tool.name, tool.kind]));
    for (const row of TOOL_SECTIONS)
      for (const name of row.tools) expect(kinds.get(name)).toBe(ToolKind.READ);
    for (const row of TOOL_ACTIONS)
      for (const name of row.tools)
        expect(kinds.get(name)).toBe(ToolKind.WRITE);
  });

  it.each(TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s takes its permissions from its table',
    (name, tool) => {
      if (tool.audience === ToolAudience.PLATFORM) {
        expect(tool.permissions).toEqual([]);
        expect(sectionOfTool(name)).toEqual([]);
        return;
      }
      expect(tool.permissions.length).toBeGreaterThan(0);
      if (tool.kind === ToolKind.WRITE) {
        const actions = actionOfTool(name);
        expect(actions).toHaveLength(1);
        expect(tool.permissions).toEqual(actionPermissions(actions[0].action));
        return;
      }
      const rows = sectionOfTool(name);
      // get_context reads the location itself and belongs to no section
      if (!rows.length) return expect(name).toBe('get_context');
      expect(rows).toHaveLength(1);
      expect(tool.permissions).toEqual(sectionPermissions(rows[0].section));
    },
  );
});
