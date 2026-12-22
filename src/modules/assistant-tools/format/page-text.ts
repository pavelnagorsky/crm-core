/** The footer of a list page: «Показано 20 из 134. Следующая страница: page=2.» */
export function pageText(page: number, shown: number, total: number): string {
  if (total === 0) return 'Ничего не нашлось.';
  const from = (page - 1) * 20;
  const head = `Показано ${shown} из ${total}.`;
  return from + shown < total
    ? `${head} Следующая страница: page=${page + 1}.`
    : head;
}
