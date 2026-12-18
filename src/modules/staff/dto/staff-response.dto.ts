import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { StaffWithServiceCount } from '../interfaces/staff-with-service-count.interface.js';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { StaffStatus } from '../enums/staff-status.enum.js';
import { StaffEmploymentType } from '../enums/staff-employment-type.enum.js';
import { StaffPayoutMethod } from '../enums/staff-payout-method.enum.js';
import { StaffListFlags } from '../interfaces/staff-list-flags.interface.js';
import { ReviewStaffSummary } from '../../reviews/interfaces/review-staff-summary.interface.js';
import { ReviewStaffSummaryDto } from '../../reviews/dto/review-staff-summary.dto.js';

export class StaffResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  locationId: string;

  @ApiProperty({ enum: StaffKind, enumName: 'StaffKind' })
  kind: StaffKind;

  @ApiProperty({ type: String, nullable: true })
  userId: string | null;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  avatar: FileResponseDto | null;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  roleTitle: string | null;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ enum: StaffStatus, enumName: 'StaffStatus' })
  status: StaffStatus;

  @ApiProperty({ type: Boolean })
  hasNoServices: boolean;

  @ApiProperty({
    type: [String],
    description:
      'Ids of services this staff member can perform. A bundle can be booked with them when they can perform every service in that bundle.',
  })
  serviceIds: string[];

  @ApiProperty({
    enum: StaffEmploymentType,
    enumName: 'StaffEmploymentType',
    nullable: true,
  })
  employmentType: StaffEmploymentType | null;

  @ApiProperty({ type: String, nullable: true })
  taxId: string | null;

  @ApiProperty({ type: String, nullable: true })
  employeeNumber: string | null;

  @ApiProperty({
    enum: StaffPayoutMethod,
    enumName: 'StaffPayoutMethod',
    nullable: true,
  })
  payoutMethod: StaffPayoutMethod | null;

  @ApiProperty({ type: String, nullable: true })
  payoutNote: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Price level; null is the default level (base prices).',
  })
  priceLevelId: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      'Shown in public online booking (page, widget, any master). The cabinet booking and calendar ignore it.',
  })
  onlineBooking: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'Only in the staff list: an active member has no shift in the current week of the location.',
  })
  noShiftsThisWeek?: boolean;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description:
      'Only in the staff list: the day of the last shift when the schedule ends within 7 days (location time), else null.',
  })
  scheduleEndsOn?: string | null;

  @ApiProperty({
    type: () => ReviewStaffSummaryDto,
    nullable: true,
    description: 'Published reviews of this member; null while there are none',
  })
  reviewSummary: ReviewStaffSummaryDto | null;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  static fromEntity(
    staff: StaffWithServiceCount,
    reviewSummary: ReviewStaffSummary | null = null,
    flags?: StaffListFlags,
  ): StaffResponseDto {
    const dto = new StaffResponseDto();
    dto.id = staff.id;
    dto.locationId = staff.locationId;
    dto.kind = staff.kind;
    dto.userId = staff.userId;
    dto.avatar = staff.avatarFile
      ? FileResponseDto.fromEntity(staff.avatarFile)
      : null;
    dto.name = staff.name;
    dto.phone = staff.phone;
    dto.email = staff.email;
    dto.roleTitle = staff.roleTitle;
    dto.description = staff.description;
    dto.status = staff.status as StaffStatus;
    dto.hasNoServices = staff._count.staffServices === 0;
    dto.serviceIds = staff.staffServices.map(
      (staffService) => staffService.serviceId,
    );
    dto.employmentType = staff.employmentType;
    dto.taxId = staff.taxId;
    dto.employeeNumber = staff.employeeNumber;
    dto.payoutMethod = staff.payoutMethod;
    dto.payoutNote = staff.payoutNote;
    dto.priceLevelId = staff.priceLevelId;
    dto.onlineBooking = staff.onlineBooking;
    if (flags) {
      dto.noShiftsThisWeek = flags.noShiftsThisWeek;
      dto.scheduleEndsOn = flags.scheduleEndsOn;
    }
    dto.reviewSummary = reviewSummary
      ? ReviewStaffSummaryDto.fromSummary(reviewSummary)
      : null;
    dto.createdAt = staff.createdAt;
    dto.updatedAt = staff.updatedAt;
    return dto;
  }
}
