/**
 * Portfolio AI Concierge helpers:
 * 1. Action-tag parser for LLM-triggered [[COMPOSE_MESSAGE:{...}]]
 * 2. Client-side message-intent & draft extractor (works offline & online)
 * 3. Profile-driven offline/fallback answering engine (never repeats one static canned line)
 * 4. Interactive in-chat email composer posting to Samuel's free Google Apps Script mailer
 */

import profile from '../data/profile.json';

export interface ComposeDraft {
  name?: string;
  email?: string;
  message?: string;
}

export interface ParsedReply {
  text: string;
  composeDraft: ComposeDraft | null;
}

const ACTION_TAG_RE = /\[\[COMPOSE_MESSAGE(?::(\{[\s\S]*?\}))?\]\]/i;

const MESSAGE_INTENT_RE =
  /\b(send(?:\s+(?:samuel|him|a|me))?\s+(?:a\s+)?(?:message|msg|email|mail|note)|(?:send|ask|tell|have)\s+(?:samuel|him)\s+to\s+(?:contact|email|mail|reach|message|call)\b|message\s+(?:samuel|him)|email\s+(?:samuel|him)|tell\s+(?:samuel|him)\b|let\s+(?:samuel|him)\s+know|pass\s+(?:a\s+)?(?:message|note)|leave\s+(?:samuel|him)\s+(?:a\s+)?(?:message|note)|want\s+to\s+(?:speak|talk|chat|connect|reach\s+out)\s+(?:to|with)\s+(?:samuel|him)|get\s+in\s+touch\s+with\s+(?:samuel|him)|contact\s+(?:samuel|him)|reach\s+out\s+to\s+(?:samuel|him))\b/i;

const NON_NAME_WORDS = new Set([
  'send',
  'tell',
  'ask',
  'want',
  'looking',
  'here',
  'interested',
  'writing',
  'reaching',
  'trying',
  'hoping',
  'calling',
  'contacting',
  'not',
  'just',
  'going',
  'able',
  'a',
  'an',
  'the',
  'in',
  'from',
  'at',
  'on',
  'to',
  'for',
  'with'
]);

const titleCaseName = (raw: string) =>
  raw
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

/**
 * Validates JSON/text responses from contact mailers (FormSubmit.co AJAX / Apps Script),
 * rejecting HTTP 200 error payloads (including FormSubmit's string `"false"`) or HTML redirects.
 */
export async function assertContactResponseOk(res: Response): Promise<void> {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const raw = (await res.text()).trim();
  if (!raw) return;
  if (ct.includes('text/html') || /^<!doctype html|^<html/i.test(raw)) {
    throw new Error('Unexpected HTML response from mailer');
  }
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const status = typeof data.status === 'string' ? data.status.toLowerCase() : '';
    const result = typeof data.result === 'string' ? data.result.toLowerCase() : '';
    const successStr = typeof data.success === 'string' ? data.success.toLowerCase() : '';
    if (
      status === 'error' ||
      status === 'fail' ||
      status === 'failed' ||
      result === 'error' ||
      result === 'fail' ||
      data.ok === false ||
      data.success === false ||
      successStr === 'false' ||
      Boolean(data.error)
    ) {
      throw new Error(typeof data.message === 'string' ? data.message : 'Mailer reported error');
    }
  } catch (err) {
    if (err instanceof SyntaxError) return;
    throw err;
  }
}

export async function sendPortfolioEmail(params: {
  endpoint: string;
  accessKey?: string;
  name: string;
  email: string;
  message: string;
  source: string;
}): Promise<void> {
  const { endpoint, accessKey, name, email, message, source } = params;
  const isWeb3Forms = /api\.web3forms\.com/i.test(endpoint);

  if (isWeb3Forms) {
    // Use native FormData + CORS-safelisted Accept header (no OPTIONS preflight, no botcheck false-positive)
    const fd = new FormData();
    fd.append('access_key', accessKey || '');
    fd.append('name', name);
    fd.append('email', email);
    fd.append('message', message);
    fd.append('replyto', email);
    fd.append('subject', `Portfolio message from ${name}`);
    fd.append('from_name', 'Samuel Girma Portfolio');
    fd.append('source', source);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: fd
    });
    await assertContactResponseOk(res);
    return;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    body: JSON.stringify({
      name,
      email,
      message,
      timestamp: new Date().toISOString(),
      source
    })
  });
  await assertContactResponseOk(res);
}

