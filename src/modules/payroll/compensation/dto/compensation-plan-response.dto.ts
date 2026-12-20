import { ApiProperty } from '@nestjs/swagger';
import {
  ApiPercent,
  ApiPrice,
} from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { CommissionBase } from '../enums/commission-base.enum.js';
import { CompensationSalaryMode } from '../enums/compensation-salary-mode.enum.js';
import { CompensationPlanWithRates } from '../interfaces/compensation-plan-with-rates.interface.js';
import { CompensationServiceRateResponseDto } from './compensation-service-rate-response.dto.js';

export class CompensationPlanResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({ type: String, example: '2026-09-01' })
  effectiveFrom: string;

  @ApiProperty({ type: String, nullable: true, example: '2026-09-30' })
  effectiveTo: string | null;

  @ApiPrice({ nullable: true, example: '40000.00' })
  fixedSalaryAmount: string | null;

  @ApiPrice({ nullable: true, example: '15.00' })
  hourlyRate: string | null;

  @ApiPercent({ nullable: true })
  serviceCommissionPercent: string | null;

  @ApiPercent({ nullable: true, example: '10.00' })
  productCommissionPercent: string | null;

  @ApiPercent({ nullable: true, example: '5.00' })
  loyaltySaleCommissionPercent: string | null;

  @ApiPrice({ nullable: true, example: '20.00' })
  groupSessionRate: string | null;

  @ApiPrice({ nullable: true, example: '2.00' })
  groupAttendeeRate: string | null;

  @ApiProperty({
    enum: CompensationSalaryMode,
    enumName: 'CompensationSalaryMode',
  })
  salaryMode: CompensationSalaryMode;

  @ApiProperty({ enum: CommissionBase, enumName: 'CommissionBase' })
  commissionBase: CommissionBase;

  @ApiProperty({
    description:
      '«Не платить процент с части, оплаченной бонусами»: the bonus share of a line comes off its commission base.',
  })
  excludeBonusPaidPart: boolean;

  @ApiProperty({ type: String, nullable: true })
  note: string | null;

  @ApiProperty({
    type: () => CompensationServiceRateResponseDto,
    isArray: true,
  })
  serviceRates: CompensationServiceRateResponseDto[];

  @ApiProperty({ type: Date })
  createdAt: Date;

  static fromEntity(
    plan: CompensationPlanWithRates,
  ): CompensationPlanResponseDto {
    const dto = new CompensationPlanResponseDto();
    dto.id = plan.id;
    dto.staffId = plan.staffId;
    dto.effectiveFrom = TimeUtils.dateOnlyStr(plan.effectiveFrom);
    dto.effectiveTo = plan.effectiveTo
      ? TimeUtils.dateOnlyStr(plan.effectiveTo)
      : null;
    dto.fixedSalaryAmount =
      plan.fixedSalaryAmount !== null
        ? MoneyUtils.format(plan.fixedSalaryAmount)
        : null;
    dto.hourlyRate =
      plan.hourlyRate !== null ? MoneyUtils.format(plan.hourlyRate) : null;
    dto.serviceCommissionPercent =
      plan.serviceCommissionPercent !== null
        ? MoneyUtils.format(plan.serviceCommissionPercent)
        : null;
    dto.productCommissionPercent =
      plan.productCommissionPercent !== null
        ? MoneyUtils.format(plan.productCommissionPercent)
        : null;
    dto.loyaltySaleCommissionPercent =
      plan.loyaltySaleCommissionPercent !== null
        ? MoneyUtils.format(plan.loyaltySaleCommissionPercent)
        : null;
    dto.groupSessionRate =
      plan.groupSessionRate !== null
        ? MoneyUtils.format(plan.groupSessionRate)
        : null;
    dto.groupAttendeeRate =
      plan.groupAttendeeRate !== null
        ? MoneyUtils.format(plan.groupAttendeeRate)
        : null;
    dto.salaryMode = plan.salaryMode;
    dto.commissionBase = plan.commissionBase;
    dto.excludeBonusPaidPart = plan.excludeBonusPaidPart;
    dto.note = plan.note;
    dto.serviceRates = plan.serviceRates.map(
      CompensationServiceRateResponseDto.fromEntity,
    );
    dto.createdAt = plan.createdAt;
    return dto;
  }
}
