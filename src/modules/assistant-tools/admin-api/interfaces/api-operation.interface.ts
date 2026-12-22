import { OperationObject } from '@nestjs/swagger';

/** One operation of the running API's OpenAPI document. */
export interface ApiOperation {
  /** Upper case: GET, POST. */
  method: string;
  /** OpenAPI path template: /brands/{brandId}/locations. */
  template: string;
  operation: OperationObject;
}
