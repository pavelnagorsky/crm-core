import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { exceptionFactory } from './exception-factory.js';

/**
 * A request DTO built in code, the way the global `ValidationPipe` builds one from a request: the plain values become
 * an instance of the class (its `@Transform`s run) and its validators run. A caller that is not a controller (an AI
 * agent tool) goes through the same rules as the cabinet. Throws `VALIDATION_ERROR` with the failed fields.
 */
export function validateDto<T extends object>(
  type: ClassConstructor<T>,
  values: Record<string, unknown>,
): T {
  const dto = plainToInstance(type, values);
  const errors = validateSync(dto);
  if (errors.length) throw exceptionFactory(errors);
  return dto;
}
