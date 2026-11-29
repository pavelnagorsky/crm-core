import {
  PriceRuleTargetType,
  PriceValueType,
  Prisma,
  PromotionClientFilter,
} from '@prisma/client';

/** A promotion as clients see it (docs/pricing-stage4-api.md, PublicPromotionDto). */
export interface PublicPromotionView {
  id: string;
  publicName: string;
  publicDescription: string | null;
  valueType: PriceValueType;
  value: Prisma.Decimal;
  clientFilter: PromotionClientFilter;
  /** Works only with its promo code; the code itself is never shown. */
  requiresCode: boolean;
  /** "Скидка 5 BYN". */
  sizeText: string;
  /** "на каждую услугу". */
  scopeText: string;
  minVisitTotal: Prisma.Decimal | null;
  /** The conditions without the size and the minimum total. */
  terms: string[];
  conditions: string[];
  /** What it applies to, for the labels of services and bundles. */
  appliesToAllServices: boolean;
  targets: { type: PriceRuleTargetType; id: string; excluded: boolean }[];
}
