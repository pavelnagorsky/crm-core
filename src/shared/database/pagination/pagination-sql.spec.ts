import { paginationSql } from './pagination-sql.js';

describe('paginationSql', () => {
  it('limits to the page', () => {
    expect(paginationSql({ page: 3, pageSize: 25 }).values).toEqual([25, 50]);
  });
});