export function parseAssistantAction(raw: string): ParsedReply {
  const match = raw.match(ACTION_TAG_RE);
  if (!match) {
    return { text: raw.trim(), composeDraft: null };
  }

  let draft: ComposeDraft = {};
  if (match[1]) {
    try {
      const parsed = JSON.parse(match[1]) as Record<string, unknown>;
      if (typeof parsed.name === 'string' && parsed.name.trim()) draft.name = parsed.name.trim().slice(0, 80);
      if (typeof parsed.email === 'string' && parsed.email.trim()) draft.email = parsed.email.trim().slice(0, 120);
      if (typeof parsed.message === 'string' && parsed.message.trim()) draft.message = parsed.message.trim().slice(0, 1000);
    } catch {
      /* ignore malformed JSON inside action tag */
    }
  }

  const cleaned = raw.replace(ACTION_TAG_RE, '').trim();
  return {
    text: cleaned || "Sure — fill in your details below and hit Send, and it'll go straight to Samuel's inbox.",
    composeDraft: draft
  };
}

export function extractDraftFromUserText(text: string): ComposeDraft {
  const draft: ComposeDraft = {};

  const emailMatch = text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  if (emailMatch) draft.email = emailMatch[0];

  const nameMatch = text.match(
    /(?:\bmy name is|\bi['’]?m|\bi am|\bthis is|\bfrom)\s+([a-z][a-z'-]{1,24}(?:\s+[a-z][a-z'-]{1,24})?)/i
  );
  if (nameMatch) {
    const tokens = nameMatch[1].trim().split(/\s+/);
    if (tokens.length > 0 && !NON_NAME_WORDS.has(tokens[0].toLowerCase())) {
      const kept =
        tokens.length > 1 && !NON_NAME_WORDS.has(tokens[1].toLowerCase())
          ? `${tokens[0]} ${tokens[1]}`
          : tokens[0];
      draft.name = titleCaseName(kept);
    }
  }

  // Extract explicit message content after "saying", "that", ":", or "i want to..."
  const colonSplit = text.match(/(?:message|email|note|samuel|him)[^:]*:\s*(.+)$/i);
  const sayingSplit = text.match(/\b(?:saying|that)\s+(.+)$/i);
  const wantSplit = text.match(/\b(i(?:'d|\s+would)?\s+(?:like|want)\s+to\s+.+)$/i);

  const rawMsg = colonSplit?.[1] || sayingSplit?.[1] || wantSplit?.[1] || '';
  if (rawMsg) {
    let cleaned = rawMsg.trim();
    if (draft.email) cleaned = cleaned.replace(draft.email, '').replace(/\(\s*\)/g, '').trim();
    if (cleaned.length >= 6) {
      draft.message = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
  } else if (draft.email && /\b(contact|reach|email|call|get in touch)\b/i.test(text)) {
    draft.message = `Please contact me at ${draft.email}.`;
  }

  return draft;
}

export function detectUserMessageIntent(text: string): ComposeDraft | null {
  if (!MESSAGE_INTENT_RE.test(text)) return null;
  return extractDraftFromUserText(text);
}

export function mergeDrafts(a: ComposeDraft | null, b: ComposeDraft | null): ComposeDraft | null {
  if (!a && !b) return null;
  return {
    name: a?.name || b?.name || '',
    email: a?.email || b?.email || '',
    message: a?.message || b?.message || ''
  };
}

/**
 * Profile-driven fallback answering engine when the live Edge LLM cannot be reached.
 * Produces specific, varied, grounded responses instead of repeating one static sentence.
 */
export function buildLocalFallbackReply(
  question: string,
  priorRepliesCount = 0
): ParsedReply {
  const q = question.trim();
  const low = q.toLowerCase();
  const { owner, experience, achievements, projects, skills, education, certifications, languages } =
    profile;

  // 1. Direct message / email intent -> open inline free email composer
  const msgDraft = detectUserMessageIntent(q);
  if (msgDraft) {
    return {
      text: "I can send that straight to Samuel's email inbox right now. Fill in (or tweak) the fields below and click Send to Samuel.",
      composeDraft: msgDraft
    };
  }

  // 2. Greetings / small talk
  if (/^(hi|hello|hey|yo|good\s+(morning|afternoon|evening)|greetings|who are you|what can you do)[\s!?.]*$/i.test(q)) {
    return {
      text: `Hi! I'm Samuel Girma's portfolio assistant. Ask me about his work at Vintage Technologies, projects like Seizure Safety System, Emebet Academy, Hiring Intake, or HUKM, his tech stack—or tell me if you'd like to send him a message directly.`,
      composeDraft: null
    };
  }

  // 3. Specific projects
  if (/seizure|epilep|armband|tinyml|bystander|mpu6050|esp32|esp8266|final[- ]year/.test(low)) {
    return {
      text: "Samuel's final-year project is the Seizure Safety System—an offline-first wearable armband (ESP8266/ESP32 + MPU6050) and Amharic care app for Ethiopia. Beyond detection, it adds pre-seizure warnings, Amharic Bystander Mode voice guidance, recovery & wandering alerts, and PDF/CSV doctor reports.",
      composeDraft: null
    };
  }
  if (/emebet|rbac|lms|hls|video|override/.test(low)) {
    return {
      text: "At Vintage Technologies PLC, Samuel builds 5-role workflows for Emebet Academy—including Recharts analytics, real-time Socket.IO alerts, protected AES-128 HLS video & PDF viewers, and NestJS/PostgreSQL/Redis account-level RBAC overrides with 4-way diffing.",
      composeDraft: null
    };
  }
  if (/intake|hiring|rabbitmq|ollama|onnx|ranking|formula/.test(low)) {
    return {
      text: "Samuel co-built the Enterprise Hiring Intake System (NestJS 11, PostgreSQL/pgvector, RabbitMQ, Ollama/ONNX). He owned Track C (133 commits): the deterministic state machine, hybrid 75/25 Formula v2.0 ranking, multi-tenant /v1 API, and 119 Vitest test files.",
      composeDraft: null
    };
  }
  if (/hukm|law|criminal|rag|proclamation/.test(low)) {
    return {
      text: "HUKM (https://hukm-et.vercel.app/) is a bilingual (EN · አማ) RAG legal analysis engine for the Ethiopian Criminal Code (Proc. 414/2004) built with Next.js 14, Supabase pgvector, Redis rate limiting, and 7-step cited NVIDIA NIM reasoning.",
      composeDraft: null
    };
  }
  if (/alx|hack|inclusive|access|shadow|wcag|playwright|award|win|top 3/.test(low)) {
    return {
      text: "Samuel placed Top 3 at the 2026 ALX Accessibility Hackathon with Team Pixel. They built Inclusive Access (https://inclusive-access.onrender.com/site/), a 2-line Shadow DOM plugin supporting 6 Ethiopian languages, voice I/O, WCAG 2.2 AA compliance, and 150+ Playwright tests.",
      composeDraft: null
    };
  }
  if (/study\s*lens|studylens|fsrs|flashcard|spaced/.test(low)) {
    return {
      text: "StudyLens (https://study-lens-blue.vercel.app/) is a full-stack learning workspace built with Next.js 15, PostgreSQL, Prisma, ts-fsrs spaced-repetition scheduling, Zustand, TanStack Query, and Recharts analytics.",
      composeDraft: null
    };
  }
  if (/cv\s*builder|ats|pdfkit|cover\s*letter/.test(low)) {
    return {
      text: "CV Builder Platform (https://cv-builder-platform.onrender.com) is an API-first Node.js, Express, PostgreSQL, and PDFKit app with resume parsing, AI ATS match scoring, tailored cover letters, and multi-template PDF export.",
      composeDraft: null
    };
  }
  if (/techshop|ecommerce|e-commerce|php|mysql/.test(low)) {
    return {
      text: "TechShop Ethiopia (https://techshopethiopia.page.gd) is a PHP and MySQL electronics storefront with inventory CRUD admin controls, cart, authentication, and parameterized queries.",
      composeDraft: null
    };
  }
  if (/qa|quick delivery|logistics|manual test/.test(low)) {
    const qa = achievements.find((a) => a.id === 'quick-delivery-qa');
    return {
      text: qa?.description || "Samuel ran confidential pre-release manual QA across the Quick Delivery logistics suite at Vintage Technologies PLC.",
      composeDraft: null
    };
  }
  if (/huawei|network|cert|cra/.test(low)) {
    return {
      text: `Certifications & training: ${certifications.join('; ')} — covering routing, switching, TCP/IP architecture, and enterprise network fundamentals.`,
      composeDraft: null
    };
  }

  // 4. Broad portfolio sections
  if (/project|built|portfolio|work\s+on|shipped/.test(low)) {
    const featuredNames = projects
      .filter((p) => p.featured)
      .map((p) => `${p.name} (${p.status})`)
      .join(', ');
    return {
      text: `Samuel's featured projects are ${featuredNames} — plus StudyLens, Inclusive Access (Top 3 ALX Hackathon), and TechShop Ethiopia. Ask about any of them for details.`,
      composeDraft: null
    };
  }
  if (/experience|intern|vintage|job|company|freelance|career/.test(low)) {
    const lines = experience.map((e) => `${e.role} at ${e.company} (${e.period})`).join('; ');
    return {
      text: `Samuel's experience includes: ${lines}. At Vintage Technologies, he works across Emebet Academy (Next.js/NestJS/RBAC) and Quick Delivery pre-release QA.`,
      composeDraft: null
    };
  }
  if (/skill|stack|tech|framework|tool|react|next|nest|typescript|python|postgres|redis|docker/.test(low)) {
    const topSkills = skills.slice(0, 14).map((s) => s.name).join(', ');
    return {
      text: `Samuel's core stack covers ${topSkills}, plus Playwright E2E testing, WCAG 2.2 AA accessibility, Python, Docker, and Figma.`,
      composeDraft: null
    };
  }
  if (/education|school|college|university|degree|study|graduat|act|falcon/.test(low)) {
    const act = education[0];
    return {
      text: `Samuel is pursuing a ${act.degree} at ${act.institution} (${act.period}), with coursework in ${act.coursework}. He graduated from Falcon Academy in 2022.`,
      composeDraft: null
    };
  }
  if (/language|amharic|english|arabic|speak/.test(low)) {
    return {
      text: `Samuel speaks ${languages.join(', ')}.`,
      composeDraft: null
    };
  }
  if (/cv|resume|download|pdf/.test(low)) {
    return {
      text: `You can preview Samuel's print-ready CV by hovering the Resume button in the hero (or visiting /cv), and download the PDF directly from the Resume button or the Download CV shortcut above.`,
      composeDraft: null
    };
  }
  if (/contact|email|phone|linkedin|github|reach|hire|location|where|addis|available/.test(low)) {
    return {
      text: `Samuel is based in ${owner.location} (${owner.timezone}). Reach him at ${owner.contact.email}, ${owner.contact.phone}, or ${owner.contact.linkedin} — or just say "send Samuel a message" and I can email him for you right here.`,
      composeDraft: null
    };
  }

  // 5. Honest, contextual fallback that acknowledges the user's question (never repeats the same bio loop)
  if (priorRepliesCount > 0) {
    return {
      text: `I don't have a specific note on "${q.slice(0, 60)}" in my offline portfolio data. If you'd like to ask Samuel directly, I can send him an email right here—just say "send Samuel a message", or ask about his projects, stack, experience, or education.`,
      composeDraft: null
    };
  }

  return {
    text: `I'm running in offline summary mode right now and don't have exact details for "${q.slice(0, 60)}". Try asking about Samuel's projects (Seizure Safety System, Emebet Academy, Hiring Intake, HUKM), tech stack, experience, or education—or say "send Samuel a message" to email him directly.`,
    composeDraft: null
  };
}

/**
 * Renders an interactive, XSS-safe inline email composer card directly inside the AI chat.
 * Posts to Samuel's existing FREE Google Apps Script contact endpoint.
 */
export function createInChatComposer(options: {
  draft: ComposeDraft;
  endpoint: string;
  accessKey?: string;
  fallbackEmail: string;
  onSent: (summary: string) => void;
  onCancel?: () => void;
}): HTMLElement {
  const { draft, endpoint, accessKey, fallbackEmail, onSent, onCancel } = options;

  const card = document.createElement('div');
  card.className =
    'mac-sheet-in mr-auto w-full max-w-[96%] rounded-[12px] border border-white/14 bg-[#15161a] p-3.5 text-xs text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] space-y-2.5';
  card.setAttribute('data-ai-composer', 'true');

  const header = document.createElement('div');
  header.className = 'flex items-center justify-between gap-2';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'flex items-center gap-1.5 font-mono text-[10.5px] font-medium text-amber-300';
  const dot = document.createElement('span');
  dot.className = 'size-1.5 rounded-full bg-amber-400';
  const titleText = document.createElement('span');
  titleText.textContent = 'DIRECT EMAIL TO SAMUEL';
  titleWrap.append(dot, titleText);

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className =
    'cursor-pointer text-[11px] text-muted-foreground transition-colors hover:text-foreground';
  cancelBtn.textContent = 'Cancel';
  header.append(titleWrap, cancelBtn);

  const form = document.createElement('form');
  form.noValidate = true;
  form.className = 'space-y-2';

  // Honeypot field
  const hp = document.createElement('input');
  hp.type = 'text';
  hp.name = 'website';
  hp.tabIndex = -1;
  hp.autocomplete = 'off';
  hp.className = 'hidden';
  hp.setAttribute('aria-hidden', 'true');

  const row = document.createElement('div');
  row.className = 'grid grid-cols-1 sm:grid-cols-2 gap-2';

  const nameIn = document.createElement('input');
  nameIn.type = 'text';
  nameIn.required = true;
  nameIn.maxLength = 80;
  nameIn.placeholder = 'Your name';
  nameIn.value = draft.name || '';
  nameIn.setAttribute('aria-label', 'Your name');
  nameIn.className =
    'w-full rounded-[8px] border border-white/12 bg-background px-2.5 py-2 text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-amber-400/60 focus:outline-none';

  const emailIn = document.createElement('input');
  emailIn.type = 'email';
  emailIn.required = true;
  emailIn.maxLength = 120;
  emailIn.placeholder = 'Your email (for reply)';
  emailIn.value = draft.email || '';
  emailIn.setAttribute('aria-label', 'Your email address');
  emailIn.className =
    'w-full rounded-[8px] border border-white/12 bg-background px-2.5 py-2 text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-amber-400/60 focus:outline-none';

  row.append(nameIn, emailIn);

  const msgIn = document.createElement('textarea');
  msgIn.rows = 3;
  msgIn.required = true;
  msgIn.maxLength = 1000;
  msgIn.placeholder = 'Write your message to Samuel...';
  msgIn.value = draft.message || '';
  msgIn.setAttribute('aria-label', 'Message to Samuel');
  msgIn.className =
    'w-full resize-none rounded-[8px] border border-white/12 bg-background px-2.5 py-2 text-base sm:text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/60 focus:border-amber-400/60 focus:outline-none';

  const footer = document.createElement('div');
  footer.className = 'flex flex-wrap items-center justify-between gap-2 pt-0.5';

  const statusEl = document.createElement('p');
  statusEl.className = 'min-w-0 flex-1 text-[11px] text-muted-foreground';
  statusEl.setAttribute('aria-live', 'polite');

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.dataset.state = 'idle';
  submitBtn.className =
    'btn-send inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60';
  const btnLabel = document.createElement('span');
  btnLabel.className = 'send-label';
  btnLabel.textContent = 'Send to Samuel';
  submitBtn.appendChild(btnLabel);

  footer.append(statusEl, submitBtn);
  form.append(hp, row, msgIn, footer);
  card.append(header, form);

  cancelBtn.addEventListener('click', () => {
    card.remove();
    onCancel?.();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (hp.value) return;

    const name = nameIn.value.trim();
    const email = emailIn.value.trim();
    const message = msgIn.value.trim();
    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    if (!name) {
      statusEl.textContent = 'Please enter your name.';
      statusEl.className = 'min-w-0 flex-1 text-[11px] text-destructive';
      nameIn.focus();
      return;
    }
    if (!emailValid) {
      statusEl.textContent = 'Please enter a valid reply email.';
      statusEl.className = 'min-w-0 flex-1 text-[11px] text-destructive';
      emailIn.focus();
      return;
    }
    if (message.length < 4) {
      statusEl.textContent = 'Please add a short message.';
      statusEl.className = 'min-w-0 flex-1 text-[11px] text-destructive';
      msgIn.focus();
      return;
    }

    submitBtn.disabled = true;
    nameIn.disabled = true;
    emailIn.disabled = true;
    msgIn.disabled = true;
    btnLabel.textContent = 'Sending…';
    statusEl.textContent = '';
    statusEl.className = 'min-w-0 flex-1 text-[11px] text-muted-foreground';

    try {
      await sendPortfolioEmail({
        endpoint,
        accessKey,
        name,
        email,
        message,
        source: `${window.location.href} (AI Concierge)`
      });

      card.textContent = '';
      card.className =
        'mr-auto w-full max-w-[96%] rounded-[12px] border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-200';
      const okTitle = document.createElement('div');
      okTitle.className = 'font-medium text-emerald-100';
      okTitle.textContent = 'Message delivered to Samuel’s inbox';
      const okBody = document.createElement('p');
      okBody.className = 'mt-0.5 text-[11px] text-emerald-200/80';
      okBody.textContent = `Sent from ${name} (${email}). Samuel will reply directly by email.`;
      card.append(okTitle, okBody);

      onSent(`Message from ${name} (${email}) sent to Samuel.`);
    } catch (err) {
      console.warn('[Portfolio Email]', err);
      submitBtn.disabled = false;
      nameIn.disabled = false;
      emailIn.disabled = false;
      msgIn.disabled = false;
      btnLabel.textContent = 'Retry Send';

      statusEl.textContent = '';
      statusEl.className = 'min-w-0 flex-1 text-[11px] text-muted-foreground';
      const prefix = document.createElement('span');
      prefix.textContent = 'Could not send right now. ';
      const link = document.createElement('a');
      link.href = `mailto:${fallbackEmail}?subject=${encodeURIComponent(`Message from ${name}`)}&body=${encodeURIComponent(`${message}\n\nReply to: ${name} <${email}>`)}`;
      link.className = 'text-amber-300 underline underline-offset-2';
      link.textContent = 'Open in email app';
      statusEl.append(prefix, link);
    }
  });

  // Focus first empty field smoothly
  window.setTimeout(() => {
    if (!nameIn.value) nameIn.focus({ preventScroll: true });
    else if (!emailIn.value) emailIn.focus({ preventScroll: true });
    else if (!msgIn.value) msgIn.focus({ preventScroll: true });
    else submitBtn.focus({ preventScroll: true });
  }, 50);

  return card;
}
