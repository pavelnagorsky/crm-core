import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

/** What the journal shows of a scenario change. */
export type MailingScenarioAuditShape = {
  enabled: boolean;
  scenarioText: string | null;
  scenarioDays: number | null;
  scenarioLocations: string;
  scenarioPromotions: string;
};

export const MAILING_SCENARIO_AUDIT_FIELDS: FieldDescriptor<MailingScenarioAuditShape>[] = [
  { key: 'enabled', i18n: 'booleanValue' },
  { key: 'scenarioText' },
  { key: 'scenarioDays' },
  { key: 'scenarioLocations' },
  { key: 'scenarioPromotions' },
];
