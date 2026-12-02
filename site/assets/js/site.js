// Progressive enhancement for the Cuota site: copy-to-clipboard buttons and
// nothing else. The page is fully usable with JavaScript disabled.
document.addEventListener('click', async (event) => {
  const button = event.target.closest('.copy-button');
  if (!button) return;

  const target = document.getElementById(button.dataset.copyTarget ?? '');
  const text = target ? target.textContent : '';
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text.trim());
    const original = button.textContent;
    button.textContent = 'copied';
    button.setAttribute('aria-live', 'polite');
    window.setTimeout(() => {
      button.textContent = original;
    }, 2000);
  } catch {
    // Clipboard unavailable: leave the command visible to select manually.
  }
});
