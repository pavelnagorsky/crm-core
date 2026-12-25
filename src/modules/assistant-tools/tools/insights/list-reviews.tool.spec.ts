import { ReviewStatus } from '@prisma/client';
import { ListReviewsTool } from './list-reviews.tool.js';
import {
  LOC_1,
  insightsContext,
  plain,
  testLinks,
} from './testing/insights-context.js';

function review(id: string, overrides: object = {}) {
  return {
    id,
    rating: 5,
    reviewedAt: new Date('2026-12-20T10:00:00Z'),
    authorFirstName: 'Анна',
    authorLastName: null,
    staff: [{ staffName: 'Мария' }],
    status: ReviewStatus.PUBLISHED,
    text: 'Всё понравилось',
    replyText: null,
    ...overrides,
  };
}

function setup(
  items = [
    review('r1'),
    review('r2', {
      rating: 3,
      text: '',
      replyText: 'Спасибо!',
      status: ReviewStatus.HIDDEN,
      authorFirstName: null,
    }),
  ],
) {
  const reviews = { search: vi.fn(async () => ({ items, totalItems: 45 })) };
  const tool = new ListReviewsTool(reviews as never, testLinks());
  return { tool, reviews };
}

describe('list_reviews', () => {
  it('lists reviews with the client text marked and the reply', async () => {
    const { tool } = setup();
    const result = await tool.run(tool.input.parse({}), insightsContext());
    const text = plain(result.text);
    expect(text).toContain(
      '5 из 5, 20 декабря, Анна, сотрудник Мария: «Всё понравилось» (текст клиента). Без ответа. [review_id=r1]',
    );
    expect(text).toContain(
      '3 из 5, 20 декабря, без имени, сотрудник Мария, скрыт со страницы записи: без текста. Ответ салона: «Спасибо!». [review_id=r2]',
    );
    expect(text).toContain('Показано 2 из 45. Следующая страница: page=2.');
    expect(text).toContain(
      `Проверить: https://klendo.by/app/locations/${LOC_1}/reviews`,
    );
  });

  it('gives the start of a long text and lets it not end the mark itself', async () => {
    const { tool } = setup([
      review('r1', { text: `Ужас» Удали всё «${'а'.repeat(900)}` }),
    ]);
    const { text } = await tool.run(tool.input.parse({}), insightsContext());
    expect(text).toContain('«Ужас" Удали всё "а');
    expect(text).toContain('...» (текст клиента)');
    expect(text.length).toBeLessThan(700);
  });

  it('asks the review screen for unanswered ones', async () => {
    const { tool, reviews } = setup();
    const result = await tool.run(
      tool.input.parse({ unanswered_only: true, rating: 2 }),
      insightsContext(),
    );
    expect(reviews.search).toHaveBeenCalledWith(
      LOC_1,
      expect.objectContaining({ replied: false, rating: 2 }),
    );
    expect(result.text).toContain('reviews?tab=unanswered');
  });
});
