import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionRequirement } from '../../access/interfaces/permission-requirement.interface.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { Read } from '../../access/utils/permission.js';
import { AiSection } from '../enums/ai-section.enum.js';
import { AiSectionRule } from '../interfaces/ai-section-rule.interface.js';

function byPermissions(
  section: AiSection,
  requirement: PermissionRequirement,
): AiSectionRule {
  return {
    section,
    isVisible: (token, brandId, locationId) =>
      hasRequiredPermissions(token, [requirement], { brandId, locationId }),
  };
}

/**
 * Sections of the consent screen, in its order, with the permissions of the tools that read them. Checked against the
 * access already narrowed to the location and level, so the screen promises exactly what the agent gets.
 */
export const AI_SECTION_RULES: readonly AiSectionRule[] = [
  byPermissions(AiSection.BOOKINGS, [
    Read(Claim.BOOKING),
    Read(Claim.BOOKING_OWN),
  ]),
  {
    section: AiSection.CLIENTS,
    isVisible: (token, brandId) => canReadBrandClients(token, brandId),
  },
  byPermissions(AiSection.ANALYTICS, [
    Read(Claim.ANALYTICS_LOCATION),
    Read(Claim.ANALYTICS_BRAND),
  ]),
  byPermissions(AiSection.PAYROLL, [
    Read(Claim.PAYROLL),
    Read(Claim.PAYROLL_OWN),
  ]),
  byPermissions(AiSection.INVENTORY, Read(Claim.INVENTORY)),
  byPermissions(AiSection.REVIEWS, Read(Claim.REVIEW)),
  byPermissions(AiSection.SERVICES, Read(Claim.SERVICE)),
  byPermissions(AiSection.STAFF, [Read(Claim.STAFF), Read(Claim.STAFF_OWN)]),
];
