/**
 * Seizure Safety System — Full-Card Hover Trigger + macOS Dock Scale + 3D Callout Inspector
 * - Hovering ANYWHERE on the Seizure card triggers the smooth GPU pop-out modal
 * - Clicking any of the 6 right-side hardware tiles or clicking any 3D part in the exploded
 *   wearable highlights that exact 3D component and displays a floating callout card with a
 *   live-tracked SVG leader line pointing directly to the highlighted 3D component
 * - Strictly XSS-safe DOM updates (textContent / createElement / dataset only)
 */

import { getPerfProfile } from './perf';
import { createGenieAnimator } from './genie';
import type { ArmbandSceneHandle, SeizureAnchorPoint, SeizureComponentId } from './seizure/scene';

interface ComponentDetail {
  name: string;
  code: string;
  accentDot: string;
  whatItIs: string;
  howWeUseIt: Array<{ label: string; detail: string }>;
}

const COMPONENT_DETAILS: Record<SeizureComponentId, ComponentDetail> = {
  mcu: {
    name: 'ESP8266 → ESP32 Dev Board',
    code: 'WROOM-32',
    accentDot: 'bg-emerald-400',
    whatItIs:
      'Compact Wi-Fi + BLE microcontroller module with dual-core processing inside an RF-shielded can.',
    howWeUseIt: [
      {
        label: 'Bench prototype:',
        detail: 'Runs our five-gate seizure detector on ESP8266 and triggers offline GPS SMS alerts.'
      },
      {
        label: 'Wearable upgrade:',
        detail: 'Moving to ESP32 BLE runs the TinyML classifier on-device with low-power phone sync.'
      }
    ]
  },
  imu: {
    name: 'MPU6050 6-Axis IMU',
    code: 'GY-521',
    accentDot: 'bg-sky-400',
    whatItIs:
      'MEMS motion sensor combining a 3-axis accelerometer and 3-axis gyroscope on a single board.',
    howWeUseIt: [
      {
        label: 'Motion sensing:',
        detail: 'Streams arm motion to detect convulsive seizures while filtering out daily movement.'
      },
      {
        label: 'Placement & learning:',
        detail: 'Tested on wrist vs. upper arm; labeled false alarms retrain the TinyML model.'
      }
    ]
  },
  power: {
    name: '3.7V LiPo & USB-C Charger',
    code: 'TP4056',
    accentDot: 'bg-amber-400',
    whatItIs:
      'Flat lithium-polymer pouch wrapped in Kapton insulation and wired to a USB-C charger board.',
    howWeUseIt: [
      {
        label: 'Wearable power:',
        detail: 'Sits flat beneath the sensor boards and recharges from any standard USB-C cable.'
      },
      {
        label: 'Readiness checks:',
        detail: 'Paired with weekly automated checks for battery level, GPS lock, and SMS credit.'
      }
    ]
  },
  siren: {
    name: 'Acoustic Buzzer & Trigger',
    code: 'Haptic · USB-C',
    accentDot: 'bg-rose-400',
    whatItIs:
      'Piezo acoustic buzzer and haptic cylinder driven by a dedicated compact USB-C trigger board.',
    howWeUseIt: [
      {
        label: 'Bystander alert:',
        detail: 'Sounds an unmistakable local alarm during a seizure so nearby people step in quickly.'
      },
      {
        label: 'Amharic handoff:',
        detail: 'Tapping “I’m helping” quiets the siren into spoken Amharic first aid and alerts family.'
      }
    ]
  },
  shell: {
    name: 'Molded Cream Enclosure',
    code: 'RGB · Btn',
    accentDot: 'bg-[#ebe5d6]',
    whatItIs:
      'Rounded two-piece housing with a centered tactile button, three dome LEDs, and a 10-hole grille.',
    howWeUseIt: [
      {
        label: 'Pre-aura button:',
        detail: 'Arms alerts early before shaking starts—catching non-convulsive seizures safely.'
      },
      {
        label: 'Status cues:',
        detail: 'Red, amber, and green LEDs show standby, alert, and charging states at a glance.'
      }
    ]
  },
  strap: {
    name: 'Woven Strap & Offline QR',
    code: 'Offline QR',
    accentDot: 'bg-white/75',
    whatItIs:
      'Breathable hook-and-loop nylon band with printed Amharic guidance and a plain-text offline QR tag.',
    howWeUseIt: [
      {
        label: 'Dead-phone backup:',
        detail: 'Bystanders read the Amharic line or scan the plain-text QR even if the phone dies.'
      },
      {
        label: 'Privacy by design:',
        detail: 'Displays immediate emergency care steps only—keeping private medical records hidden.'
      }
    ]
  }
};

