import { BusinessRole } from '@prisma/client';
import { authorizeTestToken } from '../../auth/testing/factories/token-payload.factory.js';
import { CabinetPage } from '../../assistant-tools/enums/cabinet-page.enum.js';
import { testLinks } from '../../assistant-tools/testing/test-links.js';
import {
  BRAND_ID,
  LOCATION_ID,
  runContext,
} from '../../assistant-tools/tools/operations/testing/operations-tool-context.js';
import { AssistantPagesService } from './assistant-pages.service.js';

const pages = new AssistantPagesService(testLinks());

describe('AssistantPagesService', () => {
  it('opens to an owner every page, to a master almost none', () => {
    const { user } = runContext(BusinessRole.OWNER);
    const owner = authorizeTestToken({
      ...user,
      brandMemberships: [{ brandId: BRAND_ID, role: BusinessRole.OWNER }],
    });
    expect(pages.open(runContext(BusinessRole.OWNER, { user: owner }))).toEqual(
      Object.values(CabinetPage),
    );
    const own = pages.open(runContext(BusinessRole.STAFF));
    expect(own).not.toContain(CabinetPage.SUBSCRIPTION);
    expect(own).not.toContain(CabinetPage.STAFF_AND_SHIFTS);
  });

  it('gives a button to the page', () => {
    const ctx = runContext(BusinessRole.OWNER);
    expect(pages.link(CabinetPage.SERVICES, ctx)).toEqual({
      label: 'Открыть услуги',
      url: `https://klendo.by/app/locations/${LOCATION_ID}/services`,
    });
    expect(pages.link(CabinetPage.LOYALTY, ctx)?.url).toBe(
      `https://klendo.by/app/brands/${ctx.brandId}/loyalty`,
    );
  });
});
