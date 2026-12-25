import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationScope } from '@prisma/client';
import { StaffNotificationSettingsView } from '../interfaces/staff-notification-settings-view.interface.js';
import { StaffNotificationTopicSettingDto } from './staff-notification-topic-setting.dto.js';

/** The «Мои» tab of the «Уведомления» section. */
export class StaffNotificationSettingsDto {
  @ApiProperty({
    enum: StaffNotificationScope,
    enumName: 'StaffNotificationScope',
  })
  scope: StaffNotificationScope;

  @ApiProperty({
    type: Boolean,
    description:
      'A master who sees every booking of the location; for others the scope follows from their access',
  })
  canChooseScope: boolean;

  @ApiProperty({ type: Boolean, description: 'The user has an email' })
  emailAvailable: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'The user has the Telegram bot connected',
  })
  telegramConnected: boolean;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The schedule for tomorrow in Telegram; null: the user has no shifts in the location',
  })
  tomorrowSchedule: boolean | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The summary of the day in Telegram; null: no analytics.location read',
  })
  daySummary: boolean | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The location is in the weekly summary email; null: no analytics.location read',
  })
  weekSummary: boolean | null;

  @ApiProperty({
    type: () => StaffNotificationTopicSettingDto,
    isArray: true,
    description:
      'Only the topics the user can get with their access now (with some scope), in the order of StaffNotificationTopic',
  })
  topics: StaffNotificationTopicSettingDto[];

  static fromView(
    view: StaffNotificationSettingsView,
  ): StaffNotificationSettingsDto {
    return {
      scope: view.scope,
      canChooseScope: view.canChooseScope,
      emailAvailable: view.emailAvailable,
      telegramConnected: view.telegramConnected,
      tomorrowSchedule: view.tomorrowSchedule,
      daySummary: view.daySummary,
      weekSummary: view.weekSummary,
      topics: view.topics.map(({ topic, inApp, email, telegram }) => ({
        topic,
        inApp,
        email,
        telegram,
      })),
    };
  }
}
