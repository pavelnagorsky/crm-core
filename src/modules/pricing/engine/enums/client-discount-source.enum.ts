/**
 * Where the client discount of a line comes from (docs/loyalty-stage2-api.md, section 5): the
 * personal discount of the client or the discount of the loyalty level. One price layer either way.
 */
export enum ClientDiscountSource {
  PERSONAL = 'PERSONAL',
  LEVEL = 'LEVEL',
}
