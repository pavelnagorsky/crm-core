import { ApiProperty } from '@nestjs/swagger';
import { TermGender } from '../enums/term-gender.enum.js';
import { TermForms } from '../interfaces/term-forms.interface.js';

/** Forms of one word, lowercase («стол», «стола», «столов»); the text puts the capital letter. */
export class TermFormsDto {
  @ApiProperty({ type: String, description: 'Nominative: «стол»' })
  nom: string;

  @ApiProperty({ type: String, description: 'Accusative: «Выберите стол», «Выберите мастера»' })
  acc: string;

  @ApiProperty({ type: String, description: 'Genitive, also the count 2-4: «2 стола»' })
  gen: string;

  @ApiProperty({ type: String, description: 'Nominative plural: «Наши столы»' })
  plural: string;

  @ApiProperty({ type: String, description: 'Accusative plural: «Подобрать мастеров»' })
  accPlural: string;

  @ApiProperty({ type: String, description: 'Genitive plural, the count 5+: «5 столов»' })
  pluralGen: string;

  @ApiProperty({ enum: TermGender, enumName: 'TermGender' })
  gender: TermGender;

  @ApiProperty({ type: String, description: 'Ready phrase: «Любой стол»' })
  any: string;

  @ApiProperty({ type: String, description: 'Ready phrase: «Нет свободного стола»' })
  noFree: string;

  static from(forms: TermForms): TermFormsDto {
    return Object.assign(new TermFormsDto(), forms);
  }
}
