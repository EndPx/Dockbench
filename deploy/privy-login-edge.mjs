const canonicalOrigin = 'https://dockbench.endpx.workers.dev'
const loginAliases = new Set(['/register', '/register/', '/signup', '/signup/', '/login/'])
const legacyAuthPaths = new Set(['/api/login', '/api/register', '/api/auth/google/start',
  '/api/auth/supabase/start', '/api/auth/email/start', '/api/auth/email/verify'])
const keyEditPath = /^\/api\/ai\/keys\/[a-f0-9]{48}\/edit$/

export function withPrivyLogin(fallback, assetPaths) {
  const assets = new Set(assetPaths)
  const chatBundleRoots = assetPaths.filter(path => /^\/assets\/mpp-chat\/stellar-chat-[a-f0-9]{7,40}\.js$/.test(path)).map(path => path.slice(0, -3))
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url)
      const read = request.method === 'GET' || request.method === 'HEAD'
      if (url.origin !== canonicalOrigin) return fallback.fetch(request, env, ctx)
      if (legacyAuthPaths.has(url.pathname)) {
        return Response.json({ error: 'Sign in with Privy.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
      }
      if (keyEditPath.test(url.pathname)) {
        if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
        if (request.headers.get('Origin') !== canonicalOrigin) return new Response(null, { status: 403 })
        if (!env.DOCKBENCH_INSTABOX_ORIGIN) return new Response(null, { status: 503 })
        try {
          return await env.DOCKBENCH_INSTABOX_ORIGIN.fetch(new Request(request, { redirect: 'manual' }))
        } catch {
          return new Response(null, { status: 503 })
        }
      }
      if (!read) return fallback.fetch(request, env, ctx)

      if (loginAliases.has(url.pathname)) {
        url.pathname = '/login'
        return new Response(null, { status: 308, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } })
      }

      const page = url.pathname === '/' || url.pathname === '/login'
      const isShell = page || url.pathname === '/dashboard' || url.pathname.startsWith('/dashboard/')
      const isFrontendAsset = url.pathname.startsWith('/assets/') ||
        url.pathname.startsWith('/app-templates/') || url.pathname === '/dockbench-favicon.png'
      if (env.DOCKBENCH_FRONTEND && !url.searchParams.has('review') && (isShell || isFrontendAsset)) {
        const assetURL = new URL(url)
        if (isShell) {
          assetURL.pathname = '/index.html'
          assetURL.search = ''
        }
        try {
          const frontend = await env.DOCKBENCH_FRONTEND.fetch(new Request(assetURL, { method: request.method }))
          if (frontend.ok) {
            if (!isShell) return frontend
            const headers = new Headers(frontend.headers)
            headers.set('Cache-Control', 'no-store')
            return new Response(frontend.body, { status: frontend.status, headers })
          }
        } catch {
          // Keep the previous release as a fallback when the frontend service is unavailable.
        }
      }
      const chatChunk = chatBundleRoots.some(root => url.pathname.startsWith(root + '-') &&
        /^[A-Za-z0-9_-]+\.(?:js|css|wasm|png|svg|woff2)$/.test(url.pathname.slice(root.length + 1)))
      if ((!page && !assets.has(url.pathname) && !chatChunk) || !env.DOCKBENCH_INSTABOX_ORIGIN) {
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
