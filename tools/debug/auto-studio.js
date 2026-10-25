/**
 * Offer "Edit" on pages that ask for it: when a live <fx-fore studio> is on the page, or the URL
 * contains ?studio, a floating button appears in the upper right. It opens this very page in the Fore studio, which fetches the
 * page's own markup and edits that.
 *
 *   <fx-fore studio>                       studio shell found next to this file
 *   <fx-fore studio="/tools/studio.html">  studio shell at that URL
 *   ?studio                                the first <fx-fore>, studio shell next to this file
 *   ?studio=myForm                         the <fx-fore id="myForm">
 *
 * On a documentation page the form may sit in a <demo-snippet> template: the studio then opens that
 * example.
 *
 * Imported by the dev entry (index.js) only, never by index-build.js: the production bundle
 * contains no editor, so neither attribute nor parameter does anything there. They only decide
 * whether the button shows. They are not an authorization - saving has to be checked by whoever receives the page.
 * Without the attribute nothing is imported or added, so pages pay no price.
 */

const SHELL = new URL('../../demo/studio/index.html', import.meta.url).href;

function domReady() {
  if (document.readyState !== 'loading') return Promise.resolve();
  return new Promise(resolve =>
    document.addEventListener('DOMContentLoaded', resolve, { once: true }),
  );
}

function shellFor(fore) {
  return new URL(fore.getAttribute('studio') || SHELL, document.baseURI).href;
}

/** the examples of a documentation page: <demo-snippet><template><fx-fore> - the studio numbers them the same way */
const examples = () =>
  [...document.querySelectorAll('template')].filter(t => t.content.querySelector('fx-fore'));

/** every form of the page: the live ones, and the ones still waiting in an example's template */
function allFores() {
  return [
    ...document.querySelectorAll('fx-fore'),
    ...examples().flatMap(t => [...t.content.querySelectorAll('fx-fore')]),
  ];
}

/** the form to offer editing for: <fx-fore studio>, else the one ?studio / ?studio=id names */
function wantedFore() {
  const fores = allFores();
  const marked = fores.find(f => f.hasAttribute('studio'));
  if (marked) return marked;
  const params = new URLSearchParams(window.location.search);
  if (!params.has('studio')) return null;
  const id = params.get('studio');
  return (id ? fores.find(f => f.id === id) : fores[0]) ?? null;
}

/** which example of a documentation page holds the form (1-based), or null for an ordinary page */
function exampleOf(fore) {
  const list = examples();
  const host = list.find(t => t.content.contains(fore)) ?? fore.closest('demo-snippet')?.querySelector('template');
  const n = list.indexOf(host);
  return n < 0 ? null : n + 1;
}

function studioUrl(fore) {
  const url = new URL(shellFor(fore));
  const page = new URL(window.location.href);
  page.hash = '';
  page.searchParams.delete('studio');
  url.searchParams.set('open', page.href);
  const n = exampleOf(fore);
  if (n) url.searchParams.set('snippet', n);
  return url.href;
}

function addButton(fore) {
  if (document.querySelector('.fore-studio-edit')) return;
  const button = document.createElement('a');
  button.className = 'fore-studio-edit';
  button.href = studioUrl(fore);
  button.textContent = 'Edit';
  button.title = 'Edit this page in the Fore studio';
  button.style.cssText =
    'position:fixed;inset:12px 12px auto auto;margin:0;border:0;z-index:2147483000;padding:6px 14px;border-radius:999px;' +
    'background:#2563eb;color:#fff;font:600 13px system-ui,sans-serif;text-decoration:none;' +
    'box-shadow:0 2px 8px rgba(0,0,0,.25)';
  document.body.append(button);
  // the top layer sits above everything, including Fore's own messages in the same corner
  button.popover = 'manual';
  button.showPopover?.();
}

async function autoLoadStudio() {
  await domReady();
  const fore = wantedFore();
  if (fore) addButton(fore);
}

autoLoadStudio();
