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
      'Has booking read in the location; otherwise scope is always OWN',
  })
  canChooseScope: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Has location.settings write: gets SMS_SERVICE; otherwise that topic is kept but unused',
  })
  canManageSms: boolean;

  @ApiProperty({ type: Boolean, description: 'The user has an email' })
  emailAvailable: boolean;

  @ApiProperty({
    type: () => StaffNotificationTopicSettingDto,
    isArray: true,
    description: 'All 8 topics in the order of StaffNotificationTopic',
  })
  topics: StaffNotificationTopicSettingDto[];

  static fromView(
    view: StaffNotificationSettingsView,
  ): StaffNotificationSettingsDto {
    return {
      scope: view.scope,
      canChooseScope: view.canChooseScope,
      canManageSms: view.canManageSms,
      emailAvailable: view.emailAvailable,
      topics: view.topics.map(({ topic, inApp, email }) => ({
        topic,
        inApp,
        email,
      })),
    };
  }
}
