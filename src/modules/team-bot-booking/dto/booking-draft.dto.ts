import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { BookingDraftViewStep } from '../enums/booking-draft-view-step.enum.js';
import { DraftCheckStepDto } from './draft-check-step.dto.js';
import { DraftClientDto } from './draft-client.dto.js';
import { DraftClientsStepDto } from './draft-clients-step.dto.js';
import { DraftNamedDto } from './draft-named.dto.js';
import { DraftServiceDto } from './draft-service.dto.js';
import { DraftServicesStepDto } from './draft-services-step.dto.js';
import { DraftTimesStepDto } from './draft-times-step.dto.js';

/** The booking being made and its step. Data of a step is null on the others. */
export class BookingDraftDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ description: 'For «Записать»' })
  version: number;

  @ApiProperty({ enum: BookingDraftViewStep, enumName: 'BookingDraftStep' })
  step: BookingDraftViewStep;

  @ApiProperty({
    enum: BookingDraftNotice,
    enumName: 'BookingDraftNotice',
    nullable: true,
  })
  notice: BookingDraftNotice | null;

  @ApiProperty({ type: () => DraftNamedDto })
  location: DraftNamedDto;

  @ApiProperty({ example: '2026-12-05', description: 'Of the location' })
  today: string;

  @ApiProperty({
    type: () => DraftClientDto,
    nullable: true,
    description: 'Null: not chosen yet',
  })
  client: DraftClientDto | null;

  @ApiProperty({ type: () => DraftServiceDto, isArray: true })
  services: DraftServiceDto[];

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Of the hourly service',
  })
  durationMinutes: number | null;

  @ApiProperty({
    type: () => DraftNamedDto,
    nullable: true,
    description: 'Null: whoever is free',
  })
  staff: DraftNamedDto | null;

  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description: 'Who performs the visit: a master, or a room or a table',
  })
  performerKind: StaffKind;

  @ApiProperty({ type: String, nullable: true, example: '2026-12-05' })
  day: string | null;

  @ApiProperty({ type: String, nullable: true, example: '14:00' })
  time: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The message that showed the previous step',
  })
  messageId: number | null;

  @ApiProperty({
    type: () => DraftClientsStepDto,
    nullable: true,
    description: 'CLIENT',
  })
  clients: DraftClientsStepDto | null;

  @ApiProperty({
    type: () => DraftServicesStepDto,
    nullable: true,
    description: 'SERVICE and ADD_SERVICE',
  })
  catalog: DraftServicesStepDto | null;

  @ApiProperty({
    type: Number,
    isArray: true,
    nullable: true,
    description: 'DURATION',
  })
  durations: number[] | null;

  @ApiProperty({
    type: () => DraftNamedDto,
    isArray: true,
    nullable: true,
    description: 'STAFF: who does all the chosen services',
  })
  team: DraftNamedDto[] | null;

  @ApiProperty({
    type: () => DraftTimesStepDto,
    nullable: true,
    description: 'TIME',
  })
  times: DraftTimesStepDto | null;

  @ApiProperty({
    type: () => DraftCheckStepDto,
    nullable: true,
    description: 'CHECK',
  })
  check: DraftCheckStepDto | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'DONE',
  })
  bookingId: string | null;
}
