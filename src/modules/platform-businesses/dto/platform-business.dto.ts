import { ApiProperty } from '@nestjs/swagger';
import { BusinessType, PlatformBusinessStage } from '@prisma/client';
import { PlatformPrimaryAction } from '../enums/platform-primary-action.enum.js';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';
import { PlatformBusinessRow } from '../interfaces/platform-business-row.interface.js';
import { PlatformBusinessOwnerDto } from './platform-business-owner.dto.js';
import { PlatformBusinessSubscriptionDto } from './platform-business-subscription.dto.js';
import { PlatformContactDto } from './platform-contact.dto.js';

export class PlatformBusinessDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ type: String, nullable: true })
  legalName: string | null;

  @ApiProperty({ type: String, nullable: true })
  taxId: string | null;

  @ApiProperty({
    enum: BusinessType,
    enumName: 'BusinessType',
    nullable: true,
    description: 'Of the earliest living location',
  })
  businessType: BusinessType | null;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({
    enum: PlatformBusinessStage,
    enumName: 'PlatformBusinessStage',
  })
  stage: PlatformBusinessStage;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Shown as a date',
  })
  lastActivityAt: Date | null;

  @ApiProperty({ description: 'New bookings in 30 days' })
  bookings30: number;

  @ApiProperty({ description: 'Sales without a visit in 30 days' })
  sales30: number;

  @ApiProperty()
  locationsCount: number;

  @ApiProperty()
  staffCount: number;

  @ApiProperty({ type: () => PlatformBusinessOwnerDto, nullable: true })
  owner: PlatformBusinessOwnerDto | null;

  @ApiProperty({
    type: () => PlatformContactDto,
    nullable: true,
    description: 'Whom to call',
  })
  contact: PlatformContactDto | null;

  @ApiProperty({
    enum: PlatformSubscriptionMark,
    enumName: 'PlatformSubscriptionMark',
  })
  subscriptionMark: PlatformSubscriptionMark;

  @ApiProperty({ type: () => PlatformBusinessSubscriptionDto, nullable: true })
  subscription: PlatformBusinessSubscriptionDto | null;

  @ApiProperty({
    enum: PlatformPrimaryAction,
    enumName: 'PlatformPrimaryAction',
    nullable: true,
    description: 'The main button; null for a deleted business',
  })
  primaryAction: PlatformPrimaryAction | null;

  @ApiProperty()
  isTest: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The mark «Не продлевает»',
  })
  notRenewingAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  deletedAt: Date | null;

  static fromRow(row: PlatformBusinessRow): PlatformBusinessDto {
    return Object.assign(
      new PlatformBusinessDto(),
      PlatformBusinessDto.fields(row),
    );
  }

  protected static fields(row: PlatformBusinessRow): PlatformBusinessDto {
    const { activity, owner, profile, subscription } = row;
    return {
      id: row.id,
      name: row.name,
      legalName: row.legalName,
      taxId: row.taxId,
      businessType: row.businessType,
      city: row.city,
      stage: row.stage,
      lastActivityAt: activity?.lastActivityAt ?? null,
      bookings30: activity?.bookings30 ?? 0,
      sales30: activity?.sales30 ?? 0,
      locationsCount: row.locations.length,
      staffCount: row.staff.people,
      owner: owner && {
        id: owner.id,
        name: owner.name,
        email: owner.email,
        phone: owner.phone,
        lastSeenAt: owner.lastSeenAt,
      },
      contact: row.contact,
      subscriptionMark: row.subscriptionMark,
      subscription:
        subscription && PlatformBusinessSubscriptionDto.fromState(subscription),
      primaryAction: row.primaryAction,
      isTest: profile?.isTest ?? false,
      notRenewingAt: profile?.notRenewingAt ?? null,
      createdAt: row.createdAt,
      deletedAt: row.deletedAt,
    };
  }
}
