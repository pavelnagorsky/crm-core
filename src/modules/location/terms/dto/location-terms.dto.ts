import { ApiProperty } from '@nestjs/swagger';
import { LocationTerms } from '../interfaces/location-terms.interface.js';
import { TermFormsDto } from './term-forms.dto.js';

/** The words a location uses for people and resources in booking texts. */
export class LocationTermsDto {
  @ApiProperty({ type: () => TermFormsDto })
  person: TermFormsDto;

  @ApiProperty({ type: () => TermFormsDto })
  resource: TermFormsDto;

  static from(terms: LocationTerms): LocationTermsDto {
    return Object.assign(new LocationTermsDto(), {
      person: TermFormsDto.from(terms.person),
      resource: TermFormsDto.from(terms.resource),
    });
  }
}
