import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { ConnectionChoice } from '../interfaces/connection-choice.interface.js';

/** The choice stored on the request at «Разрешить», or null when it is malformed. */
export function parseConnectionChoice(value: unknown): ConnectionChoice | null {
  if (!value || typeof value !== 'object') return null;
  const choice = value as Partial<ConnectionChoice>;
  if (
    !Object.values(AiConnectionKind).includes(
      choice.kind as AiConnectionKind,
    ) ||
    !Object.values(AiAccessLevel).includes(choice.level as AiAccessLevel) ||
    !Array.isArray(choice.locationIds)
  )
    return null;
  if (choice.kind === AiConnectionKind.BRAND && !choice.brandId) return null;
  return choice as ConnectionChoice;
}
