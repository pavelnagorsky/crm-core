import { TermGender } from '../enums/term-gender.enum.js';

/** Forms of one term, lowercase; the text puts the capital letter (docs/resources-rental-tech.md, 1.2). */
export interface TermForms {
  /** «стол», «мастер»: «Стол: Стол 3». */
  nom: string;
  /** «стол», «мастера»: «Выберите стол». */
  acc: string;
  /** «стола»: «2 стола». */
  gen: string;
  /** «столы»: «Наши столы». */
  plural: string;
  /** «столы», «мастеров»: «Подобрать мастеров». */
  accPlural: string;
  /** «столов»: «5 столов». */
  pluralGen: string;
  gender: TermGender;
  /** Ready phrase «Любой стол». */
  any: string;
  /** Ready phrase «Нет свободного стола». */
  noFree: string;
}
