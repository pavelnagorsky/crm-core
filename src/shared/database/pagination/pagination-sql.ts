import { Prisma } from '@prisma/client';
import { PaginationRequestDto } from '../../dto/pagination-request.dto.js';

export function paginationSql(
  page: Pick<PaginationRequestDto, 'page' | 'pageSize'>,
): Prisma.Sql {
  return Prisma.sql`LIMIT ${page.pageSize} OFFSET ${(page.page - 1) * page.pageSize}`;
}
