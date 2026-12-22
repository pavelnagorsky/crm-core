import { PermissionRequirement } from '../../access/interfaces/permission-requirement.interface.js';
import { PermissionScopeIds } from '../../access/interfaces/permission-scope-ids.interface.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TOOL_SECTIONS } from '../constants/tool-sections.js';
import { AiSection } from '../enums/ai-section.enum.js';
import { SectionReach } from '../enums/section-reach.enum.js';
import { ToolSection } from '../interfaces/tool-section.interface.js';

function sectionOf(section: AiSection): ToolSection {
  return TOOL_SECTIONS.find((row) => row.section === section)!;
}

/** The permissions of the tools of a section, as `AssistantTool.permissions`: reading all or one's own is enough. */
export function sectionPermissions(
  section: AiSection,
): PermissionRequirement[] {
  const { full, own } = sectionOf(section);
  return [[...full, ...(own ?? [])]];
}

/** What the access reads of a section in the scope: all of it, its own part, or nothing. */
export function sectionReach(
  user: TokenPayloadDto,
  section: ToolSection,
  scope: PermissionScopeIds,
): SectionReach | undefined {
  if (hasRequiredPermissions(user, [[...section.full]], scope))
    return SectionReach.FULL;
  if (section.own && hasRequiredPermissions(user, [[...section.own]], scope))
    return SectionReach.OWN;
  return undefined;
}
