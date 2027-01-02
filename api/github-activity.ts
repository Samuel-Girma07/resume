export const config = {
  runtime: 'edge'
};

const GITHUB_USERNAME = 'Samuel-Girma07';
const CONTRIBUTIONS_URL = `https://github.com/users/${GITHUB_USERNAME}/contributions`;

const ALLOWED_ORIGINS = new Set([
  'https://samuelgirma.pro.et',
  'https://www.samuelgirma.pro.et',
  'https://samuelgirmak.vercel.app',
  'http://localhost:4321',
  'http://localhost:3000',
  'http://127.0.0.1:4321'
]);

const VERCEL_PREVIEW_RE = /^https:\/\/[a-z0-9-]+-samuel-girma07[a-z0-9-]*\.vercel\.app$/i;

function getHeaders(origin: string | null, cacheControl: string): Record<string, string> {
  const allowed =
    origin && (ALLOWED_ORIGINS.has(origin) || VERCEL_PREVIEW_RE.test(origin))
      ? origin
      : 'https://samuelgirmak.vercel.app';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl
  };
}

interface ParsedDay {
  date: string;
  level: number;
  count?: number;
}

function parseContributionsHtml(html: string): { total: number; days: ParsedDay[] } | null {
  const mTot = html.match(/([\d,]+)\s+contributions?\s+in the last year/i);

  // Map GitHub tooltip counts by cell id (e.g. "contribution-day-component-0-21" -> 16)
  const countById = new Map<string, number>();
  const tipRe = /<tool-tip[^>]*\bfor=["']([^"']+)["'][^>]*>([^<]+)<\/tool-tip>/gi;
  let tipMatch: RegExpExecArray | null;
  while ((tipMatch = tipRe.exec(html)) !== null) {
    const forId = tipMatch[1];
    const text = tipMatch[2].trim();
    if (/^No contributions\b/i.test(text)) {
      countById.set(forId, 0);
    } else {
      const num = text.match(/^([\d,]+)\s+contributions?\b/i);
      if (num) countById.set(forId, Number(num[1].replace(/,/g, '')));
    }
  }

  const byDate = new Map<string, ParsedDay>();
  const tagRe = /<[^>]*\bdata-date=["']\d{4}-\d{2}-\d{2}["'][^>]*>/gi;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRe.exec(html)) !== null) {
    const tag = tagMatch[0];
    const date = tag.match(/\bdata-date=["'](\d{4}-\d{2}-\d{2})["']/i);
    const level = tag.match(/\bdata-level=["'](\d+)["']/i);
    if (!date || !level) continue;
    const id = tag.match(/\bid=["']([^"']+)["']/i)?.[1];
    const count = id && countById.has(id) ? countById.get(id) : undefined;
    const clampedLevel = Math.max(0, Math.min(4, Number(level[1])));
    byDate.set(
      date[1],
      count !== undefined
        ? { date: date[1], level: clampedLevel, count }
        : { date: date[1], level: clampedLevel }
    );
  }

  if (byDate.size < 300) return null;

  const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const summed = days.reduce((acc, d) => acc + (d.count ?? 0), 0);
  const total = mTot
    ? Number(mTot[1].replace(/,/g, ''))
    : summed > 0
      ? summed
      : days.filter((d) => d.level > 0).length;

  return { total, days };
}

export default async function handler(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getHeaders(origin, 'no-store') });
  }

  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: getHeaders(origin, 'no-store')
    });
  }

  if (origin && !ALLOWED_ORIGINS.has(origin) && !VERCEL_PREVIEW_RE.test(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: getHeaders(origin, 'no-store')
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const upstream = await fetch(CONTRIBUTIONS_URL, {
      headers: {
        'User-Agent': 'samuel-girma-portfolio-live',
        Accept: 'text/html,application/xhtml+xml'
      },
      signal: controller.signal
    });

    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: `Upstream GitHub error: ${upstream.status}` }), {
        status: 502,
        headers: getHeaders(origin, 'no-store')
      });
    }

    const html = await upstream.text();
    const parsed = parseContributionsHtml(html);
    if (!parsed) {
      return new Response(JSON.stringify({ error: 'Unable to parse GitHub contributions' }), {
        status: 502,
        headers: getHeaders(origin, 'no-store')
      });
    }

    return new Response(
      JSON.stringify({
        username: GITHUB_USERNAME,
        total: parsed.total,
        days: parsed.days,
        updatedAt: new Date().toISOString()
      }),
      {
        status: 200,
        // Browser always revalidates on load/refresh; Vercel Edge caches 60s + 5m SWR
        headers: getHeaders(origin, 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
      }
    );
  } catch {
    return new Response(JSON.stringify({ error: 'GitHub activity temporarily unavailable' }), {
      status: 503,
      headers: getHeaders(origin, 'no-store')
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
