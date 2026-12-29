import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { RefundPreview } from '../payments/refunds/interfaces/refund-preview.interface.js';
import { RefundLineDto } from './refund-line.dto.js';
import { RefundOutcomeDto } from './refund-outcome.dto.js';

export class RefundPreviewDto {
  @ApiPrice()
  paid: string;

  @ApiProperty({
    type: () => RefundLineDto,
    isArray: true,
    description: 'What stays paid; empty when everything is returned',
  })
  lines: RefundLineDto[];

  @ApiPrice({ description: 'Returned before' })
  refunded: string;

  @ApiPrice({
    description:
      'What the rule gives back; «0.00» also when it has to be counted by hand',
  })
  amount: string;

  @ApiPrice({ description: 'The most that can be returned' })
  rest: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({
    description:
      'The money did not come online: the administrator returns it and gives the document',
  })
  isByHand: boolean;

  @ApiProperty({
    type: () => RefundOutcomeDto,
    isArray: true,
    description: 'Several: the administrator chooses',
  })
  outcomes: RefundOutcomeDto[];

  static of({
    payment,
    money,
    calculation,
    outcomes,
  }: RefundPreview): RefundPreviewDto {
    return Object.assign(new RefundPreviewDto(), {
      paid: MoneyUtils.format(calculation.paid),
      lines: calculation.lines.map(RefundLineDto.of),
      refunded: MoneyUtils.format(calculation.refunded),
      amount: MoneyUtils.format(calculation.amount),
      rest: MoneyUtils.format(money.rest),
      currency: money.transaction?.currency ?? payment.currency,
      isByHand: !money.transaction,
      outcomes: outcomes.map(RefundOutcomeDto.of),
    });
  }
}
