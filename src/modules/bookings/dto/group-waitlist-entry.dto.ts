import { ApiProperty } from '@nestjs/swagger';
import { GroupWaitlistEntry } from '@prisma/client';

/** A guest in the waitlist of a session, as its window shows them. */
export class GroupWaitlistEntryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number, description: 'Place in line, from 1' })
  position: number;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;

  @ApiProperty({ type: String })
  phone: string;

  @ApiProperty({
    type: Number,
    description: 'People booked only together, when this many seats are free',
  })
  seats: number;

  @ApiProperty({ type: Date, description: 'When the guest joined' })
  createdAt: Date;

  static fromEntity(
    entry: GroupWaitlistEntry,
    index: number,
  ): GroupWaitlistEntryDto {
    return {
      id: entry.id,
      position: index + 1,
      firstName: entry.firstName,
      lastName: entry.lastName,
      phone: entry.phone,
      seats: entry.seats,
      createdAt: entry.createdAt,
    };
  }
}
