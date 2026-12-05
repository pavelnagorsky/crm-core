import { ApiProperty } from '@nestjs/swagger';
import { SmsMessageDto } from '../../client-notifications/dto/sms-message.dto.js';
import { CertificateSendResult } from '../../client-notifications/loyalty/interfaces/certificate-send-result.interface.js';

export class SendCertificateResultDto {
  @ApiProperty({ type: () => SmsMessageDto, nullable: true, description: 'The queued SMS; null without a phone.' })
  sms: SmsMessageDto | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'The queued email; null without an address.' })
  emailId: string | null;

  static fromResult(this: void, result: CertificateSendResult): SendCertificateResultDto {
    return {
      sms: result.sms ? SmsMessageDto.fromEntity(result.sms) : null,
      emailId: result.emailId,
    };
  }
}
