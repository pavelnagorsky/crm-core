import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { PublicAbonementChoiceDto } from './public-abonement-choice.dto.js';

/** A service of an online booking with the guest's abonement choice. */
export class PublicBookingItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({
    type: () => PublicAbonementChoiceDto,
    required: false,
    description:
      'Missing: AUTO. Applies only with X-Phone-Token of the booking phone; without it no line goes by an abonement',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PublicAbonementChoiceDto)
  abonement?: PublicAbonementChoiceDto;
}
