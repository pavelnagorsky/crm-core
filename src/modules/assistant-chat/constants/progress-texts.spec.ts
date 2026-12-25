import { TOOL_ACTIONS } from '../../assistant-tools/constants/tool-actions.js';
import { TOOL_SECTIONS } from '../../assistant-tools/constants/tool-sections.js';
import { PROGRESS_TEXTS } from './progress-texts.js';

const PLATFORM_TOOLS = ['api_search', 'api_describe', 'api_read', 'api_call'];

it('has words for every tool of the dialogue and for nothing else', () => {
  const tools = [...TOOL_SECTIONS, ...TOOL_ACTIONS].flatMap(
    (row) => row.tools as readonly string[],
  );
  expect(Object.keys(PROGRESS_TEXTS).sort()).toEqual(
    [...new Set([...tools, ...PLATFORM_TOOLS])].sort(),
  );
});
