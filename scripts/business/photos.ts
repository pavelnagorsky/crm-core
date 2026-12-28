import { mkdirSync, writeFileSync } from 'node:fs';
import { pause } from './lib/pause.js';

const SEARCH = 'https://api.openverse.org/v1/images/';
const HEADERS = { 'User-Agent': 'photo-fetch/1.0' };
const CANDIDATES = 5;

/** Free photos (CC0) by English words, to choose from with the eyes. One request at a time: the service is free. */
export async function findPhotos(folder: URL, queries: string[]): Promise<void> {
  mkdirSync(folder, { recursive: true });
  for (const query of queries) {
    const search = new URLSearchParams({ q: query, license: 'cc0,pdm', source: 'stocksnap,rawpixel', page_size: String(CANDIDATES) });
    const ask = () => fetch(`${SEARCH}?${search}`, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
    let response = await ask();
    if (response.status === 429) {
      const wait = Number(response.headers.get('retry-after') ?? 60);
      if (wait > 90) throw new Error(`Лимит поиска фото, продолжить через ${Math.ceil(wait / 60)} мин`);
      await pause(wait * 1000);
      response = await ask();
    }
    if (!response.ok) throw new Error(`Поиск фото: ${response.status}`);
    const { results } = (await response.json()) as { results: { url: string; title: string }[] };
    for (const [index, { url, title }] of results.entries()) {
      const name = `${query.replaceAll(/\W+/g, '-')}-${index}.jpg`;
      const photo = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!photo?.ok || !photo.headers.get('content-type')?.startsWith('image/')) continue;
      writeFileSync(new URL(name, folder), new Uint8Array(await photo.arrayBuffer()));
      console.log(`${name}: ${title}`);
    }
    if (!results.length) console.log(`${query}: ничего нет`);
    await pause(3500);
  }
}
