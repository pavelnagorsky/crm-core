import { ApiProperty } from '@nestjs/swagger';
import { StaffEarning } from '@prisma/client';
import {
  ApiDecimal,
  ApiPercent,
  ApiPrice,
  ApiSignedAmount,
} from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { EarningChangeReason } from '../enums/earning-change-reason.enum.js';
import { StaffEarningSource } from '../enums/staff-earning-source.enum.js';
import { StaffEarningType } from '../enums/staff-earning-type.enum.js';

export class StaffEarningResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({ enum: StaffEarningType, enumName: 'StaffEarningType' })
  type: StaffEarningType;

  @ApiProperty({ enum: StaffEarningSource, enumName: 'StaffEarningSource' })
  source: StaffEarningSource;

  @ApiProperty({ type: String, example: '2026-09-15' })
  earnedOn: string;

  @ApiSignedAmount({ example: '20.00' })
  amount: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiPrice({ nullable: true })
  baseAmount: string | null;

  @ApiPrice({
    nullable: true,
    description:
      'The bonus-paid share taken out of the base by the pay scheme rule excludeBonusPaidPart («Из базы вычтено 12,00 BYN, оплаченных бонусами»); null - the rule did not apply.',
  })
  bonusPaidAmount: string | null;

  @ApiPercent({ nullable: true })
  ratePercent: string | null;

  @ApiPrice({ nullable: true })
  rateAmount: string | null;

  @ApiDecimal({ nullable: true })
  quantity: string | null;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;

  @ApiProperty({ type: String, nullable: true })
  actorName: string | null;

  @ApiProperty({ type: String, nullable: true })
  bookingId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  orderId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  orderItemId: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'GROUP_SESSION_RATE and GROUP_ATTENDEE_RATE: the session. quantity - the people who came, rateAmount - the rate.',
  })
  groupSessionId: string | null;

  @ApiProperty({ type: String, nullable: true })
  shiftId: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-28',
    description:
      'A commission correction of a day of a closed period, placed on an open day (earnedOn): the day it corrects. Null on a row of its own day.',
  })
  correctsEarnedOn: string | null;

  @ApiProperty({
    enum: EarningChangeReason,
    enumName: 'EarningChangeReason',
    nullable: true,
    description:
      'Why a commission row after the first one of its line exists: the visit was edited, cancelled, reopened or deleted, a product returned, a sale voided, a certificate or abonement refunded, the attendance or the trainer of a group session changed. Null on the first commission of a line and on rows that are not commissions.',
  })
  changeReason: EarningChangeReason | null;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: 500,
    description:
      'The note for the master the manager left with the change that caused the correction.',
  })
  changeNote: string | null;

  @ApiProperty({ type: String, nullable: true })
  correctsPayrollResultId: string | null;

  @ApiProperty({ type: String, nullable: true })
  payrollResultId: string | null;

  @ApiProperty({ type: Date })
  createdAt: Date;

  static fromEntity(earning: StaffEarning): StaffEarningResponseDto {
    const dto = new StaffEarningResponseDto();
    dto.id = earning.id;
    dto.staffId = earning.staffId;
    dto.type = earning.type;
    dto.source = earning.source;
    dto.earnedOn = TimeUtils.dateOnlyStr(earning.earnedOn);
    dto.amount = MoneyUtils.format(earning.amount);
    dto.currency = earning.currency;
    dto.baseAmount =
      earning.baseAmount !== null
        ? MoneyUtils.format(earning.baseAmount)
        : null;
    dto.bonusPaidAmount =
      earning.bonusPaidAmount !== null
        ? MoneyUtils.format(earning.bonusPaidAmount)
        : null;
    dto.ratePercent =
      earning.ratePercent !== null
        ? MoneyUtils.format(earning.ratePercent)
        : null;
    dto.rateAmount =
      earning.rateAmount !== null
        ? MoneyUtils.format(earning.rateAmount)
        : null;
    dto.quantity =
      earning.quantity !== null ? MoneyUtils.format(earning.quantity) : null;
    dto.description = earning.description;
    dto.reason = earning.reason;
    dto.actorName = earning.actorName;
    dto.bookingId = earning.bookingId;
    dto.orderId = earning.orderId;
    dto.orderItemId = earning.orderItemId;
    dto.groupSessionId = earning.groupSessionId;
    dto.shiftId = earning.shiftId;
    dto.correctsEarnedOn = earning.correctsEarnedOn
      ? TimeUtils.dateOnlyStr(earning.correctsEarnedOn)
      : null;
    dto.changeReason = earning.changeReason;
    dto.changeNote = earning.changeNote;
    dto.correctsPayrollResultId = earning.correctsPayrollResultId;
    dto.payrollResultId = earning.payrollResultId;
    dto.createdAt = earning.createdAt;
    return dto;
  }
}
