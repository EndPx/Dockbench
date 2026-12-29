const canonicalOrigin = 'https://dockbench.endpx.workers.dev'
const loginAliases = new Set(['/register', '/register/', '/signup', '/signup/', '/login/'])

export function withPrivyLogin(fallback, assetPaths) {
  const assets = new Set(assetPaths)
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url)
      const read = request.method === 'GET' || request.method === 'HEAD'
      if (!read || url.origin !== canonicalOrigin) return fallback.fetch(request, env, ctx)

      if (loginAliases.has(url.pathname)) {
        url.pathname = '/login'
        return new Response(null, { status: 308, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } })
      }

      const page = url.pathname === '/' || url.pathname === '/login'
      if ((!page && !assets.has(url.pathname)) || !env.DOCKBENCH_INSTABOX_ORIGIN) {
        return fallback.fetch(request, env, ctx)
      }
      if (page) url.pathname = '/dashboard'
      const headers = new Headers(request.headers)
      headers.delete('Authorization')
      headers.delete('Cookie')
      try {
        const result = await env.DOCKBENCH_INSTABOX_ORIGIN.fetch(new Request(url, {
          method: request.method,
          headers,
          redirect: 'manual',
        }))
        if (result.ok) return result
      } catch {
        // Preserve the previous sign-in response if the origin is unavailable.
      }
      return fallback.fetch(request, env, ctx)
    },
  }
}
