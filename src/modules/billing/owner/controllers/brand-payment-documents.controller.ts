import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { PaymentDocumentService } from '../../documents/services/payment-document.service.js';
import { BrandPaymentDocumentParamsDto } from '../../dto/brand-payment-document-params.dto.js';
import { PaymentDocumentLinkDto } from '../../dto/payment-document-link.dto.js';

@ApiTags('Subscription')
@Controller('brands/:brandId/subscription/payments/:id/documents')
@Auth()
export class BrandPaymentDocumentsController {
  constructor(private readonly documents: PaymentDocumentService) {}

  @Get(':kind/:subjectId')
  @Header('Cache-Control', 'no-store')
  @Permissions(Read(Claim.BILLING))
  @ApiOperation({
    summary: 'Get a link to a document of a payment',
    description:
      'One of `documents` of the payment. The first opening makes the file, later ones give the same.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentDocumentLinkDto) })
  @ApiNotFoundResponse({ description: 'PAYMENT_DOCUMENT_NOT_FOUND' })
  @ApiBadGatewayResponse({ description: 'PAYMENT_DOCUMENT_UNAVAILABLE' })
  async open(
    @Param() { brandId, id, kind, subjectId }: BrandPaymentDocumentParamsDto,
  ): Promise<BaseResponseDto<PaymentDocumentLinkDto>> {
    return BaseResponseDto.success(
      PaymentDocumentLinkDto.of(
        await this.documents.open({ id, brandId }, kind, subjectId),
      ),
    );
  }
}
