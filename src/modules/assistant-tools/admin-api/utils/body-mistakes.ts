import { SchemaObject } from '@nestjs/swagger';

const PRIMITIVES: Readonly<Record<string, [type: string, words: string]>> = {
  string: ['string', 'нужна строка'],
  number: ['number', 'нужно число'],
  integer: ['number', 'нужно целое число'],
  boolean: ['boolean', 'нужно true или false'],
};

/**
 * Obvious mistakes of a request body by its schema (`$ref` already opened): missing and unknown fields, types, enums.
 * Formats and domain rules stay with the API. Alternatives (`oneOf`, `anyOf`) are not checked.
 */
export function bodyMistakes(
  schema: SchemaObject,
  value: unknown,
  at: string,
): string[] {
  if (value === null || schema.oneOf || schema.anyOf) return [];
  // Nest writes a nullable reference as `allOf` of one.
  if (schema.allOf)
    return schema.allOf.length === 1
      ? bodyMistakes(schema.allOf[0] as SchemaObject, value, at)
      : [];
  if (schema.enum && !schema.enum.includes(value))
    return [`${at}: одно из ${schema.enum.join(', ')}`];
  if (schema.items)
    return Array.isArray(value)
      ? value.flatMap((item, index) =>
          bodyMistakes(schema.items as SchemaObject, item, `${at}[${index}]`),
        )
      : [`${at}: нужен список`];
  if (schema.properties) return objectMistakes(schema, value, at);
  const primitive = PRIMITIVES[String(schema.type)];
  return primitive && typeof value !== primitive[0]
    ? [`${at}: ${primitive[1]}`]
    : [];
}

function objectMistakes(
  { properties = {}, required = [], additionalProperties }: SchemaObject,
  value: unknown,
  at: string,
): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return [`${at}: нужен объект`];
  const fields = properties as Record<string, SchemaObject>;
  const missing = required.filter(
    (name) =>
      !(name in value) && fields[name] && fields[name].default === undefined,
  );
  return [
    ...missing.map((name) => `${at}.${name}: не указано`),
    ...Object.entries(value).flatMap(([name, item]) => {
      const field = fields[name];
      if (field) return bodyMistakes(field, item, `${at}.${name}`);
      return additionalProperties ? [] : [`${at}.${name}: такого поля нет`];
    }),
  ];
}
