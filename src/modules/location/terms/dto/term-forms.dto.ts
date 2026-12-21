import { ApiProperty } from '@nestjs/swagger';
import { TermGender } from '../enums/term-gender.enum.js';
import { TermForms } from '../interfaces/term-forms.interface.js';

/** Forms of one word, lowercase («стол», «стола», «столов»); the text puts the capital letter. */
export class TermFormsDto {
  @ApiProperty({ type: String, description: 'Nominative singular' })
  nom: string;

  @ApiProperty({ type: String, description: 'Accusative singular, for "Choose a ..."' })
  acc: string;

  @ApiProperty({ type: String, description: 'Genitive singular, also for the counts 2-4' })
  gen: string;

  @ApiProperty({ type: String, description: 'Nominative plural' })
  plural: string;

  @ApiProperty({ type: String, description: 'Accusative plural' })
  accPlural: string;

  @ApiProperty({ type: String, description: 'Genitive plural, also for the counts 5+' })
  pluralGen: string;

  @ApiProperty({ enum: TermGender, enumName: 'TermGender' })
  gender: TermGender;

  @ApiProperty({ type: String, description: 'Ready phrase "Any ..."' })
  any: string;

  @ApiProperty({ type: String, description: 'Ready phrase "No free ..."' })
  noFree: string;

  static from(forms: TermForms): TermFormsDto {
    return Object.assign(new TermFormsDto(), forms);
  }
}
