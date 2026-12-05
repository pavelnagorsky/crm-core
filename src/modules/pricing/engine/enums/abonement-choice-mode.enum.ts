/** Mirror of Prisma AbonementChoiceMode: the engine does not import Prisma. */
export enum AbonementChoiceMode {
  /** The abonement that ends first, then the one sold first (docs/loyalty-stage3-api.md, section 5). */
  AUTO = 'AUTO',
  /** «Без абонемента»: the regular price. */
  NONE = 'NONE',
  /** This abonement; it must fit the line. */
  ACCOUNT = 'ACCOUNT',
}
