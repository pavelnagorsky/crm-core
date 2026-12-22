import { CabinetLinks } from '../services/cabinet-links.service.js';

/** Cabinet links on the production domain, as every answer ends with. */
export function testLinks(): CabinetLinks {
  return new CabinetLinks({
    get: () => ({ domain: 'https://klendo.by' }),
  } as never);
}
