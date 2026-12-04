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

  @ApiProperty({ type: Boolean, description: 'The user has an email' })
  emailAvailable: boolean;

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
      topics: view.topics.map(({ topic, inApp, email }) => ({
        topic,
        inApp,
        email,
      })),
    };
  }
}
