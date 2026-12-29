import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../../auth/guards/platform-admin.guard.js';
import { PaymentDocumentService } from '../../documents/services/payment-document.service.js';
import { PaymentDocumentLinkDto } from '../../dto/payment-document-link.dto.js';
import { PaymentDocumentParamsDto } from '../../dto/payment-document-params.dto.js';

@ApiTags('Billing administration')
@Controller('admin/billing/payments/:id/documents')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
export class AdminPaymentDocumentsController {
  constructor(private readonly documents: PaymentDocumentService) {}

  @Get(':kind/:subjectId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get a link to a document of a payment',
    description:
      'One of `documents` of the payment. The first opening makes the file, later ones give the same.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentDocumentLinkDto) })
  @ApiNotFoundResponse({ description: 'PAYMENT_DOCUMENT_NOT_FOUND' })
  @ApiBadGatewayResponse({ description: 'PAYMENT_DOCUMENT_UNAVAILABLE' })
  async open(
    @Param() { id, kind, subjectId }: PaymentDocumentParamsDto,
  ): Promise<BaseResponseDto<PaymentDocumentLinkDto>> {
    return BaseResponseDto.success(
      PaymentDocumentLinkDto.of(
        await this.documents.open({ id }, kind, subjectId),
      ),
    );
  }
}
