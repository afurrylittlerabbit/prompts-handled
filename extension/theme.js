// Light or dark on the settings page. It runs before the page is drawn. Chrome's storage answers a moment later,
// so this page also keeps its own copy of the last choice and starts with that.
(() => {
  const wear = (theme) => {
    theme = theme === 'light' || theme === 'dark' ? theme : '';
    document.documentElement.dataset.theme = theme;
    for (const r of document.querySelectorAll('[name=theme]')) r.checked = r.value === theme;
    try { localStorage.setItem('theme', theme); } catch { /* Then the first moment follows the computer. */ }
  };
  const now = () => document.documentElement.dataset.theme;
  const read = () => chrome.storage.local.get('theme').then((got) => wear(got.theme), () => {});
  try { wear(localStorage.getItem('theme')); } catch { wear(''); }
  read();
  // Changed in the library or in another settings tab.
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.theme) wear(c.theme.newValue); });
  addEventListener('pageshow', (e) => e.persisted && read());
  document.addEventListener('DOMContentLoaded', () => {
    wear(now());
    for (const r of document.querySelectorAll('[name=theme]')) r.addEventListener('change', async () => {
      const was = now(), say = document.getElementById('theme-result');
      say.textContent = '';
      wear(r.value);
      try { await (r.value ? chrome.storage.local.set({ theme: r.value }) : chrome.storage.local.remove('theme')); }
      catch { wear(was); say.textContent = "Your choice wasn't saved. Refresh this page and try again."; }
    });
  });
})();
