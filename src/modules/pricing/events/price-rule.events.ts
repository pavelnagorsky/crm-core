import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a price rule or promotion. Subject: `PRICE_RULE`. */

export const PriceRuleCreated = defineDomainEvent<{ ruleId: string }>(
  'price-rule.created',
);

export const PriceRuleUpdated = defineDomainEvent<{ ruleId: string }>(
  'price-rule.updated',
);

export const PriceRuleEnabled = defineDomainEvent<{ ruleId: string }>(
  'price-rule.enabled',
);

export const PriceRuleDisabled = defineDomainEvent<{ ruleId: string }>(
  'price-rule.disabled',
);

export const PriceRuleArchived = defineDomainEvent<{ ruleId: string }>(
  'price-rule.archived',
);

export const PriceRuleRestored = defineDomainEvent<{ ruleId: string }>(
  'price-rule.restored',
);
