import { ApiProperty } from '@nestjs/swagger';
import { ServiceStatus } from '@prisma/client';

export class MailingServiceIntervalDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ enum: ServiceStatus, enumName: 'ServiceStatus' })
  status: ServiceStatus;

  @ApiProperty({ type: Number, nullable: true })
  repeatIntervalDays: number | null;
}
