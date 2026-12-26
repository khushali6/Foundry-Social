import { describe, expect, it } from 'vitest';
import { SearchService, keywords, type SearchResult } from '../src/tools/search.js';
import { OvelleError } from '../src/errors.js';

type E = { id: string; label: string; run: (q: string, max: number) => Promise<SearchResult[] | null> };
const svc = (engines: E[], provider = 'duckduckgo') => {
  const s = new SearchService({ get: () => ({ searchProvider: provider, searchBaseUrl: null }) } as never, { brave: () => null, tavily: () => null, allowPrivateNetworks: false });
  (s as unknown as { engines: () => E[] }).engines = () => engines; return s;
};
const hit = (id: string): SearchResult[] => [{ title: `${id} result`, url: `https://${id}.example/a`, snippet: 's' }];

describe('search fallback chain', () => {
  it('a rate-limited engine is skipped and the next one answers; the limited one rests for later calls', async () => {
    const calls: string[] = [];
    const s = svc([
      { id: 'duckduckgo', label: 'DuckDuckGo', run: async () => { calls.push('ddg'); throw new OvelleError('rate_limit', 'DuckDuckGo is rate-limiting this client', { retryAfterMs: 60_000 }); } },
      { id: 'wikipedia', label: 'Wikipedia', run: async () => { calls.push('wiki'); return hit('wiki'); } },
    ]);
    expect(await s.search('cold brew tea')).toEqual(hit('wiki')); expect(s.lastEngine).toBe('wikipedia');
    await s.search('second query'); expect(calls).toEqual(['ddg', 'wiki', 'wiki']); // DuckDuckGo is not asked again while it rests
  });

  it('an empty answer moves on to the next engine; all empty is an honest empty result', async () => {
    const s = svc([{ id: 'a', label: 'A', run: async () => [] }, { id: 'b', label: 'B', run: async () => hit('b') }]);
    expect(await s.search('q')).toEqual(hit('b'));
    expect(await svc([{ id: 'a', label: 'A', run: async () => [] }]).search('q')).toEqual([]);
  });

  it('when every engine fails it says so and how to fix it, and invents nothing', async () => {
    const s = svc([{ id: 'a', label: 'A', run: async () => { throw new OvelleError('rate_limit', 'limited'); } }, { id: 'b', label: 'B', run: async () => { throw new Error('ENOTFOUND'); } }]);
    await expect(s.search('q')).rejects.toMatchObject({ kind: 'rate_limit', message: expect.stringMatching(/Every search engine failed.*A: limited.*B: ENOTFOUND.*Brave or Tavily key/) });
  });

  it('the chosen provider leads; the free engines are always behind it', () => {
    const s = new SearchService({ get: () => ({ searchProvider: 'searxng', searchBaseUrl: 'http://127.0.0.1:8888' }) } as never, { brave: () => 'k', tavily: () => null, allowPrivateNetworks: false });
    expect(s.engines().map((e) => e.id)).toEqual(['searxng', 'brave', 'duckduckgo', 'duckduckgo_lite', 'wikipedia', 'reddit']);
  });

  it('keyword queries drop filler words for engines that match every word', () => {
    expect(keywords('Sparkling cold-brew tea cans Lumen Leaf zero-sugar afternoon reddit what people say', 4)).toBe('sparkling cold-brew tea cans');
  });
});
