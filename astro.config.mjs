import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

/**
 * Dev-only Vite middleware that executes Vercel Edge handlers (`api/chat.ts`)
 * during `astro dev` so the real AI concierge works locally when NVIDIA_API_KEY is set.
 * Never runs during `astro build`, keeping the static Vercel deployment untouched.
 */
function localApiDevMiddleware() {
  return {
    name: 'local-vercel-api-dev',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req, res) => {
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const rawBody = Buffer.concat(chunks).toString('utf8');
          const host = req.headers.host || '127.0.0.1:4321';
          const url = `http://${host}${req.originalUrl || '/api/chat'}`;
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === 'string') headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(', '));
          }
          const method = req.method || 'GET';
          const webReq = new Request(url, {
            method,
            headers,
            body: !['GET', 'HEAD', 'OPTIONS'].includes(method) ? rawBody : undefined
          });
          const mod = await server.ssrLoadModule('/api/chat.ts');
          const webRes = await mod.default(webReq);
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(await webRes.text());
        } catch (err) {
          console.error('[local-api-dev] /api/chat error:', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Local API handler error' }));
        }
      });
    }
  };
}

export default defineConfig({
  site: 'https://samuelgirmak.vercel.app',
  output: 'static',
  build: {
    format: 'file'
  },
  vite: {
    plugins: [tailwindcss(), localApiDevMiddleware()]
  }
});
