import { AbonementChoiceMode as PrismaAbonementChoiceMode } from '@prisma/client';
import { AbonementChoiceMode } from '../../pricing/engine/enums/abonement-choice-mode.enum.js';
import { AbonementLineChoice } from '../../pricing/engine/interfaces/abonement-line-choice.interface.js';
import { ServiceLinePrice } from '../../pricing/interfaces/service-line-price.interface.js';
import { AbonementChoiceDto } from '../dto/abonement-choice.dto.js';
import { BookingItemAbonement } from '../interfaces/booking-item-abonement.interface.js';

/** The choice of a request line; missing is AUTO (undefined). */
export function requestedAbonementChoice(
  dto: Pick<AbonementChoiceDto, 'mode' | 'accountId'> | undefined,
): AbonementLineChoice | undefined {
  if (!dto) return undefined;
  return {
    mode: dto.mode,
    accountId:
      dto.mode === AbonementChoiceMode.ACCOUNT ? (dto.accountId ?? null) : null,
  };
}

/**
 * The stored choice of an item applied again (docs/loyalty-stage3-api.md, section 5): NONE
 * stays, ACCOUNT names the abonement the item went by. A cabinet edit checks an ACCOUNT again
 * (409 when it no longer fits); `fallbackToAuto` (a client moving the booking) gives AUTO.
 */
export function repeatedAbonementChoice(
  item: Pick<BookingItemAbonement, 'abonementChoice' | 'abonementAccountId'>,
  fallbackToAuto = false,
): AbonementLineChoice | undefined {
  switch (item.abonementChoice) {
    case PrismaAbonementChoiceMode.NONE:
      return { mode: AbonementChoiceMode.NONE, accountId: null };
    case PrismaAbonementChoiceMode.ACCOUNT:
      return item.abonementAccountId === null
        ? undefined
        : {
            mode: AbonementChoiceMode.ACCOUNT,
            accountId: item.abonementAccountId,
            ...(fallbackToAuto && { fallbackToAuto }),
          };
    default:
      return undefined;
  }
}

/** Columns of a priced line: the choice it was priced with (AUTO as null) and its abonement. */
export function storedAbonement(
  line: Pick<ServiceLinePrice, 'abonement' | 'abonementChoice'>,
): BookingItemAbonement {
  return {
    abonementChoice:
      line.abonementChoice === AbonementChoiceMode.AUTO
        ? null
        : (line.abonementChoice as PrismaAbonementChoiceMode),
    abonementAccountId: line.abonement?.accountId ?? null,
    abonementCounterId: line.abonement?.counterId ?? null,
    abonementVisitPrice: line.abonement?.visitPrice ?? null,
  };
}

/** Choices by line index for a quote context; undefined when every line is AUTO. */
export function abonementChoiceMap(
  choices: readonly (AbonementLineChoice | undefined)[],
): Record<number, AbonementLineChoice> | undefined {
  const map: Record<number, AbonementLineChoice> = {};
  choices.forEach((choice, index) => {
    if (choice) map[index] = choice;
  });
  return Object.keys(map).length > 0 ? map : undefined;
}