const TRIAGE_DATA: Record<string, { am: string; badge: string; urgent: boolean }> = {
  shaking: {
    am: 'ጭንቅላቱን ይጠብቁ — ምንም ነገር ወደ አፉ አያስገቡ',
    badge: 'Nearest Family',
    urgent: false
  },
  breathing: {
    am: 'አየር መንገዱን ያረጋግጡ — አምቡላንስ አሁን ይደውሉ',
    badge: 'Direct Ambulance',
    urgent: true
  },
  hazard: {
    am: 'ከውሃ ወይም ከመኪና አደጋ ያርቁ — አስቸኳይ እርዳታ',
    badge: 'All-Family SOS',
    urgent: true
  }
};

export function initSeizureModal(): void {
  const backdrop = document.getElementById('seizure-modal-backdrop');
  const dialog = document.getElementById('seizure-modal-dialog');
  const closeBtn = document.getElementById('seizure-modal-close');
  const modalStage = document.querySelector<HTMLElement>('[data-seizure-modal-stage]');
  const cardEl = document.querySelector<HTMLElement>('[data-project-id="seizure-safety-system"]');
  const cardStage = document.querySelector<HTMLElement>('[data-seizure-preview]');
  const expandBtn = document.querySelector<HTMLElement>('[data-seizure-modal-open]');

  if (!backdrop || !dialog || !modalStage || !cardEl) return;

  const genie = createGenieAnimator(backdrop, dialog, { openMs: 340, closeMs: 300 });

  let isOpen = false;
  let hoverTimer = 0;
  let closeTimer = 0;
  let mountTimer = 0;
  let cooldownUntil = 0;
  let isScrolling = false;
  let pointerInCard = false;
  let lastTrigger: HTMLElement | null = null;
  let modalScene: ArmbandSceneHandle | null = null;
  let sceneModPromise: Promise<typeof import('./seizure/scene')> | null = null;
  let mountSeq = 0;
  let activeTab = 'components';
  let highlightedComp: SeizureComponentId | null = null;
  let calloutComp: SeizureComponentId | null = null;
  let lastAnchor: SeizureAnchorPoint | null = null;
  let needsLineDraw = false;
  let layoutSyncRaf = 0;
  let layoutSyncUntil = 0;
  let collapseGraceUntil = 0;
  let collapsePtrX = 0;
  let collapsePtrY = 0;
  let lastPtrX = 0;
  let lastPtrY = 0;

  const isTouchLike = () => window.matchMedia('(hover: none), (pointer: coarse)').matches;

  const cancelHover = () => {
    if (hoverTimer) {
      window.clearTimeout(hoverTimer);
      hoverTimer = 0;
    }
  };

  const cancelClose = () => {
    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    }
  };

  const cancelMount = () => {
    if (mountTimer) {
      window.clearTimeout(mountTimer);
      mountTimer = 0;
    }
  };

  const ensureSceneModule = () => {
    if (!sceneModPromise) sceneModPromise = import('./seizure/scene');
    return sceneModPromise;
  };

  const sync3DToView = () => {
    if (!modalScene) return;
    if (activeTab === 'components' && highlightedComp !== null) {
      modalScene.focusComponent(highlightedComp);
    } else if (activeTab === 'components') {
      modalScene.focusComponent(null);
    } else {
      modalScene.focusComponent(null);
      modalScene.setExploded(false);
    }
  };

  /* -------------------- Left-Stage Inline Inspection Rail & Leader Line -------------------- */
  const leftSection = document.getElementById('sz-left-section');
  const inspectRail = document.getElementById('sz-inspect-rail');
  const hwGrid = document.getElementById('sz-hw-grid');
  const hwNodes = [...dialog.querySelectorAll<HTMLButtonElement>('#sz-hw-grid [data-sz-comp]')];
  const calloutEl = document.getElementById('sz-3d-callout');
  const calloutCloseBtn = document.getElementById('sz-callout-close');
  const calloutName = document.getElementById('sz-callout-name');
  const calloutCode = document.getElementById('sz-callout-code');
  const calloutWhat = document.getElementById('sz-callout-what');
  const calloutUses = document.getElementById('sz-callout-uses');
  const calloutSvg = document.getElementById('sz-callout-svg') as unknown as SVGSVGElement | null;
  const leaderHalo = document.getElementById('sz-leader-halo') as unknown as SVGPathElement | null;
  const leaderLine = document.getElementById('sz-leader-line') as unknown as SVGPathElement | null;
  const leaderCardDot = document.getElementById('sz-leader-card-dot') as unknown as SVGCircleElement | null;
  const leaderAnchor = document.getElementById('sz-leader-anchor') as unknown as SVGGElement | null;

  let cachedLeftRect: DOMRect | null = null;
  let cachedStageRect: DOMRect | null = null;
  let cachedRailRect: DOMRect | null = null;
  let cachedCardW = 226;
  let cachedCardH = 195;
  let layoutDirty = true;
  let lastLineKey = '';
  let lastAppliedY = -9999;

  const invalidateLayout = () => {
    layoutDirty = true;
    lastLineKey = '';
  };

  const stopLayoutSync = () => {
    if (layoutSyncRaf) {
      cancelAnimationFrame(layoutSyncRaf);
      layoutSyncRaf = 0;
    }
  };

  const stepLayoutSync = (now: number) => {
    layoutSyncRaf = 0;
    if (!isOpen) return;
    invalidateLayout();
    if (modalScene) {
      // Cheap camera.aspect sync only (zero WebGL buffer reallocation during CSS width transition!)
      modalScene.resize(false);
    } else if (lastAnchor) {
      updateCalloutGeometry(lastAnchor);
    }
    if (now < layoutSyncUntil) {
      layoutSyncRaf = requestAnimationFrame(stepLayoutSync);
    } else if (modalScene) {
      // One crisp backing-buffer resize once the width transition finishes
      modalScene.resize(true);
    }
  };

  const triggerLayoutSync = (durationMs = 310) => {
    invalidateLayout();
    if (getPerfProfile().reducedMotion) {
      requestAnimationFrame(() => {
        if (!isOpen) return;
        invalidateLayout();
        modalScene?.resize(true);
        if (lastAnchor) updateCalloutGeometry(lastAnchor);
      });
      return;
    }
    layoutSyncUntil = Math.max(layoutSyncUntil, performance.now() + durationMs);
    if (!layoutSyncRaf) {
      layoutSyncRaf = requestAnimationFrame(stepLayoutSync);
    }
  };

  const syncInspectState = () => {
    const inspecting = calloutComp !== null;
    if (dialog.dataset.inspect !== String(inspecting)) {
      dialog.dataset.inspect = String(inspecting);
      triggerLayoutSync(360);
    }
  };

  const tabBtns = [...dialog.querySelectorAll<HTMLButtonElement>('[data-sz-tab]')];
  const panes = [...dialog.querySelectorAll<HTMLElement>('[data-sz-pane]')];

  const TAB_ACTIVE =
    'sz-tab relative inline-flex cursor-pointer items-center gap-1.5 pb-2.5 text-xs font-medium text-foreground transition-colors';
  const TAB_IDLE =
    'sz-tab relative inline-flex cursor-pointer items-center gap-1.5 pb-2.5 text-xs font-medium text-white/50 transition-colors hover:text-white/85';

  const switchTab = (next: string) => {
    activeTab = next;
    tabBtns.forEach((b) => {
      const on = (b.dataset.szTab || 'components') === next;
      b.setAttribute('aria-selected', String(on));
      b.className = on ? TAB_ACTIVE : TAB_IDLE;
    });
    panes.forEach((p) => {
      p.hidden = p.dataset.szPane !== next;
    });
  };

  const renderCallout = (compId: SeizureComponentId) => {
    const info = COMPONENT_DETAILS[compId];
    if (!info) return;
    if (calloutEl) calloutEl.dataset.comp = compId;
    if (calloutName) calloutName.textContent = info.name;
    if (calloutCode) calloutCode.textContent = info.code;
    if (calloutWhat) calloutWhat.textContent = info.whatItIs;
    if (calloutUses) {
      calloutUses.textContent = '';
      info.howWeUseIt.forEach((item) => {
        const li = document.createElement('li');
        li.className = 'flex items-start gap-2';
        const dot = document.createElement('span');
        dot.className = `mt-1.5 size-1.5 shrink-0 rounded-full ${info.accentDot}`;
        dot.setAttribute('aria-hidden', 'true');
        const textWrap = document.createElement('span');
        const strong = document.createElement('strong');
        strong.className = 'font-medium text-foreground';
        strong.textContent = `${item.label} `;
        textWrap.append(strong, document.createTextNode(item.detail));
        li.append(dot, textWrap);
        calloutUses.appendChild(li);
      });
    }
  };

  const updateCalloutGeometry = (anchor: SeizureAnchorPoint | null) => {
    lastAnchor = anchor;
    if (
      !leftSection ||
      !calloutSvg ||
      !calloutEl ||
      !anchor ||
      !highlightedComp ||
      anchor.compId !== highlightedComp ||
      !anchor.visible ||
      calloutComp !== highlightedComp
    ) {
      if (calloutSvg) {
        calloutSvg.dataset.open = 'false';
        calloutSvg.dataset.mode = 'none';
      }
      lastLineKey = '';
      return;
    }

    if (layoutDirty || !cachedLeftRect || !cachedStageRect) {
      cachedLeftRect = leftSection.getBoundingClientRect();
      cachedStageRect = modalStage.getBoundingClientRect();
      cachedRailRect = inspectRail ? inspectRail.getBoundingClientRect() : null;
      cachedCardW = calloutEl.offsetWidth || 226;
      cachedCardH = calloutEl.offsetHeight || 195;
      layoutDirty = false;
    }

    const leftRect = cachedLeftRect;
    const stageRect = cachedStageRect;
    if (leftRect.width < 2 || leftRect.height < 2 || stageRect.width < 2 || stageRect.height < 2) {
      return;
    }

    const ax = stageRect.left - leftRect.left + anchor.x;
    const ay = stageRect.top - leftRect.top + anchor.y;
    const isDesktopSide = window.innerWidth >= 880;
    const cardH = cachedCardH;

    let targetY = 0;
    if (isDesktopSide) {
      const padTop = 14;
      const padBottom = 14;
      const maxOffset = Math.max(0, leftRect.height - padTop - padBottom - cardH);
      targetY = Math.round(Math.min(Math.max(ay - padTop - cardH * 0.5, 0), maxOffset));
    }

    // Pure math card edges (ZERO forced synchronous reflow after style writes!)
    let cx = 0;
    let cy = 0;
    let d = '';

    if (isDesktopSide) {
      const padTop = 14;
      const cardTop = padTop + targetY;
      const cardBottom = cardTop + cardH;
      const railRightLocal = cachedRailRect ? cachedRailRect.right - leftRect.left : 244;
      const cardRightLocal = Math.min(railRightLocal - 4, 14 + cachedCardW);
      const edgePad = Math.min(28, Math.max(8, cardH * 0.24));

      cx = Math.max(0, cardRightLocal);
      cy =
        cardBottom - cardTop > edgePad * 2
          ? Math.min(Math.max(ay, cardTop + edgePad), cardBottom - edgePad)
          : (cardTop + cardBottom) * 0.5;

      const vDiff = Math.abs(cy - ay);
      if (vDiff < 4 || ax <= cx + 10) {
        d = `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${cx.toFixed(1)} ${cy.toFixed(1)}`;
      } else {
        const span = ax - cx;
        const minKnee = cx + Math.min(14, span * 0.45);
        const maxKnee = ax - Math.min(14, span * 0.45);
        const kneeX = Math.max(minKnee, Math.min(maxKnee, ax - vDiff));
        d = `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${kneeX.toFixed(1)} ${cy.toFixed(1)} L ${cx.toFixed(1)} ${cy.toFixed(1)}`;
      }
    } else {
      const cardLeft = 12;
      const cardRight = Math.max(cardLeft + 40, leftRect.width - 12);
      const railTopLocal = cachedRailRect ? cachedRailRect.top - leftRect.top : stageRect.bottom - leftRect.top;
      const cardTop = railTopLocal + 4;
      const cardBottom = cardTop + cardH;
      cy = ay <= cardTop ? cardTop : cardBottom;
      const pad = Math.min(24, Math.max(8, (cardRight - cardLeft) * 0.15));
      cx = Math.min(Math.max(ax, cardLeft + pad), cardRight - pad);

      const vDist = Math.abs(cy - ay);
      if (vDist < 10) {
        d = `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${cx.toFixed(1)} ${cy.toFixed(1)}`;
      } else {
        const stepY = Math.sign(cy - ay) * Math.min(Math.abs(cx - ax), vDist * 0.6);
        const ky = ay + stepY;
        d = `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${cx.toFixed(1)} ${ky.toFixed(1)} L ${cx.toFixed(1)} ${cy.toFixed(1)}`;
      }
    }

    const lineKey = `${ax.toFixed(1)}:${ay.toFixed(1)}:${cx.toFixed(1)}:${cy.toFixed(1)}:${targetY}`;
    if (lineKey === lastLineKey && !needsLineDraw) return;
    lastLineKey = lineKey;

    if (isDesktopSide) {
      if (targetY !== lastAppliedY) {
        lastAppliedY = targetY;
        calloutEl.style.setProperty('--sz-callout-y', `${targetY}px`);
      }
    } else if (lastAppliedY !== -9999) {
      lastAppliedY = -9999;
      calloutEl.style.removeProperty('--sz-callout-y');
    }

    leaderAnchor?.setAttribute('transform', `translate(${ax.toFixed(1)} ${ay.toFixed(1)})`);
    calloutSvg.dataset.open = 'true';
    calloutSvg.dataset.mode = 'line';
    leaderHalo?.setAttribute('d', d);
    leaderLine?.setAttribute('d', d);
    if (leaderCardDot) {
      leaderCardDot.setAttribute('cx', cx.toFixed(1));
      leaderCardDot.setAttribute('cy', cy.toFixed(1));
    }

    if (needsLineDraw) {
      needsLineDraw = false;
      if (!getPerfProfile().reducedMotion && typeof leaderLine?.animate === 'function') {
        const opts: KeyframeAnimationOptions = {
          duration: 240,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
        };
        leaderHalo?.getAnimations().forEach((a) => a.cancel());
        leaderLine.getAnimations().forEach((a) => a.cancel());
        leaderHalo?.animate([{ strokeDashoffset: 102 }, { strokeDashoffset: 0 }], opts);
        leaderLine.animate([{ strokeDashoffset: 102 }, { strokeDashoffset: 0 }], opts);
      }
    }
  };

  const setHardwareSelection = (
    compId: SeizureComponentId | null,
    openCallout: boolean,
    syncScene = true
  ) => {
    if (!compId) {
      if (highlightedComp === null && calloutComp === null) return;
      const wasInspecting = calloutComp !== null;
      highlightedComp = null;
      calloutComp = null;
      needsLineDraw = false;
      if (wasInspecting) {
        collapseGraceUntil = performance.now() + 420;
        collapsePtrX = lastPtrX;
        collapsePtrY = lastPtrY;
      }
      if (hwGrid) hwGrid.dataset.focus = '';
      hwNodes.forEach((btn) => {
        btn.dataset.active = 'false';
        btn.setAttribute('aria-pressed', 'false');
      });
      if (calloutEl) {
        calloutEl.dataset.open = 'false';
        calloutEl.setAttribute('aria-hidden', 'true');
      }
      if (calloutSvg) {
        calloutSvg.dataset.open = 'false';
        calloutSvg.dataset.mode = 'none';
        delete calloutSvg.dataset.draw;
      }
      syncInspectState();
      if (syncScene) modalScene?.focusComponent(null);
      return;
    }

    if (activeTab !== 'components') switchTab('components');
    const isNewCallout = openCallout && calloutComp !== compId;
    highlightedComp = compId;
    calloutComp = openCallout ? compId : null;

    if (hwGrid) hwGrid.dataset.focus = compId;
    hwNodes.forEach((btn) => {
      const on = btn.dataset.szComp === compId;
      btn.dataset.active = String(on);
      btn.setAttribute('aria-pressed', String(on));
    });

    if (openCallout) {
      renderCallout(compId);
      invalidateLayout();
      if (isNewCallout) needsLineDraw = true;
      syncInspectState();
      if (calloutEl) {
        calloutEl.dataset.open = 'true';
        calloutEl.setAttribute('aria-hidden', 'false');
      }
      // On phones (stacked scroll sheet), gently scroll top of modal into view so user sees 3D + description immediately
      if (window.innerWidth < 768 && dialog.scrollTop > 16) {
        dialog.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (lastAnchor && lastAnchor.compId === compId) {
        updateCalloutGeometry(lastAnchor);
        requestAnimationFrame(() => {
          if (calloutComp === compId && lastAnchor) {
            invalidateLayout();
            updateCalloutGeometry(lastAnchor);
          }
        });
      }
    } else {
      syncInspectState();
      if (calloutEl) {
        calloutEl.dataset.open = 'false';
        calloutEl.setAttribute('aria-hidden', 'true');
      }
      if (calloutSvg) {
        calloutSvg.dataset.mode = 'pin';
        delete calloutSvg.dataset.draw;
      }
    }

    if (syncScene) modalScene?.focusComponent(compId);
  };

  calloutCloseBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setHardwareSelection(null, false, true);
  });

  // Right-side card click: widens left sage section, highlights the 3D component, and draws the leader line
  hwNodes.forEach((node) => {
    const compId = node.dataset.szComp as SeizureComponentId | undefined;
    if (!compId) return;
    node.addEventListener('click', () => {
      if (highlightedComp === compId && calloutComp === compId) {
        setHardwareSelection(null, false, true);
      } else {
        setHardwareSelection(compId, true, true);
      }
    });
  });

  const mountOrResume3D = () => {
    const perf = getPerfProfile();
    const isLowEnd = perf.lowCores && perf.lowMemory;
    if (
      perf.reducedMotion ||
      perf.isConstrained ||
      perf.saveData ||
      isLowEnd ||
      typeof WebGL2RenderingContext === 'undefined'
    ) {
      modalStage.dataset.mode = 'fallback';
      return;
    }

    if (modalScene) {
      modalScene.setExternalPause(false);
      sync3DToView();
      requestAnimationFrame(() => {
        if (isOpen) {
          invalidateLayout();
          modalScene?.resize(true);
        }
      });
      return;
    }

    const seq = ++mountSeq;
    const modReady = ensureSceneModule();
    cancelMount();
    // Wait until the 340ms Genie flight finishes so WebGL shader compilation never stutters the modal open
    mountTimer = window.setTimeout(() => {
      mountTimer = 0;
      if (!isOpen || seq !== mountSeq) return;
      modReady
        .then((mod) => {
          if (!isOpen || seq !== mountSeq || modalScene) return;
          modalScene = mod.mountSeizureArmband(
            modalStage,
            () => {
              modalScene = null;
            },
            {
              ariaDescribedBy: 'seizure-modal-3d-help',
              onComponentClick: (compId) => {
                if (!isOpen) return;
                if (compId === null) {
                  setHardwareSelection(null, false, true);
                } else {
                  setHardwareSelection(compId, true, true);
                }
              },
              onAnchorUpdate: (anchor) => {
                updateCalloutGeometry(anchor);
              }
            }
          );
          sync3DToView();
          requestAnimationFrame(() => {
            if (isOpen) {
              invalidateLayout();
              modalScene?.resize(true);
            }
          });
        })
        .catch(() => {
          modalStage.dataset.mode = 'fallback';
        });
    }, 340);
  };

  /* -------------------- Modal Open / Close Lifecycle -------------------- */
  const openModal = (trigger?: HTMLElement | null) => {
    cancelHover();
    cancelClose();
    if (isOpen) return;

    window.dispatchEvent(new CustomEvent('portfolio:close-overlays', { detail: { except: 'seizure' } }));
    window.dispatchEvent(new CustomEvent('portfolio:close-popover'));

    isOpen = true;
    lastTrigger = trigger ?? (document.activeElement as HTMLElement | null);
    genie.open(cardEl);

    window.dispatchEvent(new CustomEvent('portfolio:seizure-modal', { detail: { open: true } }));
    mountOrResume3D();
  };

  const closeModal = (restoreFocus = false, fromExplicitDismiss = false) => {
    cancelHover();
    cancelClose();
    cancelMount();
    stopLayoutSync();
    if (!isOpen) return;

    isOpen = false;
    mountSeq += 1;
    setHardwareSelection(null, false, true);
    if (fromExplicitDismiss) cooldownUntil = performance.now() + 750;
    genie.close(cardEl);

    modalScene?.setExternalPause(true);
    window.dispatchEvent(new CustomEvent('portfolio:seizure-modal', { detail: { open: false } }));

    if (restoreFocus && lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus({ preventScroll: true });
    }
    lastTrigger = null;
  };

  const scheduleIdleClose = (delay = 180) => {
    cancelClose();
    if (!isOpen) return;
    closeTimer = window.setTimeout(() => {
      closeTimer = 0;
      if (!isOpen) return;
      if (modalStage.dataset.pointerActive === 'true' || modalStage.dataset.dragging === 'true') {
        return;
      }
      closeModal(false, false);
    }, delay);
  };

  /* -------------------- Full-card hover trigger (left 3D OR right text!) -------------------- */
  const armHoverOpen = () => {
    if (isOpen || isScrolling || hoverTimer) return;
    if (performance.now() < cooldownUntil) return;
    if (cardStage?.dataset.pointerActive === 'true') return;
    ensureSceneModule();
    hoverTimer = window.setTimeout(() => {
      hoverTimer = 0;
      if (
        pointerInCard &&
        !isScrolling &&
        !isOpen &&
        performance.now() >= cooldownUntil &&
        cardStage?.dataset.pointerActive !== 'true'
      ) {
        openModal(cardEl);
      }
    }, 125);
  };

  cardEl.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || isTouchLike()) return;
    pointerInCard = true;
    armHoverOpen();
  });

  cardEl.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || isTouchLike() || isOpen) return;
    pointerInCard = true;
    if (!hoverTimer) armHoverOpen();
  });

  cardEl.addEventListener('pointerleave', () => {
    pointerInCard = false;
    cancelHover();
  });

  cardEl.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-seizure-toggle]') || target?.closest('[data-seizure-canvas]')) {
      cancelHover();
    }
  });

  cardEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-seizure-preview]')) return;
    openModal(cardEl);
  });

  expandBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openModal(expandBtn);
  });

  dialog.addEventListener('pointerenter', () => {
    cancelClose();
  });

  dialog.addEventListener(
    'pointermove',
    (e) => {
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
    },
    { passive: true }
  );

  dialog.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch' || isTouchLike()) return;
    if (modalStage.dataset.pointerActive === 'true' || modalStage.dataset.dragging === 'true') return;
    if (
      performance.now() < collapseGraceUntil &&
      Math.hypot(e.clientX - collapsePtrX, e.clientY - collapsePtrY) < 12
    ) {
      return;
    }
    scheduleIdleClose(180);
  });

  const onLayoutTransitionEnd = (e: TransitionEvent) => {
    if (!isOpen) return;
    if (
      (e.target === dialog && e.propertyName === 'max-width') ||
      (e.target === inspectRail &&
        (e.propertyName === 'width' || e.propertyName === 'max-height'))
    ) {
      invalidateLayout();
      modalScene?.resize(true);
      if (lastAnchor) updateCalloutGeometry(lastAnchor);
    }
  };
  dialog.addEventListener('transitionend', onLayoutTransitionEnd);
  inspectRail?.addEventListener('transitionend', onLayoutTransitionEnd);

  backdrop.addEventListener(
    'wheel',
    (e) => {
      if (isOpen && e.target === backdrop) e.preventDefault();
    },
    { passive: false }
  );

  closeBtn?.addEventListener('click', () => closeModal(true, true));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal(true, true);
  });

  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (calloutComp !== null || highlightedComp !== null) {
        setHardwareSelection(null, false, true);
      } else {
        closeModal(true, true);
      }
    }
  });

  window.addEventListener('portfolio:scroll-state', (ev) => {
    isScrolling = Boolean((ev as CustomEvent<{ scrolling?: boolean }>).detail?.scrolling);
    if (isScrolling) {
      cancelHover();
    } else if (pointerInCard && !isOpen) {
      armHoverOpen();
    }
  });

  window.addEventListener('portfolio:close-overlays', (ev) => {
    const except = (ev as CustomEvent<{ except?: string }>).detail?.except;
    if (except !== 'seizure' && isOpen) closeModal(false, false);
  });

  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return;
      cancelHover();
      cancelClose();
      cancelMount();
      stopLayoutSync();
      genie.cancel();
      modalScene?.dispose();
      modalScene = null;
    },
    { once: true }
  );

  window.addEventListener(
    'resize',
    () => {
      if (!isOpen) return;
      invalidateLayout();
      modalScene?.resize(false);
      if (lastAnchor) updateCalloutGeometry(lastAnchor);
    },
    { passive: true }
  );

  /* -------------------- Quiet Underline Tab Switcher -------------------- */
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.szTab || 'components';
      if (next !== 'components') setHardwareSelection(null, false, false);
      switchTab(next);
      sync3DToView();
    });
  });

  /* -------------------- Mode 2: Interactive Care Loop SVG -------------------- */
  const careSvg = document.getElementById('sz-care-svg');
  const careNodes = [...dialog.querySelectorAll<SVGGElement>('[data-sz-stage]')];
  const careSubs = [...dialog.querySelectorAll<HTMLElement>('[data-sz-care-sub]')];

  const selectCareStage = (stage: string) => {
    if (careSvg) careSvg.dataset.stage = stage;
    careNodes.forEach((n) => {
      n.dataset.active = String(n.dataset.szStage === stage);
    });
    careSubs.forEach((sub) => {
      sub.hidden = sub.dataset.szCareSub !== stage;
    });
  };

  careNodes.forEach((node) => {
    const stage = node.dataset.szStage;
    if (!stage) return;
    node.addEventListener('click', () => selectCareStage(stage));
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectCareStage(stage);
      }
    });
  });

  const auraBtn = document.getElementById('sz-aura-btn');
  const auraOut = document.getElementById('sz-aura-out');
  auraBtn?.addEventListener('click', () => {
    const armed = auraBtn.dataset.armed !== 'true';
    auraBtn.dataset.armed = String(armed);
    if (careSvg) careSvg.dataset.armed = String(armed);
    auraBtn.textContent = armed ? 'Armed · Sit somewhere safe' : '“I feel it coming”';
    if (auraOut) {
      auraOut.textContent = armed
        ? 'Early alert armed — family pinged with live GPS; move away from roads, water, or stairs.'
        : 'Arms alerts early for non-convulsive seizures and prompts sitting somewhere safe.';
    }
  });

  const escSvg = document.getElementById('sz-esc-svg');
  const riskBtns = [...dialog.querySelectorAll<HTMLButtonElement>('[data-sz-risk]')];
  const riskNote = document.getElementById('sz-risk-note');
  riskBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const risk = btn.dataset.szRisk || 'home';
      if (escSvg) escSvg.dataset.risk = risk;
      riskBtns.forEach((b) => {
        const on = b.dataset.szRisk === risk;
        b.dataset.active = String(on);
        b.className = on
          ? risk === 'danger'
            ? 'sz-risk-btn cursor-pointer rounded-[6px] bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200'
            : 'sz-risk-btn cursor-pointer rounded-[6px] bg-white/[0.1] px-2.5 py-1 font-medium text-foreground'
          : 'sz-risk-btn cursor-pointer rounded-[6px] px-2.5 py-1 text-white/50 hover:text-foreground';
      });
      if (riskNote) {
        riskNote.textContent =
          risk === 'danger'
            ? 'High-risk place: skips wait timers and alerts all emergency contacts and ambulance at once.'
            : 'At home with family: alerts the nearest caregiver first, then escalates if unanswered.';
      }
    });
  });

  /* -------------------- Mode 3: Amharic Bystander Console -------------------- */
  const helpingBtn = document.getElementById('sz-helping-btn');
  const helpingNote = document.getElementById('sz-helping-note');
  const voiceCard = document.getElementById('sz-voice-card');
  const waveSvg = document.getElementById('sz-wave-svg');
  const voiceDot = document.getElementById('sz-voice-dot');
  const voiceLabel = document.getElementById('sz-voice-label');
  const privacyPill = document.getElementById('sz-privacy-pill');

  helpingBtn?.addEventListener('click', () => {
    const active = helpingBtn.dataset.active !== 'true';
    helpingBtn.dataset.active = String(active);
    if (voiceCard) voiceCard.dataset.helping = String(active);
    if (waveSvg) waveSvg.dataset.helping = String(active);
    if (voiceDot) {
      voiceDot.className = active
        ? 'sz-anim sz-dot-pulse size-2 rounded-full bg-emerald-400'
        : 'sz-anim sz-dot-pulse size-2 rounded-full bg-amber-400';
    }
    if (voiceLabel) {
      voiceLabel.textContent = active
        ? 'Calm Amharic voice · Helper confirmed'
        : 'Siren active · Offline Amharic voice';
    }
    if (privacyPill) {
      privacyPill.textContent = active ? 'Records hidden' : 'Lock-screen safe';
    }
    if (helpingNote) {
      helpingNote.textContent = active
        ? 'Siren muted — family notified someone is helping; private medical records stay hidden.'
        : 'Select what the bystander sees for matching offline Amharic first aid.';
    }
  });

  const triageBtns = [...dialog.querySelectorAll<HTMLButtonElement>('[data-sz-triage]')];
  const triageAm = document.getElementById('sz-triage-am');
  const triageEsc = document.getElementById('sz-triage-escalate');
  const aidGroups = [...dialog.querySelectorAll<HTMLElement>('[data-sz-aid]')];

  triageBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.szTriage || 'shaking';
      const data = TRIAGE_DATA[key];
      if (!data) return;
      triageBtns.forEach((b) => {
        const on = b.dataset.szTriage === key;
        b.dataset.active = String(on);
        b.className = on
          ? data.urgent
            ? 'sz-triage-btn flex cursor-pointer items-center gap-2 rounded-[10px] border border-rose-400/45 bg-rose-500/12 px-2.5 py-2 text-left transition-colors'
            : 'sz-triage-btn flex cursor-pointer items-center gap-2 rounded-[10px] border border-amber-400/45 bg-amber-400/10 px-2.5 py-2 text-left transition-colors'
          : 'sz-triage-btn flex cursor-pointer items-center gap-2 rounded-[10px] border border-white/[0.08] bg-[#101214] px-2.5 py-2 text-left transition-colors hover:border-white/20';
      });
      if (triageAm) triageAm.textContent = data.am;
      if (triageEsc) {
        triageEsc.textContent = data.badge;
        triageEsc.className = data.urgent
          ? 'shrink-0 rounded-md bg-rose-500/20 px-2 py-0.5 font-mono text-[9.5px] font-medium text-rose-300'
          : 'shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-medium text-amber-300';
      }
      aidGroups.forEach((g) => {
        g.hidden = g.dataset.szAid !== key;
      });
    });
  });
}
