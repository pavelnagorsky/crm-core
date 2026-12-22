import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../../config/interfaces/frontend-config.interface.js';

/**
 * «Проверить: https://.../app/locations/<id>/calendar?date=...» - the cabinet screen where the person can check the
 * numbers of the answer. `screen` is the path inside the location, as crm-frontend `paths.app.locationRoot(id)`.
 */
export function cabinetLink(
  config: ConfigService,
  locationId: string,
  screen: string,
): string {
  const { domain } = config.get<IFrontendConfig>('frontend')!;
  return `Проверить: ${domain}/app/locations/${locationId}${screen}`;
}
