import { ConsentLocationOption } from './consent-location-option.interface.js';

export interface ConsentBrandOption {
  id: string;
  name: string;
  locations: ConsentLocationOption[];
  /** The brand has active locations the person may not connect: the client base is shared with them. */
  hasOtherLocations: boolean;
}
