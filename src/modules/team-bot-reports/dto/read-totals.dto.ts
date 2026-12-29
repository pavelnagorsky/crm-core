import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { TeamBotBrandDto } from '../../team-bot/dto/team-bot-brand.dto.js';
import { ReportPeriod } from '../enums/report-period.enum.js';

export class ReadTotalsDto extends TeamBotBrandDto {
  @ApiProperty({ enum: ReportPeriod, enumName: 'ReportPeriod' })
  @IsEnum(ReportPeriod)
  period: ReportPeriod;
}
