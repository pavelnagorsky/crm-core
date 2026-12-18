import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

/** The length a new visit asks for an hourly service (docs/resources-rental-tech.md, 8.6). */
export class ServiceDurationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({ type: Number, minimum: 5, maximum: 1440 })
  @IsInt()
  @Min(5)
  @Max(1440)
  minutes: number;
}
