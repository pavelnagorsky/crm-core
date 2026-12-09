import { OmitType } from '@nestjs/swagger';
import { ClientSearchRequestDto } from '../../dto/client-search-request.dto.js';

/** The filters and order of the client list, without paging. */
export class ClientExportRequestDto extends OmitType(ClientSearchRequestDto, [
  'page',
  'pageSize',
  'phone',
] as const) {}
