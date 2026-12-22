import { ParameterObject, SchemaObject } from '@nestjs/swagger';
import regularExpressions from '../../../../shared/regular-expressions.js';

const MAX_PARAM_LENGTH = 200;

/** Why a path param does not fit its schema, or null. */
function paramError(
  name: string,
  value: string,
  schema?: SchemaObject,
): string | null {
  if (!value || value.length > MAX_PARAM_LENGTH)
    return `${name}: пустое или слишком длинное значение`;
  if (regularExpressions.apiPathParamForbidden.test(value))
    return `${name}: недопустимые символы`;
  if (schema?.format === 'uuid' && !regularExpressions.uuid.test(value))
    return `${name}: нужен uuid`;
  if (
    (schema?.type === 'integer' || schema?.type === 'number') &&
    !regularExpressions.digitsOnly.test(value)
  )
    return `${name}: нужно число`;
  if (schema?.enum && !schema.enum.map(String).includes(value))
    return `${name}: одно из ${schema.enum.join(', ')}`;
  return null;
}

/**
 * The path of a template with checked params, kept apart from the template: no separators, encodings, dot segments
 * or control characters, the format of the schema, no unknown or missing params.
 */
export function buildApiPath(
  template: string,
  params: Record<string, string>,
  declared: ParameterObject[],
): { path: string } | { error: string } {
  const names = [...template.matchAll(regularExpressions.openApiPathParam)].map(
    (match) => match[1],
  );
  const unknown = Object.keys(params).filter((key) => !names.includes(key));
  if (unknown.length)
    return { error: `Лишние параметры пути: ${unknown.join(', ')}` };
  const errors: string[] = [];
  for (const name of names) {
    const value = params[name];
    if (value === undefined) {
      errors.push(`${name}: не указан`);
      continue;
    }
    const schema = declared.find(
      (row) => row.in === 'path' && row.name === name,
    )?.schema as SchemaObject | undefined;
    const error = paramError(name, value, schema);
    if (error) errors.push(error);
  }
  if (errors.length) return { error: `Параметры пути: ${errors.join('; ')}` };
  const path = template.replace(
    regularExpressions.openApiPathParam,
    (_, name: string) => encodeURIComponent(params[name]),
  );
  return { path };
}
