// FBE R&P Worker: serves the app (static assets) and relays the Research Navigator's scholarly searches.
// Only /api/* reaches this code (wrangler.jsonc: run_worker_first); everything else is served straight from the
// assets with their _headers, exactly as before.
//
//   /api/openalex/<works|sources>…  → https://api.openalex.org/…            (+ api_key from secret OPENALEX_API_KEY)
//   /api/s2/<graph|recommendations>… → https://api.semanticscholar.org/…    (+ x-api-key from secret S2_API_KEY)
//
// The keys live only in Cloudflare (Settings → Variables and Secrets), never in the browser code. Without a key the
// relay still works, on the providers' free shared allowance. Answers are cached for a day to save allowance.

const UPSTREAMS = {
  openalex: { base: 'https://api.openalex.org', allow: /^\/(works|sources)(\/|$)/ },
  s2: { base: 'https://api.semanticscholar.org', allow: /^\/(graph\/v1\/paper\/search|recommendations\/v1\/papers\/forpaper\/)/ },
}
const CACHE_SECONDS = 86400

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } })
}

// Only the app's own pages may use the relay (stops other sites spending the faculty's allowance).
function sameSite(request, url) {
  const origin = request.headers.get('Origin')
  if (origin) return new URL(origin).host === url.host
  const site = request.headers.get('Sec-Fetch-Site')
  if (site) return site === 'same-origin'
  const ref = request.headers.get('Referer')
  return !!ref && new URL(ref).host === url.host
}

async function relay(request, env, ctx, url) {
  const [, , name, ...rest] = url.pathname.split('/')        // '', 'api', name, …path
  const up = UPSTREAMS[name]
  const path = '/' + rest.join('/')
  if (!up || !up.allow.test(path)) return json(404, { error: 'Not found' })
  if (request.method !== 'GET') return json(405, { error: 'Method not allowed' })
  if (!sameSite(request, url)) return json(403, { error: 'Forbidden' })

  const target = new URL(up.base + path + url.search)
  const cacheKey = new Request(target.toString(), { method: 'GET' })   // key without the secret
  const cache = caches.default
  const hit = await cache.match(cacheKey)
  if (hit) return hit

  const headers = { Accept: 'application/json', 'User-Agent': 'AUST-FBE-Research-Navigator (mailto:nnicolian@aust.edu.lb)' }
  if (name === 'openalex' && env.OPENALEX_API_KEY) target.searchParams.set('api_key', env.OPENALEX_API_KEY)
  if (name === 's2' && env.S2_API_KEY) headers['x-api-key'] = env.S2_API_KEY

  const res = await fetch(target.toString(), { headers })
  const body = await res.text()
  const out = new Response(body, { status: res.status, headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/json' } })
  const retry = res.headers.get('Retry-After')
  if (retry) out.headers.set('Retry-After', retry)
  if (res.ok) {
    out.headers.set('Cache-Control', `public, max-age=${CACHE_SECONDS}`)
    ctx.waitUntil(cache.put(cacheKey, out.clone()))
  } else {
    out.headers.set('Cache-Control', 'no-store')
  }
  return out
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      try { return await relay(request, env, ctx, url) } catch (e) { return json(502, { error: 'Relay error', detail: String(e).slice(0, 200) }) }
    }
    return env.ASSETS.fetch(request)
  },
}
