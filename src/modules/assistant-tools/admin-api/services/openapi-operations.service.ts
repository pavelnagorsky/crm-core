import { Injectable } from '@nestjs/common';
import {
  OpenAPIObject,
  ParameterObject,
  ReferenceObject,
} from '@nestjs/swagger';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { ApiOperation } from '../interfaces/api-operation.interface.js';
import { FoundOperation } from '../interfaces/found-operation.interface.js';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
/** The body itself and what is nested in it. */
const FIELDS_DEPTH = 2;

/** An operation with what the search looks through. */
interface IndexedOperation extends ApiOperation {
  /** Names of the fields of the body: a setting is often named only there. */
  fields: string[];
  /** Path, summary, description, tags, operationId and the fields, in lower case. */
  text: string;
}

/** Operations of the running API's schema: search, one by method and template, `$ref` resolution. */
@Injectable()
export class OpenApiOperationsService {
  private indexed: {
    document: OpenAPIObject;
    operations: IndexedOperation[];
  } | null = null;

  constructor(private readonly store: OpenApiDocumentStore) {}

  all(): IndexedOperation[] {
    const document = this.store.get();
    if (this.indexed?.document !== document) {
      const operations: IndexedOperation[] = [];
      for (const [template, item] of Object.entries(document.paths)) {
        for (const method of METHODS) {
          const operation = item[method];
          if (!operation) continue;
          const fields = [
            ...fieldNames(this.resolve(operation.requestBody, FIELDS_DEPTH)),
          ];
          operations.push({
            method: method.toUpperCase(),
            template,
            operation,
            fields,
            text: [
              template,
              operation.summary,
              operation.description,
              operation.operationId,
              ...(operation.tags ?? []),
              ...fields,
            ]
              .join(' ')
              .toLowerCase(),
          });
        }
      }
      this.indexed = { document, operations };
    }
    return this.indexed.operations;
  }

  find(method: string, template: string): ApiOperation | undefined {
    const upper = method.toUpperCase();
    return this.all().find(
      (row) => row.method === upper && row.template === template,
    );
  }

  /** `/services/{serviceId}` and `/services/{id}` are one address; the same names win. */
  findSameShape(method: string, template: string): ApiOperation | undefined {
    const shape = (path: string) =>
      path.replace(regularExpressions.pathParam, '{}');
    return (
      this.find(method, template) ??
      this.all().find(
        (row) =>
          row.method === method && shape(row.template) === shape(template),
      )
    );
  }

  /** Operations with the query words in the text or in the fields of the body. A rare word weighs more. */
  search(query: string, limit: number): FoundOperation[] {
    const rows = this.all();
    const words = query
      .toLowerCase()
      .split(regularExpressions.nonLetterOrDigit)
      .filter((word) => word.length > 1);
    const weights = new Map(
      words.map((word) => {
        const count = rows.filter(({ text }) => text.includes(word)).length;
        return [word, Math.log(1 + rows.length / Math.max(count, 1))];
      }),
    );
    return rows
      .map((row) => ({
        row,
        score: [...weights].reduce(
          (sum, [word, weight]) => sum + (row.text.includes(word) ? weight : 0),
          0,
        ),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ row }) => ({
        ...row,
        matchedFields: row.fields.filter((name) =>
          words.some((word) => name.toLowerCase().includes(word)),
        ),
      }));
  }

  /** Parameters of an operation with path-level ones, `$ref` resolved. */
  parameters(row: ApiOperation): ParameterObject[] {
    const document = this.store.get();
    const shared = document.paths[row.template]?.parameters ?? [];
    return [...shared, ...(row.operation.parameters ?? [])].map(
      (parameter) => this.resolve(parameter, 1) as ParameterObject,
    );
  }

  /** A schema with `$ref` replaced by the component down to `depth` levels; deeper refs stay as `$ref`. */
  resolve(value: unknown, depth: number): unknown {
    if (Array.isArray(value))
      return value.map((item) => this.resolve(item, depth));
    if (!value || typeof value !== 'object') return value;
    const ref = (value as ReferenceObject).$ref;
    if (typeof ref === 'string') {
      if (depth <= 0) return { $ref: ref };
      const target = this.lookup(ref);
      return target === undefined
        ? { $ref: ref }
        : this.resolve(target, depth - 1);
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        this.resolve(item, depth),
      ]),
    );
  }

  private lookup(ref: string): unknown {
    if (!ref.startsWith('#/')) return undefined;
    let node: unknown = this.store.get();
    for (const part of ref.slice(2).split('/')) {
      if (!node || typeof node !== 'object') return undefined;
      node = (node as Record<string, unknown>)[part];
    }
    return node;
  }
}

/** Names of the properties of a schema, nested ones too. */
function fieldNames(schema: unknown, names = new Set<string>()): Set<string> {
  if (!schema || typeof schema !== 'object') return names;
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'properties' && value && typeof value === 'object')
      for (const name of Object.keys(value as object)) names.add(name);
    fieldNames(value, names);
  }
  return names;
}
