import regularExpressions from '../../../../shared/regular-expressions.js';
import { BLOCKED_OPERATIONS } from '../constants/blocked-operations.js';
import { BlockedOperation } from '../interfaces/blocked-operation.interface.js';

function escape(text: string): string {
  return text.replace(regularExpressions.regexpSpecialChars, '\\$&');
}

/** A blocked template as a pattern over a template or a real path: `{name}` is one segment. */
function pattern(rule: BlockedOperation): RegExp {
  const body = rule.template
    .split(regularExpressions.openApiPathParamSplit)
    .map((part) => (part.startsWith('{') ? '[^/]+' : escape(part)))
    .join('');
  return new RegExp(`^${body}${rule.prefix ? '(?:/.*)?' : ''}/?$`, 'i');
}

const RULES = BLOCKED_OPERATIONS.map((rule) => ({
  rule,
  pattern: pattern(rule),
}));

/** The rule that closes `method path`; `path` is a template or a real pathname, compared without case. */
export function blockedOperation(
  method: string,
  path: string,
): BlockedOperation | undefined {
  const upper = method.toUpperCase();
  return RULES.find(
    ({ rule, pattern: re }) =>
      (rule.method === '*' || rule.method === upper) && re.test(path),
  )?.rule;
}
