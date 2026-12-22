import { Injectable } from '@nestjs/common';
import {
  OpenAPIObject,
  ParameterObject,
  ReferenceObject,
} from '@nestjs/swagger';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { ApiOperation } from '../interfaces/api-operation.interface.js';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** Operations of the running API's schema: search, one by method and template, `$ref` resolution. */
@Injectable()
export class OpenApiOperationsService {
  private indexed: {
    document: OpenAPIObject;
    operations: ApiOperation[];
  } | null = null;

  constructor(private readonly store: OpenApiDocumentStore) {}

  all(): ApiOperation[] {
    const document = this.store.get();
    if (this.indexed?.document !== document) {
      const operations: ApiOperation[] = [];
      for (const [template, item] of Object.entries(document.paths)) {
        for (const method of METHODS) {
          const operation = item[method];
          if (operation)
            operations.push({
              method: method.toUpperCase(),
              template,
              operation,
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

  /** Operations with the most query words in the path, summary, description, tags or operationId. */
  search(query: string, limit: number): ApiOperation[] {
    const words = query
      .toLowerCase()
      .split(regularExpressions.nonLetterOrDigit)
      .filter((word) => word.length > 1);
    if (!words.length) return [];
    return this.all()
      .map((row) => {
        const text = [
          row.template,
          row.operation.summary,
          row.operation.description,
          row.operation.operationId,
          ...(row.operation.tags ?? []),
        ]
          .join(' ')
          .toLowerCase();
        return {
          row,
          score: words.filter((word) => text.includes(word)).length,
        };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ row }) => row);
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
