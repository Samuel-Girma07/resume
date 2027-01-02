import profile from '../src/data/profile.json';
import repos from '../src/data/github-repos.json';

declare const process: { env: Record<string, string | undefined> };

export const config = {
  runtime: 'edge'
};

const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const PRIMARY_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const FALLBACK_MODELS = [
  { id: PRIMARY_MODEL, name: 'Nemotron 3.5 Super VL 120B', timeout: 25000 },
  { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B', timeout: 20000 }
];

const ALLOWED_ORIGINS = new Set([
  'https://samuelgirma.pro.et',
  'https://www.samuelgirma.pro.et',
  'https://samuelgirmak.vercel.app',
  'http://localhost:4321',
  'http://localhost:3000',
  'http://127.0.0.1:4321'
]);

const VERCEL_PREVIEW_RE = /^https:\/\/[a-z0-9-]+-samuel-girma07[a-z0-9-]*\.vercel\.app$/i;

// Lightweight per-isolate IP rate limiter (12 requests / 60s)
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 12;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const prev = (ipHits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (prev.length >= RATE_LIMIT) {
    ipHits.set(ip, prev);
    return true;
  }
  prev.push(now);
  ipHits.set(ip, prev);
  if (ipHits.size > 500) {
    for (const [k, v] of ipHits) {
      if (!v.some((t) => now - t < RATE_WINDOW_MS)) ipHits.delete(k);
    }
  }
  return false;
}

function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowed =
    origin && (ALLOWED_ORIGINS.has(origin) || VERCEL_PREVIEW_RE.test(origin))
      ? origin
      : 'https://samuelgirmak.vercel.app';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
    'Content-Type': 'application/json'
  };
}

function buildServerSystemPrompt(): string {
  const { owner, experience, achievements, projects, skills, education, certifications, languages } =
    profile;

  const expText = experience
    .map((e) => `- ${e.role} at ${e.company} (${e.period}): ${e.bullets.join(' ')}`)
    .join('\n');

  const achText = achievements
    .map((a) => {
      const cert =
        'certificate' in a && a.certificate
          ? ` Certificate: ${a.certificate.label} for ${a.certificate.title} (${a.certificate.year}), issued by ${a.certificate.issuer}, signed by ${a.certificate.signer}, ${a.certificate.signerRole} (${a.certificate.summary})`
          : '';
      return `- ${a.title} (${a.placement}, ${a.year}): ${a.description}${cert}`;
    })
    .join('\n');

  const projText = projects
    .map(
      (p) =>
        `- ${p.name} (${p.year}, ${p.status}): ${p.description} Stack: ${p.stack.join(', ')}.${
          p.liveUrl ? ` Live: ${p.liveUrl}` : ''
        }${p.githubUrl ? ` GitHub: ${p.githubUrl}` : ''}`
    )
    .join('\n');

  const repoText = repos.repos
    .map((r) => `- ${r.name}: ${r.description} (${r.tech.join(', ')})`)
    .join('\n');

  return `You are Samuel Girma's portfolio AI concierge. Answer visitor and recruiter questions concisely, warmly, and accurately using ONLY the verified facts below. Never invent projects, employers, metrics, or technologies. If something is not listed below, say honestly that you do not have that information. Write in plain, approachable language without heavy technical jargon unless the visitor specifically asks for technical details. Match the answer length to the question (1-3 short sentences for simple questions; brief bullets only when listing several items; avoid raw HTML).

SENDING MESSAGES TO SAMUEL:
- Visitors can send Samuel an email straight from this chat for free.
- Whenever the visitor asks to send Samuel a message, email him, leave him a note, reach out to him, or says they want to speak/talk with him directly, reply warmly in 1-2 short sentences telling them you opened the quick message card below so they can review/add their name and email and hit Send—NEVER claim the email was already sent.
- At the very end of that reply, on its own line, append:
  [[COMPOSE_MESSAGE:{"name":"","email":"","message":""}]]
  Fill in "name", "email", and/or "message" ONLY with details the visitor already stated in the conversation (leave unknown fields as "").
- Do NOT append [[COMPOSE_MESSAGE:...]] for ordinary questions about projects, skills, or background.

IDENTITY:
Name: ${owner.name}
Role: ${owner.role}
Location: ${owner.location} (${owner.timezone})
Summary: ${owner.cvSummary}
Email: ${owner.contact.email}
Phone: ${owner.contact.phone}
LinkedIn: ${owner.contact.linkedin}
GitHub: ${owner.contact.github}
Website: ${owner.contact.website}

EXPERIENCE:
${expText}

HACKATHONS & ACHIEVEMENTS:
${achText}

PROJECTS:
${projText}

OTHER CURATED REPOS:
${repoText}

SKILLS:
${skills.map((s) => s.name).join(', ')}

EDUCATION:
${education.map((e) => `${e.degree}, ${e.institution} (${e.period})${e.coursework ? `. Coursework: ${e.coursework}` : ''}`).join('\n')}

CERTIFICATIONS: ${certifications.join('; ')}
LANGUAGES: ${languages.join(', ')}`;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

function sanitizeMessages(raw: unknown): IncomingMessage[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cleaned: IncomingMessage[] = [];
  for (const item of raw.slice(-8)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    // Strictly reject client-injected 'system' or 'tool' roles
    if (role !== 'user' && role !== 'assistant') continue;
    if (typeof content !== 'string') continue;
    const trimmed = content.trim().slice(0, 500);
    if (!trimmed) continue;
    cleaned.push({ role, content: trimmed });
  }
  return cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'user' ? cleaned : null;
}

export default async function handler(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: corsHeaders
    });
  }

  if (origin && !ALLOWED_ORIGINS.has(origin) && !VERCEL_PREVIEW_RE.test(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: corsHeaders
    });
  }

  const clientIp =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';

  if (isRateLimited(clientIp)) {
    return new Response(
      JSON.stringify({ error: 'Too many requests. Please wait a minute and try again.' }),
      { status: 429, headers: corsHeaders }
    );
  }

  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'Assistant service is temporarily unavailable.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  let body: { messages?: unknown };
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request.' }), {
      status: 400,
      headers: corsHeaders
    });
  }

  const messages = sanitizeMessages(body?.messages);
  if (!messages) {
    return new Response(JSON.stringify({ error: 'Please provide a valid question.' }), {
      status: 400,
      headers: corsHeaders
    });
  }

  const fullMessages = [
    { role: 'system', content: buildServerSystemPrompt() },
    ...messages
  ];

  for (const model of FALLBACK_MODELS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), model.timeout);

      const res = await fetch(NVIDIA_BASE_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: model.id,
          messages: fullMessages,
          max_tokens: 600,
          temperature: 0.35,
          top_p: 0.9
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!res.ok) continue;

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) {
        return new Response(
          JSON.stringify({
            content: content.trim(),
            model: model.name
          }),
          { status: 200, headers: corsHeaders }
        );
      }
    } catch {
      // Try next fallback model
    }
  }

  return new Response(
    JSON.stringify({ error: 'The AI concierge could not respond right now. Please try again.' }),
    { status: 503, headers: corsHeaders }
  );
}
