import { vi } from 'vitest';
import { QuoteSubjectKind } from '../enums/quote-subject-kind.enum.js';
import { QuoteSubject } from '../interfaces/quote-subject.interface.js';
import { SubjectFacts } from '../interfaces/subject-facts.interface.js';
import { PricingContextService } from '../services/pricing-context.service.js';

/**
 * PricingContextService without a database: an unknown client, no promotion uses, no
 * abonements, the location in `timezone`. The limit checks and locks pass.
 */
export function pricingContextStub(
  timezone = 'UTC',
  overrides: Partial<SubjectFacts> = {},
): PricingContextService {
  return {
    facts: vi.fn(
      (_locationId: string, subject: QuoteSubject): Promise<SubjectFacts> =>
        Promise.resolve({
          timezone,
          now:
            subject.kind === QuoteSubjectKind.SALE
              ? subject.at
              : (subject.now ?? new Date()),
          edited: null,
          client: undefined,
          isNew: false,
          usage: {},
          abonements: [],
          levelDiscount: null,
          ...overrides,
        }),
    ),
    assertLimitsHeld: vi.fn().mockResolvedValue(undefined),
    lockLimits: vi.fn().mockResolvedValue(undefined),
  } as unknown as PricingContextService;
}

/** Subjects whose facts the stub was asked for, in call order. */
export function pricingSubjects(stub: PricingContextService): QuoteSubject[] {
  return vi.mocked(stub.facts).mock.calls.map(([, subject]) => subject);
}
