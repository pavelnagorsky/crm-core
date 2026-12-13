import { MailingScenarioType } from '@prisma/client';
import { MAILING_SCENARIO_DEFAULT_TEXTS } from '../constants/mailing-default-texts.js';
import {
  defaultScenarioDays,
  scenarioDaysValid,
  storedScenarioText,
} from './mailing-scenario.rules.js';

const { REPEAT, LAPSED, BIRTHDAY } = MailingScenarioType;

describe('scenario days', () => {
  it('has defaults per scenario', () => {
    expect(defaultScenarioDays(REPEAT)).toBeNull();
    expect(defaultScenarioDays(LAPSED)).toBe(60);
    expect(defaultScenarioDays(BIRTHDAY)).toBe(3);
  });

  it('checks the range per scenario', () => {
    expect(scenarioDaysValid(REPEAT, null)).toBe(true);
    expect(scenarioDaysValid(REPEAT, 10)).toBe(false);
    expect(scenarioDaysValid(LAPSED, 14)).toBe(true);
    expect(scenarioDaysValid(LAPSED, 365)).toBe(true);
    expect(scenarioDaysValid(LAPSED, 13)).toBe(false);
    expect(scenarioDaysValid(LAPSED, 366)).toBe(false);
    expect(scenarioDaysValid(LAPSED, null)).toBe(false);
    expect(scenarioDaysValid(BIRTHDAY, 0)).toBe(true);
    expect(scenarioDaysValid(BIRTHDAY, 14)).toBe(true);
    expect(scenarioDaysValid(BIRTHDAY, 15)).toBe(false);
    expect(scenarioDaysValid(BIRTHDAY, null)).toBe(false);
  });
});

describe('storedScenarioText', () => {
  it('stores null for an empty or default text', () => {
    expect(storedScenarioText(LAPSED, null)).toBeNull();
    expect(storedScenarioText(LAPSED, '   ')).toBeNull();
    expect(storedScenarioText(LAPSED, ` ${MAILING_SCENARIO_DEFAULT_TEXTS[LAPSED]} `)).toBeNull();
  });

  it('stores an own text trimmed', () => {
    expect(storedScenarioText(LAPSED, '  Ждём вас {link} ')).toBe('Ждём вас {link}');
  });
});
