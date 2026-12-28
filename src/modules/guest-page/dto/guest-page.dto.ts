import { ApiProperty } from '@nestjs/swagger';
import { GuestAbonementDto } from './guest-abonement.dto.js';
import { GuestBonusDto } from './guest-bonus.dto.js';
import { GuestCertificateDto } from './guest-certificate.dto.js';
import { GuestLevelDto } from './guest-level.dto.js';
import { GuestLocationDto } from './guest-location.dto.js';
import { GuestPastVisitDto } from './guest-past-visit.dto.js';
import { GuestUpcomingVisitDto } from './guest-upcoming-visit.dto.js';

/** «Мои записи и бонусы» of a client in a business. */
export class GuestPageDto {
  @ApiProperty({
    type: Boolean,
    description: 'The business has a client with this phone',
  })
  known: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'False: the page takes no bookings now, from this client either. The reason is not told; show the phone',
  })
  canBook: boolean;

  @ApiProperty({
    type: () => GuestLocationDto,
    isArray: true,
    description: 'Only the locations mentioned below',
  })
  locations: GuestLocationDto[];

  @ApiProperty({
    type: () => GuestUpcomingVisitDto,
    isArray: true,
    description: 'Up to 20, the nearest first, a running visit included',
  })
  upcoming: GuestUpcomingVisitDto[];

  @ApiProperty({
    type: () => GuestPastVisitDto,
    isArray: true,
    description: 'Completed visits of the last 12 months, the latest first',
  })
  history: GuestPastVisitDto[];

  @ApiProperty({
    type: () => GuestBonusDto,
    nullable: true,
    description: 'Null: the bonus program is off',
  })
  bonus: GuestBonusDto | null;

  @ApiProperty({
    type: () => GuestLevelDto,
    nullable: true,
    description: 'Null: the program is off or has one level',
  })
  level: GuestLevelDto | null;

  @ApiProperty({ type: () => GuestAbonementDto, isArray: true })
  abonements: GuestAbonementDto[];

  @ApiProperty({ type: () => GuestCertificateDto, isArray: true })
  certificates: GuestCertificateDto[];
}
