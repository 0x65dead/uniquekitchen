import { z } from 'zod';

import { searchSuggestions } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { apiOk } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Typeahead. Two characters minimum, like the web search entry, so the first
 * keystroke does not cost a round trip.
 *
 * An empty list is the answer for a short or unknown term, and the app shows
 * recent searches rather than a spinner that resolves to nothing.
 */
export async function GET(request: Request) {
  const term = z
    .string()
    .trim()
    .max(120)
    .safeParse(new URL(request.url).searchParams.get('q') ?? '');

  if (!term.success || term.data.length < 2) {
    return apiOk({ suggestions: [] }, 'private, max-age=30');
  }

  const suggestions = await readCatalogue([], () => searchSuggestions(term.data, 8));
  return apiOk({ suggestions }, 'private, max-age=30, stale-while-revalidate=300');
}
