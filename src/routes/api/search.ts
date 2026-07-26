// GET /api/search?q= — ports backend/main.py's search (API-04).
// Stays flat (not nested under search/) unlike its $param siblings — it has no dynamic
// path segment, so there's no sub-route to nest it alongside.
import { createFileRoute } from '@tanstack/react-router'
import { searchSymbols } from '@/server/providers/yahooFinance'
import { SymbolSuggestionSchema } from '@/server/schemas'

/**
 * Return ticker/company suggestions for autocomplete.
 *
 * Suggestions are best-effort: if the upstream provider is unavailable, return an empty
 * list rather than failing the request, so typing stays responsive.
 */
export async function getSearch(query: string): Promise<Response> {
  let matches: Awaited<ReturnType<typeof searchSymbols>>
  try {
    matches = await searchSymbols(query)
  } catch (err) {
    console.error('Symbol search failed for query', JSON.stringify(query), err)
    return Response.json([])
  }
  const body = matches.map((match) => SymbolSuggestionSchema.parse(match))
  return Response.json(body)
}

export const Route = createFileRoute('/api/search')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        return getSearch(url.searchParams.get('q') ?? '')
      },
    },
  },
})
