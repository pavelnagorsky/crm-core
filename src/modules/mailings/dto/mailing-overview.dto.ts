import { ApiProperty } from '@nestjs/swagger';
import { SmsLengthContextDto } from '../../client-notifications/dto/sms-length-context.dto.js';
import { MailingCoverageDto } from './mailing-coverage.dto.js';
import { MailingDefaultTextsDto } from './mailing-default-texts.dto.js';
import { MailingFilterOptionsDto } from './mailing-filter-options.dto.js';
import { MailingLocationDto } from './mailing-location.dto.js';
import { MailingScenarioDto } from './mailing-scenario.dto.js';
import { MailingSettingsDto } from './mailing-settings.dto.js';
import { MailingWarningDto } from './mailing-warning.dto.js';

export class MailingOverviewDto {
  @ApiProperty({ type: MailingSettingsDto })
  settings: MailingSettingsDto;

  @ApiProperty({ type: [MailingScenarioDto], description: 'Always three: REPEAT, LAPSED, BIRTHDAY' })
  scenarios: MailingScenarioDto[];

  @ApiProperty({ type: [MailingLocationDto], description: 'Active locations of the brand, the oldest first' })
  locations: MailingLocationDto[];

  @ApiProperty({ type: [MailingWarningDto] })
  warnings: MailingWarningDto[];

  @ApiProperty({ type: SmsLengthContextDto, description: 'salon - the brand, longestStaff - across the locations, link - a /r/ sample' })
  lengthContext: SmsLengthContextDto;

  @ApiProperty({ type: MailingDefaultTextsDto })
  defaults: MailingDefaultTextsDto;

  @ApiProperty({ type: MailingCoverageDto })
  coverage: MailingCoverageDto;

  @ApiProperty({ type: MailingFilterOptionsDto })
  filters: MailingFilterOptionsDto;
}
