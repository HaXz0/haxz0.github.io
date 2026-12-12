// Runs on every page: theme switch, stale-page check, and loading demos only when they are needed.

const root = document.documentElement;

// ---------------------------------------------------------------- theme
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const toggle = document.querySelector('.theme-toggle');
const theme = () => root.dataset.theme || (systemDark.matches ? 'dark' : 'light');

function themeChanged() {
  if (toggle) toggle.setAttribute('aria-label', `Switch to the ${theme() === 'dark' ? 'light' : 'dark'} theme`);
  dispatchEvent(new CustomEvent('themechange', { detail: theme() }));
}

if (toggle) {
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    const next = theme() === 'dark' ? 'light' : 'dark';
    const system = systemDark.matches ? 'dark' : 'light';
    try {
      if (next === system) {
        delete root.dataset.theme;
        localStorage.removeItem('theme');
      } else {
        root.dataset.theme = next;
        localStorage.setItem('theme', next);
      }
    } catch {
      root.dataset.theme = next;
    }
    themeChanged();
  });
}
systemDark.addEventListener('change', themeChanged);
themeChanged();

// ---------------------------------------------------------------- stale-page check
// GitHub Pages lets browsers keep a page for ten minutes. Each page carries the id of the build it
// came from; if the server has a newer build, reload once. The guard is kept per page, so every
// stale page gets its one reload, and it stops a loop when a cache in between still serves the
// old copy.
async function checkBuild() {
  const mine = document.querySelector('meta[name="build"]')?.content;
  if (!mine || mine.startsWith('%') || location.protocol === 'file:') return;
  try {
    const response = await fetch('/build.json', { cache: 'no-store' });
    if (!response.ok) return;
    const { build } = await response.json();
    if (!build || build === mine) return;
    const guard = `reloaded:${location.pathname}`;
    if (sessionStorage.getItem(guard) === build) return;
    sessionStorage.setItem(guard, build);
    location.reload();
  } catch {
    // Offline or blocked: keep the page as it is.
  }
}
checkBuild();
addEventListener('pageshow', (event) => { if (event.persisted) checkBuild(); });

// ---------------------------------------------------------------- demos and frame sequences
async function mount(element) {
  try {
    if (element.dataset.sim) {
      const module = await import(`./plates/${element.dataset.sim}.js`);
      module.default(element);
    } else {
      const module = await import('./sequence.js');
      module.default(element);
    }
  } catch (error) {
    console.error('Could not start', element.dataset.sim || 'sequence', error);
    element.classList.add('is-failed');
  }
}

const pending = document.querySelectorAll('[data-sim], [data-seq]');
if (pending.length) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      mount(entry.target);
    }
  }, { rootMargin: '400px 0px' });
  pending.forEach((element) => observer.observe(element));
}

document.querySelectorAll('[data-print]').forEach((button) => {
  button.hidden = false;
  button.addEventListener('click', () => print());
});
