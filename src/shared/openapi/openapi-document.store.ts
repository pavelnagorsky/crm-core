import { Injectable } from '@nestjs/common';
import { OpenAPIObject } from '@nestjs/swagger';

/**
 * The OpenAPI document Swagger builds at startup (`main.ts` puts it here), so the platform admin's AI agent searches
 * and calls the same operations the running API serves. No file on disk.
 */
@Injectable()
export class OpenApiDocumentStore {
  private document: OpenAPIObject | null = null;

  set(document: OpenAPIObject): void {
    this.document = document;
  }

  /** Throws before startup has put the document: a tool never answers from an empty schema. */
  get(): OpenAPIObject {
    if (!this.document) throw new Error('OpenAPI document is not ready');
    return this.document;
  }
}
