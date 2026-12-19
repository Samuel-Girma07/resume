/**
 * Accessible native-dialog viewer for credentials such as the ALX
 * Certificate of Participation. Native <dialog> supplies focus trapping and
 * Escape handling; this module adds backdrop click, scroll lock and focus return.
 */
export function initCredentialDialog(): void {
  const dialogs = document.querySelectorAll<HTMLDialogElement>('[data-certificate-dialog]');
  if (!dialogs.length) return;

  const allTriggers = [...document.querySelectorAll<HTMLElement>('[data-certificate-open]')];

  dialogs.forEach((dialog) => {
    const id = dialog.id;
    if (!id) return;
    const triggers = allTriggers.filter((el) => el.dataset.certificateOpen === id);
    if (!triggers.length) return;

    let lastFocus: HTMLElement | null = null;
    let previousOverflow = '';

    dialog.querySelectorAll<HTMLElement>('[data-certificate-close]').forEach((btn) => {
      btn.addEventListener('click', () => dialog.close());
    });

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });

    dialog.addEventListener('close', () => {
      document.body.style.overflow = previousOverflow;
      if (lastFocus && document.contains(lastFocus)) {
        lastFocus.focus({ preventScroll: true });
      }
      lastFocus = null;
    });

    triggers.forEach((trigger) => {
      trigger.addEventListener('click', () => {
        if (typeof dialog.showModal !== 'function') {
          const fallbackUrl = trigger.dataset.certificateFallback;
          if (fallbackUrl) window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
          return;
        }
        lastFocus = trigger;
        previousOverflow = document.body.style.overflow;
        // Upgrade dialog image from cached thumbnail to full resolution on first open
        dialog.querySelectorAll<HTMLImageElement>('img[data-full-src]').forEach((img) => {
          const full = img.dataset.fullSrc;
          if (full && img.getAttribute('src') !== full) {
            img.src = full;
          }
        });
        dialog.showModal();
        document.body.style.overflow = 'hidden';
      });
    });
  });
}
