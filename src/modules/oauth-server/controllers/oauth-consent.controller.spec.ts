import { ForbiddenException } from '@nestjs/common';
import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ApproveAiConnectionDto } from '../dto/approve-ai-connection.dto.js';
import { AiConsentAccessService } from '../services/ai-consent-access.service.js';
import { OAuthConsentService } from '../services/oauth-consent.service.js';
import { OAuthConsentController } from './oauth-consent.controller.js';

const REQUEST_ID = '0b9c0f9e-1111-4111-8111-111111111111';
const user = tokenPayload();
const dto = {
  brandId: 'brand-1',
  locationIds: ['location-1'],
  level: AiAccessLevel.READ,
} as ApproveAiConnectionDto;

function setup(options: { brandActive?: boolean; locationBrand?: string }) {
  const consent = { approve: vi.fn(async () => 'https://chatgpt.com/cb') };
  const access = { canConnect: vi.fn(() => true) };
  const locations = {
    findActiveByIds: vi.fn(async () => [
      { id: 'location-1', brandId: options.locationBrand ?? 'brand-1' },
    ]),
  };
  const brands = {
    findActiveIds: vi.fn(
      async (ids: string[]) =>
        new Set(options.brandActive === false ? [] : ids),
    ),
  };
  const controller = new OAuthConsentController(
    consent as unknown as OAuthConsentService,
    access as unknown as AiConsentAccessService,
    locations as unknown as LocationService,
    brands as unknown as BrandService,
  );
  return { controller, consent };
}

describe('OAuthConsentController.approve', () => {
  it('approves a brand connection to active locations of an active brand', async () => {
    const { controller, consent } = setup({});
    await controller.approve(REQUEST_ID, dto, user);
    expect(consent.approve).toHaveBeenCalledWith(REQUEST_ID, user.sub, {
      kind: AiConnectionKind.BRAND,
      brandId: 'brand-1',
      locationIds: ['location-1'],
      level: AiAccessLevel.READ,
    });
  });

  it('refuses a deleted brand', async () => {
    const { controller, consent } = setup({ brandActive: false });
    await expect(controller.approve(REQUEST_ID, dto, user)).rejects.toThrow(
      ForbiddenException,
    );
    expect(consent.approve).not.toHaveBeenCalled();
  });

  it('refuses a location of another brand', async () => {
    const { controller } = setup({ locationBrand: 'brand-2' });
    await expect(controller.approve(REQUEST_ID, dto, user)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
