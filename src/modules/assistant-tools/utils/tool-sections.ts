import { PermissionRequirement } from '../../access/interfaces/permission-requirement.interface.js';
import { PermissionScopeIds } from '../../access/interfaces/permission-scope-ids.interface.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TOOL_ACTIONS } from '../constants/tool-actions.js';
import { TOOL_SECTIONS } from '../constants/tool-sections.js';
import { AiAction } from '../enums/ai-action.enum.js';
import { AiSection } from '../enums/ai-section.enum.js';
import { SectionReach } from '../enums/section-reach.enum.js';
import { ToolAccessRow } from '../interfaces/tool-access-row.interface.js';

/** All of a row or one's own part is enough: `AssistantTool.permissions` of its tools. */
function rowPermissions({ full, own }: ToolAccessRow): PermissionRequirement[] {
  return [[...full, ...(own ?? [])]];
}

/** The permissions of the tools of a section, as `AssistantTool.permissions`: reading all or one's own is enough. */
export function sectionPermissions(
  section: AiSection,
): PermissionRequirement[] {
  return rowPermissions(TOOL_SECTIONS.find((row) => row.section === section)!);
}

/** The permissions of the write tools of an action, the same as the routes of the cabinet. */
export function actionPermissions(action: AiAction): PermissionRequirement[] {
  return rowPermissions(TOOL_ACTIONS.find((row) => row.action === action)!);
}

/** What the access covers of a section or an action in the scope: all of it, its own part, or nothing. */
export function sectionReach(
  user: TokenPayloadDto,
  row: ToolAccessRow,
  scope: PermissionScopeIds,
): SectionReach | undefined {
  if (hasRequiredPermissions(user, [[...row.full]], scope))
    return SectionReach.FULL;
  if (row.own && hasRequiredPermissions(user, [[...row.own]], scope))
    return SectionReach.OWN;
  return undefined;
}
