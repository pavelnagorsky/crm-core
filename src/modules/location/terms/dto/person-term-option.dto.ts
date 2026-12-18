import { ApiProperty } from '@nestjs/swagger';
import { PersonTerm } from '@prisma/client';
import { TermFormsDto } from './term-forms.dto.js';

/** A word for people the location form offers. */
export class PersonTermOptionDto {
  @ApiProperty({ enum: PersonTerm, enumName: 'PersonTerm' })
  code: PersonTerm;

  @ApiProperty({ type: () => TermFormsDto })
  forms: TermFormsDto;
}
