import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AiSection } from '../enums/ai-section.enum.js';

/** When a section is visible to the (already narrowed) access of an agent in a location. */
export interface AiSectionRule {
  section: AiSection;
  isVisible(
    token: TokenPayloadDto,
    brandId: string,
    locationId: string,
  ): boolean;
}
