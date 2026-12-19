/**
 * Interactive Skill-to-Evidence Tracer
 * - Pure vanilla TS, zero React runtime, strictly XSS-safe DOM (textContent only)
 * - Direct jump links into Emebet/HUKM drawers, expanded Projects curtain, Experience accordions & Achievements
 */

type EvidenceKind =
  | 'drawer'
  | 'project'
  | 'extra-project'
  | 'experience'
  | 'achievement'
  | 'github'
  | 'education';

interface EvidenceRef {
  kind: EvidenceKind;
  target: string;
  label: string;
  context: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createArrowIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('size-3', 'shrink-0', 'text-muted-foreground');

  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M7 7h10v10');
  const p2 = document.createElementNS(SVG_NS, 'path');
  p2.setAttribute('d', 'M7 17 17 7');
  svg.append(p1, p2);
  return svg;
}

function flashTarget(el: HTMLElement | null): void {
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('evidence-flash');
  void el.offsetWidth;
  el.classList.add('evidence-flash');
  window.setTimeout(() => {
    el.classList.remove('evidence-flash');
  }, 1600);
}

function navigateToEvidence(ref: EvidenceRef): void {
  if (ref.kind === 'drawer') {
    window.dispatchEvent(new CustomEvent('portfolio:open-drawer', { detail: { id: ref.target } }));
    return;
  }

  if (ref.kind === 'extra-project') {
    const showBtn = document.getElementById('projects-show-more');
    if (showBtn && showBtn.getAttribute('aria-expanded') !== 'true') {
      showBtn.click();
      window.setTimeout(() => {
        flashTarget(document.querySelector<HTMLElement>(`[data-project-id="${ref.target}"]`));
      }, 260);
      return;
    }
    flashTarget(document.querySelector<HTMLElement>(`[data-project-id="${ref.target}"]`));
    return;
  }

  if (ref.kind === 'project') {
    flashTarget(document.querySelector<HTMLElement>(`[data-project-id="${ref.target}"]`));
    return;
  }

  if (ref.kind === 'experience') {
    const toggleBtn = document.querySelector<HTMLButtonElement>(`[data-exp-toggle="${ref.target}"]`);
    if (toggleBtn && toggleBtn.getAttribute('aria-expanded') !== 'true') {
      toggleBtn.click();
    }
    window.setTimeout(() => {
      flashTarget(document.querySelector<HTMLElement>(`[data-exp-id="${ref.target}"]`));
    }, 180);
    return;
  }

  if (ref.kind === 'achievement') {
    flashTarget(document.querySelector<HTMLElement>(`[data-ach-id="${ref.target}"]`));
    return;
  }

  flashTarget(document.getElementById(ref.target));
}

export function initSkillsTracer(): void {
  const grid = document.getElementById('skill-grid');
  const panel = document.getElementById('skill-evidence-panel');
  const iconEl = document.getElementById('skill-evidence-icon') as HTMLImageElement | null;
  const titleEl = document.getElementById('skill-evidence-title');
  const countEl = document.getElementById('skill-evidence-count');
  const linksEl = document.getElementById('skill-evidence-links');
  const clearBtn = document.getElementById('skill-evidence-clear');
  const dataEl = document.getElementById('skill-evidence-data');

  if (!grid || !panel || !iconEl || !titleEl || !countEl || !linksEl || !dataEl) {
    return;
  }

  let evidenceMap: Record<string, EvidenceRef[]> = {};
  try {
    evidenceMap = JSON.parse(dataEl.textContent || '{}');
  } catch {
    evidenceMap = {};
  }

  const pills = [...grid.querySelectorAll<HTMLButtonElement>('[data-skill-pill]')];
  let selectedSkill: string | null = null;

  const clearSelection = () => {
    selectedSkill = null;
    grid.dataset.hasSelection = 'false';
    panel.dataset.open = 'false';
    iconEl.removeAttribute('src');
    iconEl.classList.add('hidden');
    pills.forEach((p) => {
      p.setAttribute('aria-pressed', 'false');
    });
  };

  const selectSkill = (pill: HTMLButtonElement) => {
    const skillName = pill.dataset.skillPill || '';
    if (!skillName) return;

    if (selectedSkill === skillName) {
      clearSelection();
      return;
    }

    selectedSkill = skillName;
    grid.dataset.hasSelection = 'true';
    pills.forEach((p) => {
      p.setAttribute('aria-pressed', String(p === pill));
    });

    const refs = evidenceMap[skillName] || [];
    titleEl.textContent = skillName;
    countEl.textContent = `${refs.length} ${refs.length === 1 ? 'reference' : 'references'}`;

    const iconSrc = pill.dataset.skillIcon || '';
    if (iconSrc) {
      iconEl.src = iconSrc;
      iconEl.className = 'size-3.5 object-contain';
      const mono = pill.dataset.skillMono;
      if (mono === 'white') iconEl.classList.add('icon-white-src');
      if (mono === 'dark') iconEl.classList.add('icon-dark-src');
    } else {
      iconEl.removeAttribute('src');
      iconEl.className = 'hidden size-3.5 object-contain';
    }

    linksEl.textContent = '';
    if (refs.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'text-xs text-muted-foreground';
      empty.textContent = 'Core language / coursework foundation.';
      linksEl.appendChild(empty);
    } else {
      refs.forEach((ref) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className =
          'inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent';

        const label = document.createElement('span');
        label.textContent = ref.label;

        const ctx = document.createElement('span');
        ctx.className = 'rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground';
        if (ref.kind === 'drawer') {
          ctx.classList.remove('text-muted-foreground');
          ctx.style.color = 'var(--ongoing-fg)';
          ctx.style.backgroundColor = 'var(--ongoing-bg)';
        }
        ctx.textContent = ref.context;

        btn.append(label, ctx, createArrowIcon());
        btn.addEventListener('click', () => navigateToEvidence(ref));
        linksEl.appendChild(btn);
      });
    }

    panel.dataset.open = 'true';
  };

  pills.forEach((pill) => {
    pill.addEventListener('click', () => selectSkill(pill));
  });

  clearBtn?.addEventListener('click', () => clearSelection());

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !selectedSkill) return;
    const drawerBackdrop = document.getElementById('drawer-backdrop');
    const paletteBackdrop = document.getElementById('palette-backdrop');
    if (drawerBackdrop && !drawerBackdrop.hidden) return;
    if (paletteBackdrop && !paletteBackdrop.hidden) return;
    clearSelection();
  });
}
