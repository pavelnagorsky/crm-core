import { Body, Controller, Header, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { CreateFeedbackDto } from '../dto/create-feedback.dto.js';
import { RequestIntakeService } from '../services/request-intake.service.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';

@ApiTags('Feedback')
@Controller('public/feedback')
export class PublicFeedbackController {
  constructor(private readonly intake: RequestIntakeService) {}

  @StrictRateLimit()
  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Submit a form of the marketing site',
    description:
      'No registration needed. A name and at least one contact are required.',
  })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @ApiBadRequestResponse({
    description:
      'Invalid form, or PLATFORM_REQUEST_CONTACT_REQUIRED: no phone and no email',
  })
  async create(
    @Body() dto: CreateFeedbackDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    return BaseResponseDto.success({
      id: await this.intake.createSiteRequest(dto),
    });
  }
}
