import { ApiProperty } from '@nestjs/swagger';

export class MailingCoverageDto {
  @ApiProperty({ type: Number })
  servicesWithInterval: number;

  @ApiProperty({ type: Number, description: 'Active services of the active locations' })
  servicesTotal: number;

  @ApiProperty({ type: Number })
  clientsWithBirthDate: number;

  @ApiProperty({ type: Number })
  clientsTotal: number;
}
