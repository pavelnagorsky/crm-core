/** Query values the model may send: scalars or lists of them. */
export type ApiQueryValue =
  string | number | boolean | (string | number | boolean)[];
