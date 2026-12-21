import { ApiProperty } from '@nestjs/swagger';
import { GroupSessionStatus } from '@prisma/client';
import { GroupSessionWindow } from '../interfaces/group-session-window.interface.js';
import { GroupSessionParticipantDto } from './group-session-participant.dto.js';
import { GroupSessionSeriesDto } from './group-session-series.dto.js';
import { GroupWaitlistEntryDto } from './group-waitlist-entry.dto.js';

export class GroupSessionWindowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({
    type: Number,
    description: 'Sent back as expectedVersion of an edit or a cancellation',
  })
  version: number;

  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({ type: String })
  serviceTitle: string;

  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({ type: Date })
  endAt: Date;

  @ApiProperty({ enum: GroupSessionStatus, enumName: 'GroupSessionStatus' })
  status: GroupSessionStatus;

  @ApiProperty({ type: String, nullable: true })
  cancellationReason: string | null;

  @ApiProperty({ type: Number })
  seats: number;

  @ApiProperty({
    type: Number,
    description: 'Seats of the active bookings; over seats when overbooked',
  })
  seatsTaken: number;

  @ApiProperty({
    type: Number,
    description: 'Seats anyone may book now, never below 0',
  })
  seatsLeft: number;

  @ApiProperty({
    type: Number,
    description:
      'Free seats kept for the waitlist until its cutoff: a booking from the window needs allowOverbook for them, booking a guest of the line does not',
  })
  heldForWaitlist: number;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'The waitlist stops booking guests by itself then and its seats open to everyone; null once it did',
  })
  waitlistClosesAt: Date | null;

  @ApiProperty({
    type: () => GroupWaitlistEntryDto,
    isArray: true,
    description: 'Guests waiting, in line; empty once the session started',
  })
  waitlist: GroupWaitlistEntryDto[];

  @ApiProperty({ type: Number, description: 'The most seats in one booking' })
  seatsPerBooking: number;

  @ApiProperty({
    type: () => GroupSessionSeriesDto,
    nullable: true,
    description: 'The weekly repeat; null for a single session',
  })
  series: GroupSessionSeriesDto | null;

  @ApiProperty({
    type: () => GroupSessionParticipantDto,
    isArray: true,
    description: 'In the order they were booked, without the cancelled ones',
  })
  participants: GroupSessionParticipantDto[];

  static from(window: GroupSessionWindow): GroupSessionWindowDto {
    const { session, series } = window;
    return Object.assign(new GroupSessionWindowDto(), {
      id: session.id,
      version: session.version,
      serviceId: session.serviceId,
      serviceTitle: window.serviceTitle,
      staffId: session.staffId,
      staffName: window.staffName,
      startAt: session.startAt,
      endAt: session.endAt,
      status: session.status,
      cancellationReason: session.cancellationReason,
      seats: session.seats,
      seatsTaken: window.seatsTaken,
      seatsLeft: window.availability.seatsLeft,
      heldForWaitlist: window.availability.heldForWaitlist,
      waitlistClosesAt: window.waitlistClosesAt,
      waitlist: window.waitlist.map((entry, index) =>
        GroupWaitlistEntryDto.fromEntity(entry, index),
      ),
      seatsPerBooking: window.seatsPerBooking,
      series: series && GroupSessionSeriesDto.fromEntity(series),
      participants: window.participants.map((participant) =>
        GroupSessionParticipantDto.fromParticipant(participant),
      ),
    });
  }
}
