/*
 * Fore Studio: edit the live page.
 *
 * The opened HTML file is parsed into a source document. That document is the only thing the user edits.
 * Every edit is a small command on it; the page in the iframe is re-materialized from the source after each
 * command. Every source element carries a data-fs id which the live copy inherits (repeat items are clones of
 * their template, so they carry it too). That id is how a click on the live page finds its source node.
 */
const $ = s => document.querySelector(s);
const frame = $('#frame');
const stage = $('.stage');
const tools = $('#tools');
const gear = $('#gear');
const pop = $('#pop');
const dlg = $('#props');
const form = $('#propsForm');

const THEME = await fetch(new URL('studio-theme.css?direct', import.meta.url)).then(r => r.text());
const LAYOUT = THEME.slice(THEME.indexOf('/* layout'));

/**
 * The text of a page or part. The dev server adds its own client script to every HTML file it serves, and a ?t=<time>
 * to the address of each module script; neither is part of the file and must not end up in a saved one.
 */
const pageText = text =>
  text
    .replace(/[ \t]*<script type="module" src="\/@vite\/client"><\/script>\r?\n?/, '')
    .replace(/(<script[^>]*\bsrc="[^"]*?)\?t=\d+(")/g, '$1$2');
/**
 * The dev server also rewrites inline module scripts into addresses of its own, which pageText cannot undo. It hands out
 * the file as it is when asked for it as a module.
 */
async function rawFile(url) {
  const raw = new URL(url);
  raw.search += `${raw.search ? '&' : '?'}raw&import`;
  const r = await fetch(raw);
  const found = r.ok && (await r.text()).match(/^export default (".*")/m);
  return found ? JSON.parse(found[1]) : null;
}
const fetchText = async url => {
  const r = await fetch(url);
  if (!r.ok) return null;
  const text = await r.text();
  return pageText((text.includes('/@vite/client') && (await rawFile(url))) || text);
};

const FORE_JS = new URL('../../index.js', location.href).href;
const FORE_CSS = new URL('../../resources/fore.css', location.href).href;

/**
 * A new page starts from a template page: a file of its own (template/page.html, or template/empty.html with
 * ?new=empty, or any page with ?template=<url>), so the new page has an address and relative files resolve. This
 * bare page is only for when that file cannot be fetched.
 */
const FALLBACK = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>New form</title></head>
<body>
<fx-fore>
    <fx-model>
        <fx-instance type="html">
            <data></data>
        </fx-instance>
    </fx-model>
    <fx-group class="fs-card"><h3>My form</h3></fx-group>
</fx-fore>
</body></html>`;

const state = {
  doc: null,
  name: 'untitled.html',
  base: null,
  edit: true,
  lens: false, // the data of the page is shown next to it (fx-lens)
  selected: null,
  cursor: null, // {id, mode}: where the next new thing goes
  undo: [],
  redo: [],
  counter: 0,
  saved: '', // what Save would have written when the page was opened or last saved
  loading: false, // the parts of a page are being fetched
  snippets: 0, // examples the opened page offered, when it was a documentation page
  loads: 0, // how often the page frame finished loading: tests wait on it after each edit
};
let dragging = null; // {type:'new', kind} | {type:'move', id}
let hoverId = null;
let drop = null; // {id, mode}
let blobUrl = null;

/* ---------- source document helpers ---------- */

function* elements(root) {
  for (const el of root.querySelectorAll('*')) {
    yield el;
    if (el.localName === 'template') yield* elements(el.content);
  }
}

function assignIds() {
  for (const el of elements(state.doc.documentElement)) {
    if (!el.hasAttribute('data-fs')) el.setAttribute('data-fs', `n${++state.counter}`);
    else state.counter = Math.max(state.counter, Number(el.getAttribute('data-fs').slice(1)) || 0);
  }
}

function fresh(el) {
  el.setAttribute('data-fs', `n${++state.counter}`);
  for (const d of elements(el)) d.setAttribute('data-fs', `n${++state.counter}`);
  return el;
}

const findById = id => {
  for (const el of elements(state.doc.documentElement)) if (el.getAttribute('data-fs') === id) return el;
  return null;
};
const formOf = node => {
  for (let n = node; n; n = up(n)) if (n.localName === 'fx-fore') return n;
  return null;
};
let scope = null; // the form an edit is about, while the selection cannot say it (see inForm)

/**
 * The form being worked on. A page can have several, each with data and rules of its own: it is the one of the selected
 * element, else the first.
 */
const rootFore = () => scope ?? formOf(state.selected && findById(state.selected)) ?? state.doc.querySelector('fx-fore');

/** runs fn for the given form */
function inForm(fore, fn) {
  const before = scope;
  scope = fore;
  try {
    return fn();
  } finally {
    scope = before;
  }
}

/** parent in the source tree, stepping out of a <template>'s content fragment */
function up(n) {
  const p = n.parentNode;
  if (!p) return null;
  if (p.nodeType === 11) {
    for (const t of elements(state.doc.documentElement)) if (t.localName === 'template' && t.content === p) return t;
    return null;
  }
  return p.nodeType === 1 ? p : null;
}

/** is target the node itself or somewhere below it? (Node.contains() stops at <template> content, which repeats use) */
function isInside(node, target) {
  for (let n = target; n; n = up(n)) if (n === node) return true;
  return false;
}

const childrenHost = el => {
  if (el.localName === 'fx-repeat') {
    const t = [...el.children].find(c => c.localName === 'template');
    if (t) return t.content;
  }
  return el;
};

const UI = new Set(['fx-control', 'fx-output', 'fx-trigger', 'fx-group', 'fx-repeat', 'fx-switch', 'fx-case', 'fx-upload']);
const TEXTY = /^(h[1-6]|p)$/;
const BLOCK = /^(div|section|details|dialog|fieldset|header|footer|main|article|aside|nav)$/;
const selectable = el => !!el && el.localName !== 'fx-fore' && (UI.has(el.localName) || TEXTY.test(el.localName) || BLOCK.test(el.localName));
const isContainer = el => ['fx-fore', 'fx-group', 'fx-repeat', 'fx-case'].includes(el.localName) || BLOCK.test(el.localName);

function kindName(el) {
  if (el.localName === 'fx-fore') return 'Form';
  if (el.localName === 'fx-control') return 'Field';
  if (el.localName === 'fx-group') return el.classList.contains('fs-repeat') ? 'Repeat' : 'Group';
  if (el.localName === 'fx-repeat') return 'Repeat row';
  if (el.localName === 'fx-switch') return 'Switch';
  if (el.localName === 'fx-case') return 'Case';
  if (el.localName === 'details') return 'Details';
  if (el.localName === 'dialog') return 'Dialog';
  if (el.localName === 'fx-upload') return 'Upload';
  if (el.localName === 'section') return 'Section';
  if (el.localName === 'fx-trigger') return 'Button';
  if (el.localName === 'fx-output') return 'Output';
  if (TEXTY.test(el.localName)) return el.localName === 'p' ? 'Paragraph' : 'Heading';
  return el.localName;
}

/* ---------- includes: parts that live in other files ---------- */

/**
 * An fx-include with a src loads markup from another file when the page runs. To edit it, the studio fetches the same
 * file when the page is opened and puts the content into the source as the include's <template data-fs-part="src">,
 * so it is edited like anything else. A saved page has the include as it was; each changed part is written back to its
 * own file (partFiles).
 */
const isPartTemplate = e => e?.localName === 'template' && e.hasAttribute('data-fs-part');
const partCache = new Map(); // url -> text of the part file as it was when the page was opened

/** the nodes Fore puts into an include (fx-include.js, _loadExternalFragment), and how to put edited ones back */
function partNodes(partDoc, selector) {
  if (selector) {
    const el = partDoc.querySelector(selector);
    return el ? { nodes: [el], put: n => el.replaceWith(...n) } : null;
  }
  const tpl = partDoc.body.querySelector(':scope > template');
  if (tpl) return { nodes: [...tpl.content.childNodes], put: n => tpl.content.replaceChildren(...n) };
  const roots = [...partDoc.body.children];
  if (roots.length === 1) return { nodes: roots, put: n => roots[0].replaceWith(...n) };
  return { nodes: [...partDoc.body.childNodes], put: n => partDoc.body.replaceChildren(...n) };
}

async function expandIncludes(root, base, depth = 0, seen = []) {
  if (depth > 5) return;
  const list = [...elements(root)].filter(e => e.localName === 'fx-include' && e.hasAttribute('src') && !e.querySelector(':scope > template'));
  for (const inc of list) {
    const src = inc.getAttribute('src');
    let url;
    try {
      url = new URL(src, base);
    } catch (e) {
      continue;
    }
    if (url.origin !== location.origin || seen.includes(url.href)) continue;
    if (!partCache.has(url.href)) {
      partCache.set(url.href, await fetchText(url).catch(() => null));
    }
    const text = partCache.get(url.href);
    const found = text == null ? null : partNodes(new DOMParser().parseFromString(text, 'text/html'), inc.getAttribute('selector'));
    if (!found) continue;
    const owner = inc.ownerDocument;
    const t = owner.createElement('template');
    t.setAttribute('data-fs-part', src);
    t.content.append(...found.nodes.map(n => owner.importNode(n, true)));
    inc.append(t);
    await expandIncludes(t.content, base, depth + 1, [...seen, url.href]);
  }
}

/** the part a node is saved in, as the include's src, or null for the page itself */
function partOf(el) {
  for (let n = el; n; n = up(n)) if (isPartTemplate(n)) return n.getAttribute('data-fs-part');
  return null;
}

/** edited content of a part as clean nodes: no studio ids, nested includes back to plain includes */
function cleanNodes(fragment, doc) {
  const holder = doc.createElement('div');
  holder.append(...[...fragment.childNodes].map(n => doc.importNode(n, true)));
  for (const t of [...elements(holder)].filter(isPartTemplate)) t.remove();
  for (const e of elements(holder)) e.removeAttribute('data-fs');
  return [...holder.childNodes];
}

function renderPart(text, replacements) {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  for (const r of replacements) {
    const found = partNodes(doc, r.selector);
    if (found && r.nodes) found.put(r.nodes.map(n => doc.importNode(n, true)));
  }
  if (/<(html|head|body)[\s>]/i.test(text)) return `${/^\s*<!doctype/i.test(text) ? '<!DOCTYPE html>\n' : ''}${doc.documentElement.outerHTML}\n`;
  // a fragment file: only what is in the body, and the comments in front of it
  const lead = [...doc.childNodes].filter(n => n.nodeType === 8).map(c => `<!--${c.data}-->\n`).join('');
  return lead + doc.body.innerHTML;
}

/** every file the page pulls in through includes, with the text it would be saved as and whether that changed */
function partFiles() {
  const byUrl = new Map();
  for (const t of elements(state.doc.documentElement)) {
    if (!isPartTemplate(t)) continue;
    const src = t.getAttribute('data-fs-part');
    const url = new URL(src, state.base).href;
    if (!byUrl.has(url)) byUrl.set(url, []);
    byUrl.get(url).push({ src, selector: t.parentElement.getAttribute('selector'), nodes: cleanNodes(t.content, state.doc) });
  }
  return [...byUrl].map(([url, list]) => {
    const original = partCache.get(url);
    const unchanged = renderPart(original, list.map(x => ({ selector: x.selector, nodes: null })));
    const text = renderPart(original, list);
    return { src: list[0].src, url, name: url.split('/').pop(), text, changed: text !== unchanged };
  });
}

function serialize(clean) {
  const c = state.doc.documentElement.cloneNode(true);
  if (clean) for (const t of [...elements(c)].filter(isPartTemplate)) t.remove(); // the parts are saved in their own files
  if (clean) for (const el of elements(c)) el.removeAttribute('data-fs');
  if (clean) c.removeAttribute('data-fs');
  // only the saved file ends in a newline: in a snapshot it would be parsed back into the body on every undo
  return `<!DOCTYPE html>\n${c.outerHTML}${clean ? '\n' : ''}`;
}

/* ---------- instance (the data behind the page) ---------- */

const SIMPLE = /^[A-Za-z_][\w.-]*(\/[A-Za-z_][\w.-]*)*$/;
const slug = s =>
  (s || 'field')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, 'f$1') || 'field';

function defaultInstance() {
  const fore = rootFore();
  let model = [...fore.children].find(c => c.localName === 'fx-model');
  if (!model) {
    model = state.doc.createElement('fx-model');
    fore.prepend(fresh(model));
  }
  let inst =
    model.querySelector(':scope > fx-instance:not([id])') ||
    model.querySelector(':scope > fx-instance[id="default"]') ||
    model.querySelector(':scope > fx-instance');
  if (!inst) {
    inst = state.doc.createElement('fx-instance');
    inst.setAttribute('type', 'html');
    model.prepend(inst);
    inst.append(state.doc.createElement('data'));
    fresh(inst);
  }
  if (inst.hasAttribute('src') || !['xml', 'html'].includes(inst.getAttribute('type') || 'xml')) return null;
  if (!inst.firstElementChild) inst.append(fresh(state.doc.createElement('data')));
  return inst;
}

/** what to tell about a field or repeat whose data is loaded from a file: the studio creates nothing there */
function externalDataHint() {
  return rootFore().hasAttribute('create-nodes')
    ? 'The data of this page is loaded from a file. The node is created when the form runs.'
    : 'The data of this page is loaded from a file, so nothing is created here. Use the name of a node it has.';
}

/** the refs of el and its ancestors, outermost first */
function refChain(el) {
  const refs = [];
  for (let n = el; n && n.localName !== 'fx-fore'; n = up(n)) {
    if (n.hasAttribute('ref') && ['fx-group', 'fx-repeat', 'fx-control', 'fx-output', 'fx-switch', 'fx-upload'].includes(n.localName)) {
      refs.unshift(n.getAttribute('ref'));
    }
  }
  return refs;
}

/** the instance nodes a control placed in `parent` is evaluated against; created on the way if missing */
function contextNodes(parent) {
  const inst = defaultInstance();
  if (!inst) return null;
  let nodes = [inst.firstElementChild];
  for (const ref of refChain(parent)) {
    if (ref === '.' || ref === '') continue;
    if (!SIMPLE.test(ref)) return null;
    for (const seg of ref.split('/')) {
      nodes = nodes.flatMap(n => {
        const hit = [...n.children].filter(c => c.localName === seg.toLowerCase());
        if (hit.length) return hit;
        const k = state.doc.createElement(seg);
        n.append(k);
        return [k];
      });
    }
  }
  return nodes;
}

/** adds a uniquely named child to every context node and returns the name, or null if the data can't be edited */
function addDataNode(parent, wanted, children = []) {
  const nodes = contextNodes(parent);
  if (!nodes) return null;
  let name = slug(wanted);
  const taken = new Set(nodes[0] ? [...nodes[0].children].map(c => c.localName) : []);
  for (let i = 2; taken.has(name); i++) name = `${slug(wanted)}${i}`;
  for (const n of nodes) {
    const k = state.doc.createElement(name);
    for (const c of children) k.append(state.doc.createElement(c));
    n.append(k);
  }
  return name;
}

/** path of a control's data node from the instance root, or null if it isn't a plain path */
function absRef(el) {
  const refs = refChain(el);
  if (!refs.length || refs.some(r => r !== '.' && !SIMPLE.test(r))) return null;
  return refs.filter(r => r !== '.' && r !== '').join('/');
}

/**
 * Every fx-bind of the model with the data path it is about. A nested bind is relative to the one around it, and one
 * with ref="." says more about the same data. The path is null where a ref is not a plain one.
 */
function bindPaths() {
  const out = [];
  const walk = (parent, base) => {
    for (const bind of [...parent.children].filter(c => c.localName === 'fx-bind')) {
      const written = (bind.getAttribute('ref') || '.').trim();
      const ref = written.replace(/^instance\((?:'default'|"default")?\)\/?/, '');
      const from = ref === written ? base : ''; // instance() starts over at the root
      const self = ref === '.' || ref === '';
      const path = from !== null && (self || SIMPLE.test(ref)) ? [from, self ? '' : ref].filter(Boolean).join('/') : null;
      out.push({ bind, path });
      walk(bind, path);
    }
  };
  if (modelOf()) walk(modelOf(), '');
  return out;
}

/** the binds about a data path, outer ones first */
const bindsAt = path => bindPaths().filter(x => x.path === path).map(x => x.bind);
const bindsOf = el => (absRef(el) ? bindsAt(absRef(el)) : []);

/** where a rule is read and written: the bind that already says it (the outer one wins, as in Fore), else the first */
const ruleBind = (list, name) => list.find(b => b.hasAttribute(name)) ?? list[0];

const isEmptyBind = b => !b.children.length && b.getAttributeNames().every(a => a === 'ref' || a === 'data-fs');

function addBind(path) {
  const bind = fresh(state.doc.createElement('fx-bind'));
  bind.setAttribute('ref', path);
  modelOf().append(bind);
  return bind;
}

function pretty(el, depth = 0) {
  const pad = '  '.repeat(depth);
  const kids = [...el.children];
  if (!kids.length) return `${pad}<${el.localName}>${el.textContent}</${el.localName}>\n`;
  return `${pad}<${el.localName}>\n${kids.map(k => pretty(k, depth + 1)).join('')}${pad}</${el.localName}>\n`;
}

/* ---------- theme ---------- */

/** the page carries its own style: the full theme, or just the layout classes when the theme is off */
function setTheme(on) {
  const fore = rootFore();
  fore.classList.toggle('fs-theme', on);
  if (!on && !fore.getAttribute('class')) fore.removeAttribute('class');
  let st = state.doc.getElementById('fs-theme');
  if (!st) {
    st = state.doc.createElement('style');
    st.id = 'fs-theme';
    state.doc.head.append(st);
  }
  st.textContent = `\n${on ? THEME : LAYOUT}`;
}
const hasTheme = () => !!rootFore()?.classList.contains('fs-theme');
const ensureLayout = () => state.doc.getElementById('fs-theme') || setTheme(hasTheme());

/* ---------- commands ---------- */

function snapshot() {
  state.undo.push(serialize(false));
  if (state.undo.length > 100) state.undo.shift();
  state.redo = [];
}

function commit(fn, select) {
  snapshot();
  fn();
  if (select !== undefined) state.selected = select;
  render();
}

function restore(html) {
  state.doc = new DOMParser().parseFromString(html, 'text/html');
}

function undo() {
  if (!state.undo.length) return;
  state.redo.push(serialize(false));
  restore(state.undo.pop());
  render();
}
function redo() {
  if (!state.redo.length) return;
  state.undo.push(serialize(false));
  restore(state.redo.pop());
  render();
}

const input = type => `<input class="widget" type="${type}">`;
const WIDGETS = {
  text: null,
  textarea: '<textarea class="widget"></textarea>',
  number: input('number'),
  email: input('email'),
  password: input('password'),
  tel: input('tel'),
  url: input('url'),
  date: input('date'),
  time: input('time'),
  'datetime-local': input('datetime-local'),
  month: input('month'),
  checkbox: input('checkbox'),
  radio: '<fx-items></fx-items>', // the radios in it come from setChoices
  select: '<select class="widget"><option></option><option>Option 1</option><option>Option 2</option></select>',
  range: input('range'),
  color: input('color'),
};
const DEFAULT_LABEL = {
  text: 'Text', number: 'Number', date: 'Date', textarea: 'Notes', checkbox: 'Option', select: 'Choice', radio: 'Choice',
  email: 'Email', password: 'Password', tel: 'Phone', url: 'Web address', time: 'Time', 'datetime-local': 'Date and time',
  month: 'Month', range: 'Range', color: 'Color',
};

/** the element of a control the user works with */
const widgetOf = ctrl =>
  [...ctrl.children].find(c => c.classList.contains('widget')) ??
  [...ctrl.children].find(c => /^(input|select|textarea)$/.test(c.localName)) ??
  ctrl.querySelector(':scope > fx-items input');

/** can HTML itself say this for that kind of input? Where not, an fx-bind has to. */
const canNative = (type, name) => {
  if (!(type in WIDGETS)) return false;
  if (name === 'readonly') return !['checkbox', 'radio', 'select', 'range', 'color'].includes(type);
  return !['range', 'color'].includes(type);
};

function setNative(ctrl, name, on) {
  let w = widgetOf(ctrl);
  if (!w && on) ctrl.append((w = el(input('text'))));
  w?.toggleAttribute(name, on);
}

function el(html) {
  const t = state.doc.createElement('template');
  t.innerHTML = html.trim();
  return fresh(t.content.firstElementChild);
}

/** the Fore elements that may stand directly in a form; everything else is in one of them */
const OUTERMOST = new Set(['fx-group', 'fx-repeat', 'fx-switch']);

/**
 * Puts node at target. The outermost user interface elements of a form are an fx-group, fx-repeat or fx-switch: a field,
 * output or button that would land directly in the form gets an fx-group of its own around it. (Plain HTML such as
 * headings and paragraphs may stand anywhere.)
 */
function place(node, target, mode) {
  const toForm = (mode === 'into' ? target : target.parentElement)?.localName === 'fx-fore';
  if (toForm && UI.has(node.localName) && !OUTERMOST.has(node.localName)) {
    const group = el('<fx-group></fx-group>');
    group.append(node);
    node = group;
  }
  if (mode === 'before') target.before(node);
  else if (mode === 'after') target.after(node);
  else if (target.localName === 'fx-fore') target.append(node);
  else childrenHost(target).append(node);
}

const radiosOf = ctrl => [...ctrl.querySelectorAll(':scope > fx-items input[type="radio"]')];

/** the choices of a select or of radios; simple: only plain ones, no values of their own or from data */
function choicesOf(ctrl) {
  const radios = radiosOf(ctrl);
  if (radios.length) {
    const labels = radios.map(r => (r.parentElement.localName === 'label' ? r.parentElement.textContent.trim() : null));
    return {
      simple: labels.every((l, i) => l !== null && radios[i].getAttribute('value') === slug(l)),
      items: labels.map((l, i) => l ?? radios[i].getAttribute('value')),
    };
  }
  const sel = [...ctrl.children].find(c => c.classList.contains('widget') && c.localName === 'select');
  if (!sel) return null;
  const opts = [...sel.children].filter(c => c.localName === 'option');
  return {
    simple: sel.children.length === opts.length && opts.every(o => !o.hasAttribute('value') || o.getAttribute('value') === o.textContent.trim() || o.getAttribute('value') === ''),
    items: opts.map(o => o.textContent.trim()).filter(Boolean),
  };
}

function setChoices(ctrl, text) {
  const items = text.split(',').map(t => t.trim()).filter(Boolean);
  const list = childOf(ctrl, 'fx-items');
  if (list) {
    const first = radiosOf(ctrl)[0];
    // radios belong together by their name; in the rows of a repeat each row needs a name of its own
    let name = first?.getAttribute('name');
    if (!name) {
      name = `radio${++state.counter}`;
      for (let n = up(ctrl); n; n = up(n)) if (n.localName === 'fx-repeat') name = `radio${state.counter}-{count(preceding::*)}`;
    }
    const required = !!first?.hasAttribute('required');
    list.replaceChildren(...items.map((t, i) => {
      const label = el(`<label><input type="radio"> </label>`);
      const radio = label.querySelector('input');
      radio.setAttribute('name', name);
      radio.setAttribute('value', slug(t));
      if (required && !i) radio.setAttribute('required', '');
      label.append(t);
      return label;
    }));
    return;
  }
  const sel = [...ctrl.children].find(c => c.classList.contains('widget') && c.localName === 'select');
  if (!sel) return;
  const options = items.map(t => {
    const o = el('<option></option>');
    o.textContent = t;
    return o;
  });
  sel.replaceChildren(el('<option></option>'), ...options);
}

function setWidget(ctrl, type) {
  widgetOf(ctrl)?.closest('fx-items')?.remove();
  for (const w of [...ctrl.children]) if (w.classList.contains('widget') || w === widgetOf(ctrl) || w.localName === 'fx-items') w.remove();
  if (!WIDGETS[type]) return;
  ctrl.append(el(WIDGETS[type]));
  if (type === 'radio') setChoices(ctrl, 'Option 1, Option 2');
}

const REPEAT_HTML = `<fx-group class="fs-repeat"><fx-repeat><template>
        <fx-control ref="text"><label>Text</label></fx-control>
        <fx-trigger><button>Remove</button><fx-delete ref="."></fx-delete></fx-trigger>
      </template></fx-repeat>
      <fx-trigger><button>Add</button><fx-insert></fx-insert></fx-trigger></fx-group>`;

const casesOf = sw => [...sw.children].filter(c => c.localName === 'fx-case');

/** the buttons that do nothing but switch to a case */
const togglesOf = sw =>
  [...sw.children].filter(t => t.localName === 'fx-trigger' && t.querySelector('fx-toggle') && [...t.children].every(k => ['button', 'fx-toggle'].includes(k.localName)));

const buttonOf = (sw, c) => togglesOf(sw).find(t => t.querySelector(`fx-toggle[case="${c.id}"]`));

/** a case is worth keeping when it holds more than its heading and messages */
const caseHasContent = c =>
  [...c.childNodes].some(n => (n.nodeType === 1 ? !/^(h[1-6]|fx-message)$/.test(n.localName) : n.nodeType === 3 && !!n.nodeValue.trim()));

/**
 * Brings a switch to n cases, with a button for each or none. Cases are added and taken off at the end, with the button
 * of each; what stays is left as it is.
 */
function adjustSwitch(sw, n, buttons) {
  for (const c of casesOf(sw).slice(n)) {
    buttonOf(sw, c)?.remove();
    c.remove();
  }
  const cases = casesOf(sw);
  const tag = `sw${++state.counter}`;
  while (cases.length < n) {
    const k = cases.length + 1;
    const c = el(`<fx-case id="${tag}-${k}"${sw.hasAttribute('ref') ? ` name="page${k}"` : ''}><h3>Page ${k}</h3></fx-case>`);
    if (cases.length) cases.at(-1).after(c);
    else sw.append(c);
    cases.push(c);
  }
  if (!buttons) {
    for (const t of togglesOf(sw)) t.remove();
    return;
  }
  cases.forEach((c, i) => {
    if (!c.id) c.setAttribute('id', `${tag}-c${i + 1}`);
    if (buttonOf(sw, c)) return;
    const heading = [...c.children].find(h => /^h[1-6]$/.test(h.localName))?.textContent.trim();
    const t = el(`<fx-trigger><button></button><fx-toggle case="${c.id}"></fx-toggle></fx-trigger>`);
    t.querySelector('button').textContent = heading || `Page ${i + 1}`;
    const last = togglesOf(sw).at(-1);
    if (last) last.after(t);
    else sw.prepend(t);
  });
}

/** a switch of n cases, with a button for each when wanted. The ids tie the buttons to their cases. */
function switchHtml(n, buttons) {
  const tag = `sw${++state.counter}`;
  const ids = Array.from({ length: n }, (_, i) => `${tag}-${i + 1}`);
  return `<fx-switch>${buttons ? ids.map((id, i) => `<fx-trigger><button>Page ${i + 1}</button><fx-toggle case="${id}"></fx-toggle></fx-trigger>`).join('') : ''}${ids.map((id, i) => `<fx-case id="${id}"${i ? '' : ' selected="true"'}><h3>Page ${i + 1}</h3></fx-case>`).join('')}</fx-switch>`;
}

/** puts a new element into the source. Its data and refs are only created when the dialog is applied. */
function insertNew(kind, target, mode) {
  let node;
  if (WIDGETS[kind] !== undefined) {
    node = el(`<fx-control><label>${DEFAULT_LABEL[kind]}</label></fx-control>`);
    setWidget(node, kind);
  } else if (kind === 'cols2' || kind === 'cols3') {
    node = el(`<fx-group class="fs-cols-${kind.slice(4)}"></fx-group>`);
    ensureLayout();
  } else if (kind === 'group') node = el('<fx-group class="fs-card"><h3>Group</h3></fx-group>');
  else if (kind === 'section') node = el('<section><h3>Section</h3></section>');
  else if (kind === 'details') node = el('<details><summary>Details</summary></details>');
  else if (kind === 'switch') node = el(switchHtml(2, true));
  else if (kind === 'tabs') {
    node = el(switchHtml(2, true));
    node.setAttribute('appearance', 'tabs');
  } else if (kind === 'upload') node = el('<fx-upload><label>Upload</label></fx-upload>');
  else if (kind === 'dialog') {
    const id = freeId('dialog');
    node = el(`<dialog id="${id}"><h3>Dialog</h3><fx-trigger><button>Close</button><fx-hide dialog="${id}"></fx-hide></fx-trigger></dialog>`);
    place(node, target, mode);
    place(el(`<fx-trigger><button>Open dialog</button><fx-show dialog="${id}"></fx-show></fx-trigger>`), node, 'before');
    return node;
  }
  else if (kind === 'button') node = el('<fx-trigger><button>Button</button></fx-trigger>');
  else if (kind === 'output') node = el('<fx-output><label slot="label">Output</label></fx-output>');
  else if (kind === 'heading') node = el('<h2>Heading</h2>');
  else if (kind === 'paragraph') node = el('<p>Some text</p>');
  else if (kind === 'repeat') node = el(REPEAT_HTML);
  place(node, target, mode);
  if (kind === 'radio') {
    // the name of the radios depends on where they stand
    for (const r of radiosOf(node)) r.removeAttribute('name');
    setChoices(node, 'Option 1, Option 2');
  }
  return node;
}

/** creates the sample data for a repeat: <items><item><text/></item></items> */
function finishRepeat(node, wanted, picked) {
  if (picked) {
    // rows the data already has: bind to them, with a field for each value of a row
    const rows = node.querySelector('fx-repeat');
    rows.setAttribute('ref', picked.value);
    node.querySelector('fx-insert').setAttribute('ref', picked.value);
    const fields = (picked.kids.length ? picked.kids : ['.']).map(ref => {
      const field = el('<fx-control><label></label></fx-control>');
      field.setAttribute('ref', ref);
      field.querySelector('label').textContent = ref === '.' ? 'Value' : ref.replace(/^[?@]/, '');
      return field;
    });
    childrenHost(rows).querySelector('fx-control').replaceWith(...fields);
    return;
  }
  // wanted is the ref of the repeat, collection/item (just a collection name means item rows)
  const [collWanted, itemWanted = 'item'] = (wanted || 'items/item').trim().split('/');
  const item = slug(itemWanted);
  const coll = addDataNode(up(node), collWanted, [item]);
  if (!coll) {
    // the data is loaded from a file: the rows are bound to the collection the form is meant to have
    const ref = `${collWanted}/${itemWanted}`;
    node.querySelector('fx-repeat').setAttribute('ref', ref);
    node.querySelector('fx-insert').setAttribute('ref', ref);
    return;
  }
  for (const items of contextNodes(up(node)).flatMap(n => [...n.children]).filter(c => c.localName === coll)) {
    items.firstElementChild.append(state.doc.createElement('text'));
  }
  node.querySelector('fx-repeat').setAttribute('ref', `${coll}/${item}`);
  node.querySelector('fx-insert').setAttribute('ref', `${coll}/${item}`);
}

function moveTo(id, target, mode) {
  const node = findById(id);
  if (!node || isInside(node, target)) return;
  // fields keep their data when they change place: remember what they were bound to before the move
  const ctrls = [node, ...elements(node)].filter(c => c.localName === 'fx-control' && /^[A-Za-z_][\w.-]*$/.test(c.getAttribute('ref') || ''));
  const from = formOf(node);
  const before = inForm(from, () => new Map(ctrls.map(c => [c, { chain: refChain(up(c)).join('/'), binds: bindsOf(c), abs: absRef(c) }])));
  place(node, target, mode);
  const to = formOf(node);
  for (const c of ctrls) {
    const old = before.get(c);
    inForm(to, () => {
      // a different data context: the field gets its own new node there (never silently shares another field's)
      if (to !== from || refChain(up(c)).join('/') !== old.chain) {
        const name = addDataNode(up(c), c.getAttribute('ref'));
        if (name) c.setAttribute('ref', name);
      }
      const abs = absRef(c);
      if (abs && (to !== from || abs !== old.abs)) {
        // a nested bind says where it belongs by where it stands: it comes out to the model, with what is in it
        for (const b of old.binds.filter(b => !old.binds.some(o => o !== b && o.contains(b)))) {
          if (b.parentElement !== modelOf()) modelOf().append(b);
          b.setAttribute('ref', abs);
        }
      }
    });
    if (old.abs && (to !== from || absRef(c) !== old.abs)) inForm(from, () => dataPathsOfPath(old.abs).forEach(dropUnusedData));
  }
}

/** the data path a field, output, group or repeat is bound to, from the instance root; null if not a plain path */
function chainPath(x) {
  const refs = refChain(x).filter(r => r !== '.' && r !== '');
  return refs.length && refs.every(r => SIMPLE.test(r)) ? refs.join('/') : null;
}

/** is anything in the page still bound to this path, or to something below it? */
function pathUsed(abs) {
  return [...elements(state.doc.documentElement)].some(x => {
    const bound = ['fx-control', 'fx-output', 'fx-group', 'fx-repeat', 'fx-switch', 'fx-upload'].includes(x.localName);
    if (!(bound || ['fx-setvalue', 'fx-insert', 'fx-delete'].includes(x.localName)) || !x.hasAttribute('ref')) return false;
    if (formOf(x) !== rootFore()) return false;
    // the ref of an action counts from where its button stands
    const p = bound ? chainPath(x) : [chainPath(up(x)), x.getAttribute('ref')].filter(r => r && r !== '.').join('/');
    return p && (p === abs || p.startsWith(`${abs}/`));
  });
}

/** removes the data at a path once nothing is bound to it, as long as that doesn't take other data with it */
function dropUnusedData(abs) {
  if (pathUsed(abs)) return;
  const inst = defaultInstance();
  if (!inst) return;
  let nodes = [inst.firstElementChild];
  for (const seg of abs.split('/')) nodes = nodes.flatMap(n => [...n.children].filter(k => k.localName === seg.toLowerCase()));
  for (const n of nodes) if (!n.children.length) n.remove();
}

/** a path and the parents above it, deepest first */
const dataPathsOfPath = abs => abs.split('/').map((_, i, a) => a.slice(0, a.length - i).join('/'));

/** data paths of everything bound inside node, deepest first, with the parents they leave empty */
function dataPathsOf(node) {
  const all = new Set();
  for (const x of [node, ...elements(node)]) {
    const p = x.hasAttribute?.('ref') && ['fx-control', 'fx-output', 'fx-group', 'fx-repeat', 'fx-upload'].includes(x.localName) ? chainPath(x) : null;
    if (!p) continue;
    const segs = p.split('/');
    for (let i = segs.length; i > 0; i--) all.add(segs.slice(0, i).join('/'));
  }
  return [...all].sort((a, b) => b.split('/').length - a.split('/').length);
}

function nudge(id, dir) {
  const node = findById(id);
  if (!node) return;
  const sib = dir < 0 ? node.previousElementSibling : node.nextElementSibling;
  if (!sib || sib.localName === 'fx-model') return;
  commit(() => (dir < 0 ? sib.before(node) : sib.after(node)));
}

function remove(id) {
  const node = findById(id);
  if (!node) return;
  // collect before removing: what the element was bound to, so data and rules can follow it
  const paths = dataPathsOf(node);
  const fore = formOf(node);
  commit(() => inForm(fore, () => {
    // the button that switched to a case is of no use without it
    if (node.localName === 'fx-case' && node.parentElement?.localName === 'fx-switch') buttonOf(node.parentElement, node)?.remove();
    for (const d of [node, ...elements(node)].filter(x => x.localName === 'dialog' && x.id)) {
      for (const t of [...elements(fore)].filter(x => x.localName === 'fx-trigger' && !isInside(node, x))) {
        const does = actionsOf(t);
        if (does.length && does.every(a => ['fx-show', 'fx-hide'].includes(a.localName) && a.getAttribute('dialog') === d.id)) t.remove();
      }
    }
    node.remove();
    for (const p of paths) {
      dropUnusedData(p);
      // inner ones first; a bind that still holds binds for other data stays
      if (!pathUsed(p)) for (const b of bindsAt(p).reverse()) if (!b.querySelector('fx-bind')) b.remove();
    }
  }), null);
}

/* ---------- rendering ---------- */

/**
 * A copy of a repeat's template to look at: layout only. Its controls are not bound to anything (their refs are meant
 * for a row, and would be evaluated against the wrong node), and a repeat inside it is a plain box with its template.
 * It keeps the studio's ids, so that a click in it finds the source element.
 */
function templateCopy(t) {
  const box = t.ownerDocument.createElement('div');
  box.className = 'fs-template';
  box.append(...[...t.content.childNodes].map(n => n.cloneNode(true)));
  for (let inner; (inner = box.querySelector('fx-repeat')); ) {
    const tpl = [...inner.children].find(k => k.localName === 'template');
    inner.replaceWith(tpl ? templateCopy(tpl) : t.ownerDocument.createElement('div'));
  }
  for (const e of box.querySelectorAll('*')) {
    for (const a of ['ref', 'bind', 'as', 'context', 'src', 'initial', 'value', 'nodeset']) e.removeAttribute(a);
  }
  return box;
}

function buildHtml() {
  const c = state.doc.documentElement.cloneNode(true);
  for (const n of c.querySelectorAll('script[src], link[href]')) {
    const u = n.getAttribute('src') || n.getAttribute('href');
    if (/(^|\/)(index|fore|fore-dev)\.js(\?|$)/.test(u) || /(^|\/)fore\.css(\?|$)/.test(u)) n.remove();
  }
  // a form that waits for an event (init-on, wait-for) would stay empty while editing: show it right away.
  // Only in the copy that is shown; the page keeps the attributes, and preview mode behaves like the original.
  if (state.edit) for (const f of c.querySelectorAll('fx-fore')) for (const a of ['init-on', 'init-on-target', 'wait-for']) f.removeAttribute(a);
  // an include whose content is in the source shows that content right away, and does not fetch it again
  for (const inc of [...elements(c)].filter(e => e.localName === 'fx-include' && [...e.children].some(isPartTemplate))) {
    for (const a of ['src', 'selector', 'event', 'target', 'reload']) inc.removeAttribute(a);
    inc.setAttribute('immediate', '');
  }
  // A repeat shows its template once: the first row stands for it (the rows after it only repeat it). A repeat without
  // rows shows a copy of the template instead, placed last so that a row, when there is one, is found first.
  if (state.edit) {
    for (const r of [...elements(c)].filter(e => e.localName === 'fx-repeat')) {
      const t = [...r.children].find(k => k.localName === 'template');
      if (!t) continue;
      r.append(templateCopy(t));
    }
  }
  // collapsed sections hide what is to be edited; clicks are blocked in edit mode, so they could not be opened
  if (state.edit) for (const d of [...elements(c)].filter(e => ['details', 'dialog'].includes(e.localName))) d.setAttribute('open', '');
  if (state.lens) {
    // the data viewer is part of the shown copy only. The studio's own ids are no business of the data.
    for (const n of c.querySelectorAll('fx-instance *')) n.removeAttribute('data-fs');
    c.querySelector('body').append(state.doc.createElement('fx-lens'));
  }
  // pages hide themselves with [unresolved] until a script of theirs takes it off, and an example has lost that script
  for (const e of c.querySelectorAll('[unresolved]')) e.removeAttribute('unresolved');
  const head = c.querySelector('head');
  if (state.edit) {
    // an alert() of the page (Fore raises one when data cannot be loaded) would block the studio, again after every edit
    const quiet = state.doc.createElement('script');
    quiet.textContent = 'window.alert = message => parent.__studioNotice(String(message));';
    head.prepend(quiet);
    // Nothing in the page needs the focus while it is edited. A component that takes it when it is ready (an editor for
    // source or text) would take it out of the studio's dialog, and what is typed there would be lost.
    const hands = state.doc.createElement('script');
    hands.textContent = 'HTMLElement.prototype.focus = () => {};';
    head.prepend(hands);
    for (const e of [...elements(c)].filter(e => e.hasAttribute('autofocus'))) e.removeAttribute('autofocus');
  }
  // The studio rebuilds the page on every change. A page that asks before it is left (show-confirmation, or a script of
  // its own) would ask each time, and saying no keeps the old rendering of a source that has changed. This listener
  // comes first and keeps the others from hearing about it.
  const stay = state.doc.createElement('script');
  stay.textContent = "addEventListener('beforeunload', e => e.stopImmediatePropagation(), true);";
  head.prepend(stay);
  if (state.base) {
    const b = state.doc.createElement('base');
    b.setAttribute('href', state.base);
    head.prepend(b);
  }
  const css = state.doc.createElement('link');
  css.rel = 'stylesheet';
  css.href = FORE_CSS;
  const js = state.doc.createElement('script');
  js.type = 'module';
  js.src = FORE_JS;
  head.append(css, js);
  return `<!DOCTYPE html>\n${c.outerHTML}`;
}

/** a message of the edited page, shown without stopping anything */
function notice(message) {
  $('#noticeText').textContent = message;
  $('#notice').hidden = !message;
}
window.__studioNotice = notice;
$('#noticeClose').onclick = () => notice('');

function render() {
  notice('');
  let scroll = 0;
  try {
    scroll = frame.contentWindow.scrollY || 0;
  } catch (e) {
    /* first render */
  }
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = URL.createObjectURL(new Blob([buildHtml()], { type: 'text/html' }));
  frame.onload = () => {
    state.loads++;
    onFrameLoad();
    for (const ms of [0, 150, 500]) setTimeout(() => frame.contentWindow?.scrollTo(0, scroll), ms);
  };
  frame.src = blobUrl;
  $('#name').textContent = state.name;
  const changedParts = state.doc && state.base ? partFiles().filter(p => p.changed) : [];
  $('#save').textContent = changedParts.length ? `Save (+${changedParts.length})` : 'Save';
  $('#save').title = changedParts.length ? `Also saves: ${changedParts.map(p => p.name).join(', ')}` : '';
  $('#theme').checked = hasTheme();
  $('#theme').disabled = !rootFore();
  $('#data').setAttribute('aria-pressed', String(state.lens));
  $('#undo').disabled = !state.undo.length;
  $('#redo').disabled = !state.redo.length;
  syncChrome();
}

/** the element of the shown page for a source element. A repeat shows its template twice (a row, and a copy for when it has no row): the one in view is meant. */
const liveOf = id => {
  const all = frame.contentDocument?.querySelectorAll(`[data-fs="${id}"]`) ?? [];
  return [...all].find(e => e.getClientRects().length) ?? all[0] ?? null;
};

const BASE_CSS = `
body.fs-edit { padding: 1rem; }
:where(body.fs-edit) :where(fx-fore, fx-group, fx-repeat) { display: block; }
:where(body.fs-edit) :where(fx-control, fx-output) { display: block; margin: .6rem 0; }
:where(body.fs-edit) :where(fx-control) > :where(label) { display: block; font-size: .8rem; color: #555; margin-bottom: .15rem; }
body.fs-edit fx-fore { min-height: 60vh; }
body.fs-edit fx-group, body.fs-edit fx-repeat { min-height: 1.6rem; }
body.fs-edit fx-group:not(:has(> :not(h1, h2, h3, h4, h5, h6)))::after { content: 'Drop components here'; display: grid; place-items: center; min-height: 3.5rem; margin-bottom: 1rem; grid-column: 1 / -1; border: 2px dashed #5b4bff55; border-radius: .6rem; color: #5b4bff99; font: .8rem system-ui; }
body.fs-edit fx-fore:not(:has(> :not(fx-model)))::before { content: 'This page is empty. Use ＋ to add your first component.'; display: grid; place-items: center; min-height: 8rem; border: 2px dashed #5b4bff55; border-radius: .8rem; color: #5b4bff99; font: .9rem system-ui; }
body.fs-edit fx-control input, body.fs-edit fx-control textarea, body.fs-edit fx-control select,
body.fs-edit fx-control .widget, body.fs-edit button, body.fs-edit fx-trigger { pointer-events: none; }
body.fs-edit fx-switch { display: block; margin: .6rem 0; padding: .5rem; border: 1px solid #5b4bff33; border-radius: .7rem; }
body.fs-edit fx-switch > fx-case { display: block !important; margin: .5rem 0; padding: .4rem .8rem; border: 1px dashed #5b4bff55; border-radius: .5rem; }
body.fs-edit fx-switch > fx-trigger { display: inline-block; margin-right: .4rem; }
body.fs-edit dialog { position: static; display: block; margin: .6rem 0; width: auto; max-width: none; padding: .6rem 1rem; border: 1px dashed #5b4bff88; border-radius: .6rem; }
body.fs-edit fx-repeat > fx-repeatitem:not(:first-of-type) { display: none !important; }
body.fs-edit fx-repeat:has(> fx-repeatitem) > .fs-template { display: none; }
body.fs-edit fx-repeat > .fs-template { display: block; padding: .5rem; border: 1px dashed #5b4bff55; border-radius: .5rem; }
body.fs-edit fx-fore { border: 2px solid #0d9488aa; border-radius: .7rem; }
body.fs-edit fx-fore fx-fore { margin: .6rem 0; }
body.fs-edit * { cursor: default; }
`;

function paintDyn() {
  const d = frame.contentDocument;
  const st = d?.getElementById('fs-dyn');
  if (!st) return;
  let css = '';
  if (hoverId && hoverId !== state.selected) css += `[data-fs="${hoverId}"]{outline:2px dashed #5b4bff88;outline-offset:2px}`;
  if (state.selected) css += `[data-fs="${state.selected}"]{outline:2px solid #5b4bff;outline-offset:2px;background-color:#5b4bff0d}`;
  const c = cursorTarget();
  if (state.edit && c && !drop) {
    const cid = c.target.getAttribute('data-fs');
    const s = c.mode === 'into' ? 'box-shadow:inset 0 0 0 2px #5b4bff66' : edge(c.mode, sideBySide(liveOf(cid)), '#5b4bff');
    css += `[data-fs="${c.target.getAttribute('data-fs')}"]{${s}}`;
  }
  if (drop) {
    const s = drop.mode === 'into' ? 'outline:2px dashed #e04bff;outline-offset:-2px;background-color:#e04bff14' : edge(drop.mode, drop.horiz, '#e04bff');
    css += `[data-fs="${drop.id}"]{${s}}`;
  }
  st.textContent = css;
}

function closestSelectable(node) {
  let e = node?.nodeType === 1 ? node : node?.parentElement;
  while (e) {
    const h = e.closest?.('[data-fs]');
    if (!h) return null;
    const src = findById(h.getAttribute('data-fs'));
    if (src?.localName === 'fx-fore') return null; // a form is not selected: what is around it is no business of a click in it
    if (selectable(src)) return h;
    e = h.parentElement;
  }
  return null;
}

/** true when the element has siblings next to it rather than above/below it (columns): then left/right decides */
function sideBySide(live) {
  const r = live?.getBoundingClientRect();
  if (!r) return false;
  return [...(live.parentElement?.children ?? [])].some(s => {
    if (s === live || !s.hasAttribute('data-fs')) return false;
    const b = s.getBoundingClientRect();
    // shares some height with it and sits entirely to one side (a bottom-aligned neighbour still counts)
    return b.height && b.top < r.bottom - 2 && b.bottom > r.top + 2 && (b.left >= r.right - 2 || b.right <= r.left + 2);
  });
}

/** the line drawn at an element's edge: horizontal above/below it, vertical beside it when in columns */
const edge = (mode, horiz, color) => (horiz ? { before: `box-shadow:-4px 0 0 0 ${color}`, after: `box-shadow:4px 0 0 0 ${color}` } : { before: `box-shadow:0 -4px 0 0 ${color}`, after: `box-shadow:0 4px 0 0 ${color}` })[mode];

function dropTarget(e) {
  const live = closestSelectable(e.target);
  const liveEl = live || frame.contentDocument.querySelector('fx-fore');
  if (!liveEl) return null;
  const target = findById(liveEl.getAttribute('data-fs'));
  if (!target) return null;
  if (dragging?.type === 'move') {
    const moving = findById(dragging.id);
    if (!moving || isInside(moving, target)) return null;
  }
  let mode = 'into';
  let horiz = false;
  if (target.localName !== 'fx-fore') {
    const r = liveEl.getBoundingClientRect();
    horiz = sideBySide(liveEl);
    const f = horiz ? (e.clientX - r.left) / (r.width || 1) : (e.clientY - r.top) / (r.height || 1);
    mode = isContainer(target) && f > 0.25 && f < 0.75 ? 'into' : f < 0.5 ? 'before' : 'after';
  }
  return { id: target.getAttribute('data-fs'), mode, target, horiz };
}

// What a drag of the studio carries. Not text/plain: a browser may open dropped text as an address, and leave the page.
const DRAG_TYPE = 'application/x-fore-studio';

/**
 * A browser opens what is dropped where nothing takes it (a link, a file, sometimes text), and so leaves the studio.
 * So every drop nothing else has taken is refused, in the studio and in the page. Text can still be dragged into fields.
 */
function refuseDrops(target) {
  const wanted = e => {
    let to = e.composedPath()[0];
    if (to?.nodeType === 3) to = to.parentElement; // a drag over text may name the text itself
    return e.defaultPrevented || to?.isContentEditable || /^(INPUT|TEXTAREA)$/.test(to?.tagName);
  };
  for (const type of ['dragenter', 'dragover', 'drop']) {
    target.addEventListener(type, e => {
      if (wanted(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    });
  }
}
refuseDrops(window);

/**
 * The page frame accepts a drag by cancelling dragenter and dragover (some browsers need both) and saying which
 * effect it has. `at` is where the drag is over: the event itself, or the point of the page below the menu.
 */
function dragEnterPage(e) {
  if (!dragging) return;
  e.preventDefault();
  e.stopPropagation();
}

function dragOverPage(e, at = e) {
  if (!dragging) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.dataTransfer) e.dataTransfer.dropEffect = dragging.type === 'move' ? 'move' : 'copy';
  const t = dropTarget(at);
  drop = t && { id: t.id, mode: t.mode, horiz: t.horiz };
  paintDyn();
}

function dropOnPage(e, at = e) {
  if (!dragging) return;
  e.preventDefault();
  e.stopPropagation();
  const t = dropTarget(at);
  const job = dragging;
  dragging = null;
  drop = null;
  if (!t) return paintDyn();
  if (job.type === 'new') startNew(job.kind, t.target, t.mode);
  else commit(() => moveTo(job.id, t.target, t.mode));
}

/** the point of the page under a point of the studio (the menu lies over the page while it is dragged from) */
function pageAt(e) {
  const fr = frame.getBoundingClientRect();
  const d = frame.contentDocument;
  if (!d || e.clientX < fr.left || e.clientX > fr.right || e.clientY < fr.top || e.clientY > fr.bottom) return null;
  const clientX = e.clientX - fr.left;
  const clientY = e.clientY - fr.top;
  return { target: d.elementFromPoint(clientX, clientY), clientX, clientY };
}

function onFrameLoad() {
  const d = frame.contentDocument;
  if (!d || !state.edit) return;
  const base = d.createElement('style');
  base.textContent = BASE_CSS;
  const dyn = d.createElement('style');
  dyn.id = 'fs-dyn';
  d.head.append(base, dyn);
  d.body.classList.add('fs-edit');

  d.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    pop.hidden = true;
    const live = closestSelectable(e.target);
    const t = dropTarget(e);
    state.cursor = t && { id: t.id, mode: t.mode };
    select(live ? live.getAttribute('data-fs') : null);
    // a click on the form itself, not on anything in it, asks for the settings of that form
    const host = !live && (e.target.nodeType === 1 ? e.target : e.target.parentElement)?.closest('fx-fore[data-fs]');
    if (host && !dlg.open) openSettings(findById(host.getAttribute('data-fs')));
  }, true);
  d.addEventListener('dblclick', e => {
    e.preventDefault();
    editSelected();
  }, true);
  d.addEventListener('mouseover', e => {
    hoverId = closestSelectable(e.target)?.getAttribute('data-fs') ?? null;
    paintDyn();
  });
  d.addEventListener('mouseleave', () => {
    hoverId = null;
    paintDyn();
  });
  // capture phase and stopPropagation: Fore's own drag-and-drop handling (for repeats) must not see our drags
  d.addEventListener('dragenter', e => dragEnterPage(e), true);
  d.addEventListener('dragover', e => dragOverPage(e), true);
  d.addEventListener('drop', e => dropOnPage(e), true);
  refuseDrops(d);
  window.__studioDndAttach?.(d);
  d.addEventListener('keydown', onKey);
  paintDyn();
  syncChrome();
}

/* ---------- selection chrome: tools + inspector ---------- */

function select(id) {
  state.selected = id;
  paintDyn();
  syncChrome();
}

/** the data viewer covers the right part of the page: what hangs off the right edge of a thing stays left of it */
function visibleRight(right) {
  const lens = frame.contentDocument?.querySelector('fx-lens');
  return lens ? Math.min(right, lens.getBoundingClientRect().left - 6) : right;
}

/** a dot on Settings says the form waits for an event before it starts; there is nothing to set in preview */
function syncGear() {
  const src = rootFore();
  gear.hidden = !state.edit || !src;
  const waits = !!src && (src.hasAttribute('init-on') || src.hasAttribute('wait-for'));
  gear.querySelector('i').hidden = !waits;
  gear.title = waits ? 'Settings of this form - it waits for an event before it starts' : 'Settings of this form';
}

/** the toolbar hangs off the bottom-right corner of the selected element */
function placeTools() {
  const fore = frame.contentDocument?.querySelector('fx-fore');
  const sel = state.edit && state.selected ? liveOf(state.selected) : null;
  if (!state.edit || !fore) return void (tools.hidden = true);
  let r;
  if (sel) {
    r = sel.getBoundingClientRect();
  } else {
    // nothing selected: the toolbar hangs off the page block itself, below its last content
    const fr0 = fore.getBoundingClientRect();
    const last = [...fore.children].filter(k => !['fx-model', 'template'].includes(k.localName) && k.getBoundingClientRect().height).pop();
    const lr = last?.getBoundingClientRect();
    r = { right: lr ? lr.right : fr0.right - 20, bottom: lr ? lr.bottom : fr0.top + 48 };
  }
  tools.classList.toggle('root', !sel);
  const fr = frame.getBoundingClientRect();
  const sr = stage.getBoundingClientRect();
  tools.hidden = false;
  const w = tools.offsetWidth;
  const h = tools.offsetHeight;
  tools.style.left = `${Math.max(4, Math.min(fr.left - sr.left + visibleRight(r.right) - w, sr.width - w - 4))}px`;
  tools.style.top = `${Math.max(4, Math.min(fr.top - sr.top + r.bottom + 9, sr.height - h - 4))}px`;
}

/** the palette opens under the toolbar, right-aligned with it; above it if there is no room below */
function placeAdd() {
  if (!state.edit || pop.hidden) return;
  const sr = stage.getBoundingClientRect();
  const t = tools.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const x = t.right - sr.left - w;
  let y = t.bottom - sr.top + 6;
  if (y + h > sr.height - 8) y = t.top - sr.top - 6 - h;
  pop.style.left = `${Math.min(Math.max(8, x), sr.width - w - 8)}px`;
  pop.style.top = `${Math.min(Math.max(8, y), sr.height - h - 8)}px`;
}
setInterval(() => {
  placeTools();
  placeAdd();
}, 100);

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function widgetType(ctrl) {
  if (ctrl.hasAttribute('src')) return 'src'; // its widget is a form in another file: nothing to put in its place
  if (radiosOf(ctrl).length) return 'radio';
  const w = widgetOf(ctrl);
  if (!w) return 'text';
  if (w.localName === 'select') return 'select';
  return w.localName === 'textarea' ? 'textarea' : w.getAttribute('type') || 'text';
}

const editable = src => ['fx-control', 'fx-output', 'fx-upload', 'fx-group', 'fx-switch', 'fx-trigger', 'details', 'section', 'dialog'].includes(src.localName) || TEXTY.test(src.localName);

/** ✎ and double-click: the dialog of the element, or its source where there is no dialog for it */
function editSelected() {
  const src = state.selected && findById(state.selected);
  if (src && !(editable(src) && openProps(src, false))) openSource(src);
}

/** a container things are added into, as opposed to one that has its own structure (a repeat and the group around it) */
const takesNewThings = el => isContainer(el) && !['fx-fore', 'fx-repeat'].includes(el.localName) && !el.classList.contains('fs-repeat');

/**
 * Where the next new thing goes. By default into: into the selected container, and on a page whose only content is a
 * single container (a new page starts with one) into that, not beside it. Before and after are for the insertion
 * point of a click on something that cannot take things itself, like a field.
 */
function cursorTarget() {
  const c = state.cursor;
  const target = c && findById(c.id);
  const fore = target?.localName === 'fx-fore' ? target : rootFore();
  if (!fore) return null; // a page without a form: there is no place for new things
  if (target && target.localName !== 'fx-fore') {
    return { target, mode: state.selected === c.id && takesNewThings(target) ? 'into' : c.mode };
  }
  const content = [...fore.children].filter(k => !['fx-model', 'script', 'style', 'template'].includes(k.localName));
  return { target: content.length === 1 && takesNewThings(content[0]) ? content[0] : fore, mode: 'into' };
}

function syncChrome() {
  $('.work').classList.toggle('preview', !state.edit);
  if (!state.edit) pop.hidden = true;
  syncGear();
  placeTools();
  placeAdd();
  // which file the selected thing is saved in, when it is not the page itself
  const sel = state.edit && state.selected ? findById(state.selected) : null;
  const file = sel ? partOf(sel) : null;
  const tag = $('#partTag');
  tag.hidden = !file;
  tag.textContent = file ? file.split('/').pop() : '';
  tag.title = file ? `Part of ${file}: it is saved in that file` : '';
}

/* ---------- properties dialog ---------- */

let pending = null; // {src, isNew, kind, done}

/** the form for an element: [{key, label, kind: text|select|check, value, required, options, hint}] */
/** what a form can be told on its own tag: attribute name and what it does (true: a plain on/off switch) */
const FORE_ATTRS = [
  ['id', 'Names the form, for example to refer to it from elsewhere.'],
  ['init-on', 'The form only starts when this event happens, like click. Empty: it starts right away.', 'event to trigger init'],
  ['init-on-target', 'Where to listen for init-on, like document. Empty: the form itself.', 'CSS selector'],
  ['wait-for', 'Deprecated: use init-on="ready" and init-on-target instead.'],
  ['ignore-expressions', 'Elements whose {…} text is not to be evaluated.', 'CSS selector'],
  ['create-nodes', 'Data nodes that a ref points to are created when they are missing.'],
  ['show-confirmation', 'The browser asks before the page is left while there are unsaved changes.'],
  ['strict', 'Errors of the form are shown on the page, not only in the console.'],
];

/** what a field says about required or readonly: on (HTML, or true() in a bind), or an expression of its own */
function flagOf(ctrl, binds, name) {
  const written = ruleBind(binds, name)?.getAttribute(name)?.trim() ?? '';
  const expr = written === 'true()' ? '' : written;
  return { on: !expr && (!!widgetOf(ctrl)?.hasAttribute(name) || written === 'true()'), expr };
}

/** writes a rule from what the dialog says: a switch (boolean) or an expression (text) */
function setRule(bind, name, v) {
  const expr = v === true ? 'true()' : (v || '').trim();
  expr ? bind.setAttribute(name, expr) : bind.removeAttribute(name);
}

function propsFields(src, isNew) {
  const f = [];
  const label = [...src.children].find(c => c.localName === 'label') || (src.localName === 'fx-trigger' && [...src.children].find(c => c.localName === 'button'));
  if (src.localName === 'fx-control') {
    f.push({ key: 'label', label: 'label', kind: 'text', value: label?.textContent, required: true });
    const ownData = !isNew || !!contextNodes(up(src)); // false when the data is loaded from a file, which is not edited here
    if (isNew && ownData) {
      f.push({ key: 'name', label: 'ref', kind: 'text', value: slug(label?.textContent), required: true, pick: 'leaf', hint: 'The data node this field is bound to. A new one is created when you apply.', follows: 'label' });
    } else if (isNew) {
      f.push({
        key: 'name', label: 'ref', kind: 'text', value: slug(label?.textContent), required: true, follows: 'label', pick: 'leaf',
        hint: externalDataHint(),
        validate: v => (SIMPLE.test(v.trim()) ? '' : 'Use a plain name or path, like name or customer/city.'),
      });
    } else if (src.getAttribute('ref')) {
      const old = src.getAttribute('ref');
      if (renamable(src)) {
        f.push({
          key: 'name', label: 'ref', kind: 'text', value: old, required: true, pick: 'leaf',
          hint: 'Renames the data node as well. Expressions that mention the old name have to be updated by hand.',
          validate: v => (slug(v) !== old && siblingNames(src).has(slug(v)) ? 'This name is already used here.' : ''),
        });
      } else {
        f.push({ key: 'name', label: 'ref', kind: 'text', value: old, readonly: true, pick: 'leaf' });
      }
    }
    const type = widgetType(src);
    if (type === 'src') {
      f.push({ key: 'src', label: 'src', kind: 'text', value: src.getAttribute('src'), required: true, open: !!state.base, hint: state.base ? 'The widget is the form in this file. It is edited there.' : 'The widget is the form in this file. This page has no address, so the file cannot be found from here.' });
    } else {
      f.push({ key: 'type', label: 'type', kind: 'select', value: type, options: type in WIDGETS ? Object.keys(WIDGETS) : [...Object.keys(WIDGETS), type] });
    }
    const choices = choicesOf(src);
    if (type !== 'src') f.push({
      key: 'option', label: 'option', kind: 'text', value: choices ? choices.items.join(', ') : 'Option 1, Option 2', showWhen: ['type', 'select', 'radio'],
      placeholder: 'Red, Green, Blue', readonly: !!choices && !choices.simple,
      hint: choices && !choices.simple ? 'These choices have values of their own or come from data: change them in the source.' : 'The choices, separated by commas.',
    });
    const probe = isNew ? true : absRef(src); // a new field always gets a name to attach rules to
    const binds = isNew || !probe ? [] : bindsOf(src);
    const rule = name => ruleBind(binds, name)?.getAttribute(name);
    // required and readonly: a switch (said by HTML itself where it can) or an XPath expression (an fx-bind)
    const flags = ['required', 'readonly'].map(name => [name, isNew ? { on: false, expr: '' } : flagOf(src, binds, name)]);
    for (const [name, { on }] of flags) f.push({ key: name, label: name, kind: 'check', value: on });
    if (probe) {
      for (const [name, { expr }] of flags) {
        f.push({ key: `${name}Expr`, label: `${name} if`, kind: 'text', value: expr, group: 'fx-bind', placeholder: "an XPath expression, like ../country = 'DE'" });
      }
    }
    if (probe) {
      const alertEl = [...src.children].find(c => c.localName === 'fx-alert');
      f.push({ key: 'constraint', label: 'constraint', kind: 'text', value: rule('constraint'), placeholder: 'e.g. string-length(.) > 2' });
      f.push({ key: 'relevant', label: 'relevant', kind: 'text', value: rule('relevant'), placeholder: "e.g. ../country = 'DE'", hint: 'Shown only while this is true. Empty: always.' });
      f.push({ key: 'alert', label: 'fx-alert', kind: 'text', value: alertEl?.textContent });
    }
  } else if (src.localName === 'fx-upload') {
    f.push({ key: 'label', label: 'label', kind: 'text', value: childOf(src, 'label')?.textContent ?? '', required: isNew });
    f.push(
      isNew
        ? { key: 'name', label: 'ref', kind: 'text', value: slug(childOf(src, 'label')?.textContent), required: true, follows: 'label', pick: 'leaf' }
        : { key: 'name', label: 'ref', kind: 'text', value: src.getAttribute('ref') ?? '', readonly: true, pick: 'leaf' },
    );
    f.push({ key: 'accept', label: 'accept', kind: 'text', value: src.getAttribute('accept') ?? '', placeholder: 'e.g. application/pdf or image/*' });
  } else if (src.localName === 'dialog') {
    const h = [...src.children].find(c => /^h[1-6]$/.test(c.localName));
    f.push({ key: 'title', label: h?.localName ?? 'h3', kind: 'text', value: h?.textContent });
    f.push({
      key: 'id', label: 'id', kind: 'text', value: src.id, required: true, hint: 'fx-show and fx-hide name the dialog by it.',
      validate: v => (/^[A-Za-z_][\w.-]*$/.test(v.trim()) ? '' : 'Use a plain name.'),
    });
  } else if (src.localName === 'fx-fore') {
    const FLAGS = ['create-nodes', 'show-confirmation', 'strict'];
    for (const [attr, hint, placeholder] of FORE_ATTRS) {
      if (attr === 'wait-for' && !src.hasAttribute(attr)) continue; // deprecated: only shown where it is already used
      if (FLAGS.includes(attr)) f.push({ key: attr, attr, label: attr, kind: 'check', value: src.hasAttribute(attr), hint });
      else f.push({ key: attr, attr, label: attr, kind: 'text', value: src.getAttribute(attr) ?? '', hint, placeholder });
    }
  } else if (src.localName === 'fx-output') {
    f.push({ key: 'label', label: 'label', kind: 'text', value: label?.textContent ?? '', required: isNew });
    if (isNew) {
      f.push({
        key: 'name', label: 'ref', kind: 'text', value: slug(label?.textContent), required: true, follows: 'label', pick: 'leaf',
        hint: contextNodes(up(src)) ? 'The data node it shows. It is created if the page does not have it yet.' : externalDataHint(),
        validate: v => (SIMPLE.test(v.trim()) ? '' : 'Use a plain name or path, like name or customer/city.'),
      });
    } else if (src.getAttribute('ref')) {
      f.push({ key: 'name', label: 'ref', kind: 'text', value: src.getAttribute('ref'), readonly: true, pick: 'leaf' });
    }
  } else if (src.localName === 'fx-switch') {
    const cases = casesOf(src);
    const count = isNew ? 2 : cases.length;
    f.push({
      key: 'cases', label: 'fx-case', kind: 'select', value: String(count), hint: 'How many cases the switch has.',
      options: Array.from({ length: Math.max(6, count) - (isNew ? 1 : 0), }, (_, i) => String(i + (isNew ? 2 : 1))),
      // a case is not taken off while it has content: that would throw it away without being asked
      validate: v => {
        const hit = cases.findIndex((c, i) => i >= Number(v) && caseHasContent(c));
        return hit < 0 ? '' : `Case ${hit + 1} has content: take that off first (select it, then delete it).`;
      },
    });
    f.push({ key: 'buttons', label: 'fx-trigger', kind: 'check', value: isNew || togglesOf(src).length > 0, hint: 'a button for each case' });
  } else if (src.localName === 'details') {
    f.push({ key: 'summary', label: 'summary', kind: 'text', value: childOf(src, 'summary')?.textContent ?? '', required: true });
    f.push({ key: 'open', label: 'open', kind: 'check', value: src.hasAttribute('open'), hint: 'starts unfolded' });
  } else if (src.localName === 'section') {
    const h = [...src.children].find(c => /^h[1-6]$/.test(c.localName));
    f.push({ key: 'title', label: h?.localName ?? 'h3', kind: 'text', value: h?.textContent });
  } else if (src.localName === 'fx-trigger') {
    // only a <button> has a text of its own here; another widget (a link, an image) is changed in the source
    if (label) f.push({ key: 'label', label: 'button', kind: 'text', value: label.textContent, required: isNew });
  } else if (TEXTY.test(src.localName)) {
    f.push({ key: 'text', label: src.localName, kind: 'text', value: src.textContent, required: true });
  } else if (src.classList.contains('fs-repeat')) {
    if (isNew) {
      const ownData = !!contextNodes(up(src));
      f.push({
        key: 'name', label: 'ref', kind: 'text', value: 'items/item', required: true, pick: 'rows',
        hint: ownData ? 'The nodes the rows are made of, as collection/item. They are created when you apply.' : externalDataHint(),
        validate: v => (/^[A-Za-z_][\w.-]*(\/[A-Za-z_][\w.-]*)?$/.test(v.trim()) ? '' : 'Use collection/item, like items/item.'),
      });
    } else {
      // an existing repeat has nothing to change here, but ✎ should say what it is
      const rows = src.querySelector('fx-repeat');
      f.push({ key: 'name', label: 'ref', kind: 'text', value: rows?.getAttribute('ref') ?? '', readonly: true, hint: 'The rows are the nodes this selects.' });
    }
  } else if (src.localName === 'fx-group') {
    const h = [...src.children].find(c => /^h[1-6]$/.test(c.localName));
    const cols = Number(/fs-cols-(\d)/.exec(src.className)?.[1] || 1);
    f.push({ key: 'title', label: h?.localName ?? 'h3', kind: 'text', value: h?.textContent });
    f.push({ key: 'cols', label: 'class', kind: 'select', value: String(cols), options: [['1', '(no columns)'], ['2', 'fs-cols-2'], ['3', 'fs-cols-3'], ['4', 'fs-cols-4']] });
    f.push({ key: 'card', label: 'fs-card', kind: 'check', value: src.classList.contains('fs-card') });
  }
  return f;
}


/** the element as it is written in the page: its opening tag, with the attributes that tell it apart */
function tagLabel(el) {
  const attrs = (el.localName === 'fx-fore' ? ['id', 'init-on', 'init-on-target'] : ['ref', 'id', 'class'])
    .filter(a => el.getAttribute(a))
    .map(a => `${a}="${el.getAttribute(a)}"`)
    .join(' ');
  const tag = `<${el.localName}${attrs ? ` ${attrs}` : ''}>`;
  return tag.length > 64 ? `${tag.slice(0, 61)}…>` : tag;
}

/* ---------- settings of the form: its own tag, its instances, its submissions ---------- */

const INSTANCE_TYPES = ['html', 'json', 'text', 'xml'];
const METHODS = ['get', 'post', 'put', 'delete', 'urlencoded-post'];
const REPLACES = ['all', 'instance', 'none', 'target', 'redirect', 'download'];
const NAME = /^[A-Za-z_][\w.-]*$/;
const rx = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const modelOf = () => [...rootFore().children].find(c => c.localName === 'fx-model');
const kidsOf = name => (modelOf() ? [...modelOf().children].filter(c => c.localName === name) : []);

/** the instance the fields of the page are bound to: the one without an id, else "default", else the first */
const defaultOf = list => list.find(i => !i.hasAttribute('id')) || list.find(i => i.getAttribute('id') === 'default') || list[0];

/** a mention of an instance in this element is about the current form's, unless its own form has one of that name */
function meansOurs(e, id) {
  const form = formOf(e);
  return !form || form === rootFore() || ![...elements(form)].some(i => i.localName === 'fx-instance' && i.id === id && formOf(i) === form);
}

/** where an instance is mentioned: instance('id') in an expression, or the instance of a submission */
function instanceMentions(id, except) {
  const call = new RegExp(`instance\\((['"])${rx(id)}\\1\\)`);
  let n = 0;
  for (const e of elements(state.doc.documentElement)) {
    if (e === except || except?.contains?.(e) || !meansOurs(e, id)) continue;
    for (const a of e.attributes) if (call.test(a.value) || (e.localName === 'fx-submission' && a.name === 'instance' && a.value === id)) n++;
    for (const t of e.childNodes) if (t.nodeType === 3 && call.test(t.nodeValue)) n++;
  }
  return n;
}

function renameInstanceRefs(from, to) {
  const call = new RegExp(`instance\\((['"])${rx(from)}\\1\\)`, 'g');
  for (const e of [...elements(state.doc.documentElement)].filter(e => meansOurs(e, from))) {
    for (const a of [...e.attributes]) {
      if (e.localName === 'fx-submission' && a.name === 'instance' && a.value === from) a.value = to;
      else if (call.test(a.value)) a.value = a.value.replace(call, (m, q) => `instance(${q}${to}${q})`);
      call.lastIndex = 0;
    }
    for (const t of e.childNodes) if (t.nodeType === 3 && call.test(t.nodeValue)) t.nodeValue = t.nodeValue.replace(call, (m, q) => `instance(${q}${to}${q})`);
    call.lastIndex = 0;
  }
}

const sendsOf = id => [...elements(state.doc.documentElement)].filter(e => e.localName === 'fx-send' && e.getAttribute('submission') === id && formOf(e) === rootFore());

/** the choices; a value the page already has stays, even when it is not one of ours (method="POST") */
const options = (list, value) => (value && !list.includes(value) ? [...list, value] : list).map(v => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(v)}</option>`).join('');

function instanceCard(r, n) {
  const mentions = r.el && r.id ? instanceMentions(r.id, r.el) : 0;
  const why = r.isDefault ? 'The fields of the page are bound to this one.' : mentions ? `Used in ${mentions} place${mentions > 1 ? 's' : ''}.` : '';
  const locked = r.el && r.inline; // the content is written in one format: changing the type would break it
  return `<fieldset class="card" data-card="instance:${n}">
    <label class="f">id<input type="text" name="i${n}-id" value="${esc(r.id)}" placeholder="${r.isDefault ? 'default' : ''}" autocomplete="off"><small class="err" data-err="i${n}-id"></small></label>
    <label class="f">type<select name="i${n}-type" ${locked ? 'disabled' : ''}>${options(INSTANCE_TYPES, r.type)}</select></label>
    <label class="f">src<input type="text" name="i${n}-src" value="${esc(r.src)}" placeholder="a file to load the data from" autocomplete="off">${state.base ? '' : '<small>This page has no address yet: to see the data here, give the full address (https://…).</small>'}<small class="err" data-err="i${n}-src"></small></label>
    <button type="button" class="rm" data-rm="instance:${n}" ${why ? 'disabled' : ''} title="${esc(why)}">Remove</button>
  </fieldset>`;
}

function submissionCard(r, n) {
  return `<fieldset class="card" data-card="submission:${n}">
    <label class="f">id <b>*</b><input type="text" name="s${n}-id" value="${esc(r.id)}" autocomplete="off"><small class="err" data-err="s${n}-id"></small></label>
    <label class="f">url <b>*</b><input type="text" name="s${n}-url" value="${esc(r.url)}" placeholder="where to send the data" autocomplete="off"><small class="err" data-err="s${n}-url"></small></label>
    <label class="f">method<select name="s${n}-method">${options(METHODS, r.method)}</select></label>
    <label class="f">ref<input type="text" name="s${n}-ref" value="${esc(r.ref)}" placeholder="the data to send (empty: all of it)" autocomplete="off">${pickerHtml(`s${n}-ref`, 'node', [])}</label>
    <label class="f">replace<select name="s${n}-replace">${options(REPLACES, r.replace)}</select></label>
    <label class="f">instance<select name="s${n}-instance"><option value="${esc(r.instance)}" selected>${esc(r.instance)}</option></select><small>where the answer goes, with replace="instance"</small><small class="err" data-err="s${n}-instance"></small></label>
    <label class="f">submit-done<input type="text" name="s${n}-done" value="${esc(r.done)}" ${r.doneLocked ? 'readonly' : ''} placeholder="a message when it worked" autocomplete="off">${r.doneLocked ? '<small>This message has markup of its own: change it in the source.</small>' : ''}</label>
    <label class="f">submit-error<input type="text" name="s${n}-error" value="${esc(r.error)}" ${r.errorLocked ? 'readonly' : ''} placeholder="a message when it failed" autocomplete="off">${r.errorLocked ? '<small>This message has markup of its own: change it in the source.</small>' : ''}</label>
    ${r.el ? '' : `<label class="sw"><input type="checkbox" name="s${n}-send" checked> fx-send <small>adds a button that sends it</small></label>`}
    <button type="button" class="rm" data-rm="submission:${n}">Remove</button>
  </fieldset>`;
}

const BIND_ATTRS = [
  ['required', 'true() or a condition'],
  ['readonly', 'true() or a condition'],
  ['relevant', 'shown only while this is true'],
  ['constraint', 'valid only while this is true'],
  ['calculate', 'the value is computed'],
  ['initial', 'the value to start with'],
  ['type', 'e.g. xs:date'],
];

/** one fx-bind; a nested one is indented below the bind its ref counts from */
function bindCard(r, n) {
  const outer = r.el ? up(r.el) : null;
  const around = outer?.localName === 'fx-bind' ? (bindPaths().find(x => x.bind === outer)?.path ?? '') : '';
  const nested = r.el ? r.el.querySelectorAll('fx-bind').length : 0;
  const fields = BIND_ATTRS.map(([a, hint]) => `<label class="f">${a}<input type="text" name="b${n}-${a}" value="${esc(r.el?.getAttribute(a) ?? '')}" placeholder="${hint}" autocomplete="off"></label>`);
  return `<fieldset class="card" data-card="bind:${n}" style="margin-left:${r.depth ?? 0}rem">
    <label class="f">ref${r.el ? '' : ' <b>*</b>'}<input type="text" name="b${n}-ref" value="${esc(r.el?.getAttribute('ref') ?? '')}" autocomplete="off">${pickerHtml(`b${n}-ref`, 'node', around ? [around] : [])}</label>
    ${fields.join('')}
    <button type="button" class="rm" data-rm="bind:${n}">${nested ? `Remove (with its ${nested} nested)` : 'Remove'}</button>
  </fieldset>`;
}

const bindRows = () =>
  bindPaths().map(({ bind }) => {
    let depth = 0;
    for (let n = up(bind); n?.localName === 'fx-bind'; n = up(n)) depth++;
    return { el: bind, depth };
  });

const BIND_KEYS = ['ref', ...BIND_ATTRS.map(([a]) => a)];
const bindValues = n => Object.fromEntries(BIND_KEYS.map(k => [k, form.elements[`b${n}-${k}`].value]));

/** an id nothing has yet: not on the page, and not in a card of the open dialog */
function freeId(prefix) {
  const used = new Set([...elements(state.doc.documentElement)].map(e => e.getAttribute('id')));
  for (const input of form.querySelectorAll('.card [name$="-id"]')) used.add(input.value.trim());
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const blankInstance = () => ({ el: null, id: freeId('instance'), type: 'html', src: '' });
const blankSubmission = () => ({ el: null, id: freeId('submission'), url: '', method: 'post', ref: '', replace: 'all', instance: '', done: '', error: '' });

/** what a submission says when it is done or went wrong: an fx-message for that event */
const messageOf = (sub, event) => [...sub.children].find(c => c.localName === 'fx-message' && c.getAttribute('event') === event);
const messageText = m => m?.textContent.trim() ?? '';
const messageLocked = m => !!m && m.children.length > 0; // it has markup of its own: the dialog only knows text

function setMessage(sub, event, text, locked) {
  if (locked) return;
  let m = messageOf(sub, event);
  if (!text) return void m?.remove();
  if (!m) sub.append((m = el(`<fx-message event="${event}"></fx-message>`)));
  if (m.textContent.trim().replace(/[\r\n]/g, '') !== text) m.textContent = text;
}

function openSettings(fore = rootFore()) {
  if (!fore) return;
  inForm(fore, () => showSettings(fore));
}

function showSettings(fore) {
  const fields = propsFields(fore, false);
  const insts = kidsOf('fx-instance');
  const main = defaultOf(insts);
  const rows = {
    instance: insts.map(el => ({
      el, id: el.getAttribute('id') ?? '', type: el.getAttribute('type') || 'xml', src: el.getAttribute('src') ?? '',
      inline: el.children.length > 0 || !!el.textContent.trim(), isDefault: el === main,
    })),
    submission: kidsOf('fx-submission').map(el => ({
      el, id: el.getAttribute('id') ?? '', urlAttr: el.hasAttribute('url') || !el.hasAttribute('resource') ? 'url' : 'resource',
      url: el.getAttribute('url') ?? el.getAttribute('resource') ?? '', method: el.getAttribute('method') || 'get',
      ref: el.getAttribute('ref') ?? '', replace: el.getAttribute('replace') || 'all', instance: el.getAttribute('instance') ?? '',
      done: messageText(messageOf(el, 'submit-done')), doneLocked: messageLocked(messageOf(el, 'submit-done')),
      error: messageText(messageOf(el, 'submit-error')), errorLocked: messageLocked(messageOf(el, 'submit-error')),
    })),
  };
  for (const r of rows.instance) r.link = r.id;
  pending = { src: fore, isNew: false, kind: 'form', done: false, fields, settings: true, rows };
  rows.bind = bindRows();
  form.innerHTML = `<h3>${esc(fore.id ? `Fore#${fore.id}` : 'Fore')}</h3><code class="tagline" title="The element this is about">${esc(tagLabel(fore))}</code>
    <nav class="tabs"><button type="button" data-tab="fx-fore" class="on">fx-fore</button><button type="button" data-tab="fx-instance">fx-instance <b data-count="instance"></b></button><button type="button" data-tab="fx-bind">fx-bind <b data-count="bind"></b></button><button type="button" data-tab="fx-submission">fx-submission <b data-count="submission"></b></button></nav>
    <section data-panel="fx-fore">${fieldsHtml(fields)}</section>
    <section data-panel="fx-instance" hidden><div data-list="instance">${rows.instance.map(instanceCard).join('')}</div><button type="button" class="addrow" data-add="instance">＋ fx-instance</button></section>
    <section data-panel="fx-bind" hidden><div data-list="bind">${rows.bind.map(bindCard).join('')}</div><button type="button" class="addrow" data-add="bind">＋ fx-bind</button></section>
    <section data-panel="fx-submission" hidden><div data-list="submission">${rows.submission.map(submissionCard).join('')}</div><button type="button" class="addrow" data-add="submission">＋ fx-submission</button></section>
` + ACTIONS;
  pending.initial = formValues();
  rows.bind.forEach((r, n) => (r.shown = bindValues(n)));
  dlg.showModal();
  syncSettings();
  checkProps();
  form.querySelector('section:not([hidden]) input:not([readonly]), section:not([hidden]) select')?.focus();
}

const live = kind => pending.rows[kind].map((r, n) => ({ r, n })).filter(({ r }) => !r.removed);
const val = name => form.elements[name]?.value.trim() ?? '';

/**
 * counts on the tabs, and the instances a submission can answer into. A submission that pointed at an instance
 * follows it when its id is changed here.
 */
function syncSettings() {
  for (const kind of ['instance', 'bind', 'submission']) form.querySelector(`[data-count="${kind}"]`).textContent = live(kind).length || '';
  const renamed = new Map();
  for (const { r, n } of live('instance')) {
    const now = val(`i${n}-id`);
    if (now && r.link && now !== r.link) renamed.set(r.link, now); // while it is being retyped there is no id for a moment
    if (now) r.link = now;
  }
  const ids = live('instance').map(({ n }) => val(`i${n}-id`)).filter(Boolean);
  for (const { n } of live('submission')) {
    const sel = form.elements[`s${n}-instance`];
    let cur = sel.value;
    if (renamed.has(cur)) cur = renamed.get(cur);
    sel.innerHTML = `<option value=""></option>${ids.map(id => `<option value="${esc(id)}">${esc(id)}</option>`).join('')}${cur && !ids.includes(cur) ? `<option value="${esc(cur)}">${esc(cur)}</option>` : ''}`;
    sel.value = cur;
  }
}

function showTab(name) {
  for (const b of form.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const sec of form.querySelectorAll('[data-panel]')) sec.hidden = sec.dataset.panel !== name;
}

/** every rule of the cards at once: the messages go under the field, Apply waits until there are none */
function settingsOk() {
  const say = (name, msg) => {
    const out = form.querySelector(`[data-err="${name}"]`);
    if (out) out.textContent = msg;
    return !msg;
  };
  let ok = true;
  const ids = new Map();
  for (const { r, n } of live('instance')) {
    const id = val(`i${n}-id`);
    const key = id || 'default';
    let msg = '';
    if (!id && !(r.el && r.isDefault)) msg = 'An instance needs an id.';
    else if (id && !NAME.test(id)) msg = 'Use a plain name, like countries.';
    else if (ids.has(key)) msg = 'This id is already used.';
    ids.set(key, true);
    ok = say(`i${n}-id`, msg) && ok;
    ok = say(`i${n}-src`, !r.el && val(`i${n}-type`) === 'xml' && !val(`i${n}-src`) ? 'xml has to be loaded from a file: inline xml does not work.' : '') && ok;
  }
  for (const { r, n } of live('bind')) ok = (!!r.el || !!val(`b${n}-ref`)) && ok;
  const subs = new Set();
  for (const { n } of live('submission')) {
    const id = val(`s${n}-id`);
    let msg = !id ? 'A submission needs an id.' : !NAME.test(id) ? 'Use a plain name, like save.' : subs.has(id) ? 'This id is already used.' : '';
    subs.add(id);
    ok = say(`s${n}-id`, msg) && ok;
    ok = say(`s${n}-url`, val(`s${n}-url`) ? '' : 'Where should it go?') && ok;
    const inst = val(`s${n}-instance`);
    ok = say(`s${n}-instance`, inst && !ids.has(inst) ? 'There is no instance with this id.' : '') && ok;
  }
  return ok;
}

/** the cards, as they stand in the dialog */
function collectSettings(p) {
  const instances = p.rows.instance.map((r, n) => ({
    ...r, id: val(`i${n}-id`), type: r.el && r.inline ? r.type : val(`i${n}-type`), src: val(`i${n}-src`),
  }));
  const submissions = p.rows.submission.map((r, n) => ({
    ...r, id: val(`s${n}-id`), url: val(`s${n}-url`), method: val(`s${n}-method`), ref: val(`s${n}-ref`),
    replace: val(`s${n}-replace`), instance: val(`s${n}-instance`), send: !!form.elements[`s${n}-send`]?.checked,
    done: val(`s${n}-done`), error: val(`s${n}-error`),
  }));
  const binds = p.rows.bind.map((r, n) => ({ ...r, values: bindValues(n) }));
  return { instances, submissions, binds };
}

const setOrDrop = (e, name, v) => (v ? e.setAttribute(name, v) : e.removeAttribute(name));

function applySettings(p, fore, s) {
  applyProps(p.src, fore, false);
  const mk = () => {
    let model = modelOf();
    if (!model) rootFore().prepend((model = el('<fx-model></fx-model>')));
    return model;
  };
  for (const r of s.instances) {
    if (r.removed) {
      r.el?.remove();
    } else if (!r.el) {
      const inst = el(`<fx-instance type="${r.type}"></fx-instance>`);
      if (r.id) inst.setAttribute('id', r.id);
      if (r.src) inst.setAttribute('src', r.src);
      else if (r.type === 'html') inst.append(el('<data></data>'));
      else if (r.type === 'json') inst.textContent = '{}';
      const last = kidsOf('fx-instance').pop();
      if (last) last.after(inst);
      else mk().prepend(inst);
    } else {
      const was = r.el.getAttribute('id') ?? '';
      if (r.id !== was) {
        if (was) renameInstanceRefs(was, r.id || 'default');
        setOrDrop(r.el, 'id', r.id);
      }
      setOrDrop(r.el, 'src', r.src);
    }
  }
  for (const r of s.binds) {
    if (r.removed) {
      r.el?.remove();
      continue;
    }
    if (!r.el) mk();
    const bind = r.el ?? addBind(r.values.ref.trim());
    for (const key of BIND_KEYS) if (!r.el ? key !== 'ref' && r.values[key].trim() : r.values[key] !== r.shown[key]) setOrDrop(bind, key, r.values[key].trim());
  }
  for (const r of s.submissions) {
    if (r.removed) {
      if (!r.el) continue;
      const id = r.el.getAttribute('id');
      for (const send of sendsOf(id)) {
        const t = send.parentElement;
        // a button that only sends this submission goes with it
        if (t?.localName === 'fx-trigger' && [...t.children].every(k => ['button', 'fx-send'].includes(k.localName))) t.remove();
        else send.remove();
      }
      r.el.remove();
      continue;
    }
    const sub = r.el || el('<fx-submission></fx-submission>');
    const was = r.el?.getAttribute('id');
    if (was && was !== r.id) for (const send of sendsOf(was)) send.setAttribute('submission', r.id);
    sub.setAttribute('id', r.id);
    sub.setAttribute(r.urlAttr || 'url', r.url);
    // what the page did not say stays unsaid (the defaults are get and all)
    if (!r.el || r.el.hasAttribute('method') || r.method !== 'get') sub.setAttribute('method', r.method);
    if (!r.el || r.el.hasAttribute('replace') || r.replace !== 'all') sub.setAttribute('replace', r.replace);
    setOrDrop(sub, 'ref', r.ref);
    setOrDrop(sub, 'instance', r.instance);
    setMessage(sub, 'submit-done', r.done, r.doneLocked);
    setMessage(sub, 'submit-error', r.error, r.errorLocked);
    if (!r.el) {
      mk().append(sub);
      if (r.send) {
        const c = cursorTarget();
        place(el(`<fx-trigger><button>Send</button><fx-send submission="${r.id}"></fx-send></fx-trigger>`), c.target, c.mode);
      }
    }
  }
}

gear.onclick = () => openSettings();

const ACTIONS = '<div class="actions"><button type="button" id="cancelProps">Cancel</button><button type="button" id="applyProps" class="primary">Apply</button></div>';

function fieldsHtml(fields) {
  let rules = false;
  return fields.map(x => {
    const head = x.group && !rules ? ((rules = true), `<div class="grp">${x.group}</div>`) : '';
    if (x.kind === 'check') return `${head}<label class="sw"><input type="checkbox" name="${x.key}" ${x.value ? 'checked' : ''}> ${x.label}${x.hint ? ` <small>${x.hint}</small>` : ''}</label>`;
    const input = x.kind === 'select'
      ? `<select name="${x.key}">${x.options.map(o => [].concat(o)).map(([v, t]) => `<option value="${v}" ${String(x.value) === v ? 'selected' : ''}>${t ?? v}</option>`).join('')}</select>`
      : `<input type="text" name="${x.key}" value="${esc(x.value)}" ${x.readonly ? 'readonly' : ''} ${x.placeholder ? `placeholder="${esc(x.placeholder)}"` : ''} autocomplete="off">`;
    const [key, ...shownFor] = x.showWhen ?? [];
    const when = x.showWhen ? ` data-show="${key}=${shownFor.join('|')}" ${shownFor.includes(String(fields.find(y => y.key === key)?.value)) ? '' : 'hidden'}` : '';
    const picker = x.pick ? pickerHtml(x.key, x.pick, refChain(up(pending.src))) : '';
    return `${head}<label class="f"${when}>${x.label}${x.required ? ' <b>*</b>' : ''}${input}${picker}${x.hint ? `<small>${x.hint}</small>` : ''}${x.validate ? `<small class="err" data-err="${x.key}"></small>` : ''}</label>${x.open ? '<button type="button" class="link" data-open-src>Open that file in a new tab</button>' : ''}`;
  }).join('');
}

/* ---------- picking a ref from the data ---------- */

/**
 * Every node of the data the running page holds for the current form (so data loaded from files too), as the ref that
 * selects it from the root: {ref, group, leaf, attr, rows, kids}. Items of a list are one node.
 */
function dataNodes() {
  const fore = rootFore();
  const running = fore && liveOf(fore.getAttribute('data-fs'));
  if (!running) return [];
  const instancesOf = f => [...f.querySelectorAll('fx-instance')].filter(i => i.closest('fx-fore') === f);
  const instances = instancesOf(running);
  const main = instances.find(i => i.id === 'default') ?? instances[0];
  // a nested form also reaches what the forms around it share; a name of its own hides a shared one
  const names = new Set(instances.map(i => i.id || 'default'));
  const shared = new Set();
  for (let f = running.parentElement?.closest('fx-fore'); f; f = f.parentElement?.closest('fx-fore')) {
    for (const i of instancesOf(f).filter(i => i.hasAttribute('shared') && !names.has(i.id || 'default'))) {
      names.add(i.id || 'default');
      shared.add(i);
    }
  }
  const found = new Map();
  for (const inst of [...instances, ...shared]) {
    const json = inst.type === 'json';
    const call = `instance('${inst.id || 'default'}')`;
    const prefix = inst === main ? '' : `${call}${json ? '' : '/'}`;
    const group = inst === main ? 'default' : shared.has(inst) ? `${call}, shared` : call;
    const note = (path, parent, step, info) => {
      const ref = prefix + path;
      let node = found.get(ref);
      if (node) node.rows = true; // met again: there are several of them
      else if (found.size < 500) found.set(ref, (node = { ref, group, json, kids: [], ...info }));
      const above = parent && found.get(prefix + parent);
      if (above && info.leaf && !above.kids.includes(step)) above.kids.push(step);
    };
    const walkXml = (element, path) => {
      for (const a of element.attributes) {
        if (a.name === 'data-fs' || a.name.startsWith('xmlns')) continue;
        note(path ? `${path}/@${a.name}` : `@${a.name}`, path, `@${a.name}`, { leaf: true, attr: true });
      }
      for (const child of element.children) {
        const next = path ? `${path}/${child.localName}` : child.localName;
        const leaf = !child.children.length;
        note(next, path, child.localName, { leaf, rows: !leaf });
        walkXml(child, next);
      }
    };
    const walkJson = (value, path) => {
      if (!value || typeof value !== 'object') return;
      for (const [key, v] of Object.entries(value)) {
        const step = Array.isArray(value) ? '?*' : `?${key}`;
        if (step !== '?*' && !/^[A-Za-z_][\w-]*$/.test(key)) continue;
        note(path + step, path, step, { leaf: !v || typeof v !== 'object', rows: step === '?*' });
        walkJson(v, path + step);
      }
    };
    const data = inst.instanceData;
    if (json) walkJson(data, '');
    else if (inst.type !== 'text' && (data?.documentElement ?? data?.firstElementChild)) walkXml(data.documentElement ?? data.firstElementChild, '');
  }
  return [...found.values()];
}

/** the path an element's refs count from, given the refs around it, outermost first */
function baseOf(refs) {
  let base = '';
  for (const written of refs) {
    const r = written.trim().replace(/^instance\((?:'default'|"default")?\)\/?/, '');
    if (r === '.' || r === '') continue;
    if (r.startsWith('instance(') || !base) base = r;
    else base += r.startsWith('?') ? r : `/${r}`;
  }
  return base;
}

const WANTED = { leaf: n => n.leaf, node: n => !n.attr, rows: n => n.rows && !n.attr };

/** a list to choose a ref from, for the input of that name: what is below the element's own data comes first */
function pickerHtml(name, want, refs) {
  const base = baseOf(refs);
  const groups = new Map(base ? [['here', []]] : []);
  for (const n of dataNodes().filter(WANTED[want])) {
    const below = base && n.ref.startsWith(base) && ['/', '?'].includes(n.ref[base.length]);
    let value = n.ref;
    let group = n.group;
    if (base && (below || n.ref === base)) {
      value = n.ref === base ? '.' : n.ref.slice(base.length).replace(/^\//, '');
      group = 'here';
    } else if (base && group === 'default') {
      value = `instance('default')${n.json ? '' : '/'}${n.ref}`; // seen from inside, the root has to be named
    }
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(`<option value="${esc(value)}" data-kids="${esc(JSON.stringify(n.kids))}">${esc(value)}</option>`);
  }
  const lists = [...groups].filter(([, o]) => o.length).map(([label, o]) => `<optgroup label="${esc(label)}">${o.join('')}</optgroup>`);
  return lists.length ? `<select class="pick" data-pick="${name}"><option value="">pick from the data…</option>${lists.join('')}</select>` : '';
}

/** is the input still showing what was picked for it? */
const isPicked = name => !!pending.picked?.[name] && form.elements[name].value === pending.picked[name].value;

/**
 * Expressions need a plain data path for their bind: where the picked ref is not one they are not offered. A switch is
 * off while there is an expression, which says the same thing in its own way.
 */
function syncRules() {
  if (!form.elements.required) return;
  const type = form.elements.type?.value ?? 'src';
  const plain = !isPicked('name') || SIMPLE.test(form.elements.name.value) || form.elements.name.value === '.';
  for (const k of ['requiredExpr', 'readonlyExpr', 'constraint', 'relevant']) if (form.elements[k]) form.elements[k].disabled = !plain;
  for (const k of ['required', 'readonly']) {
    const expr = plain && !!form.elements[`${k}Expr`]?.value.trim();
    form.elements[k].disabled = expr || (!plain && !canNative(type, k));
  }
}

form.addEventListener('change', e => {
  const name = e.target.dataset?.pick;
  const option = name && e.target.selectedOptions[0];
  if (!pending || !option?.value) return;
  form.elements[name].value = option.value;
  (pending.picked ??= {})[name] = { value: option.value, kids: JSON.parse(option.dataset.kids) };
  e.target.value = '';
  const f = pending.fields.find(x => x.key === name);
  if (f) f.touched = true; // the name no longer follows the label
  syncRules();
  checkProps();
});

/* ---------- what a button does ---------- */

const idsOf = name => [...elements(rootFore())].filter(x => x.localName === name).map(x => x.id);

/** the actions the dialog can write, with their attributes; "text" is the content of the element */
const ACTION_FIELDS = {
  'fx-setvalue': [
    { key: 'ref', required: true, placeholder: 'the data to change', pick: 'leaf' },
    { key: 'value', placeholder: "an expression, like 'done' or ../price * 2" },
  ],
  'fx-insert': [{ key: 'ref', pick: 'node', required: true, placeholder: 'the rows to add to, like items/item' }],
  'fx-delete': [{ key: 'ref', pick: 'node', required: true, placeholder: 'the data to remove (. inside a repeat: this row)' }],
  'fx-send': [{ key: 'submission', required: true, choices: () => kidsOf('fx-submission').map(x => x.id), none: 'add one in Settings, tab fx-submission' }],
  'fx-message': [{ key: 'text', required: true, placeholder: 'what to say' }],
  'fx-toggle': [{ key: 'case', required: true, choices: () => idsOf('fx-case'), none: 'add a Switch or Tabs first' }],
  'fx-show': [{ key: 'dialog', required: true, choices: () => idsOf('dialog'), none: 'add a Dialog first' }],
  'fx-hide': [{ key: 'dialog', required: true, choices: () => idsOf('dialog'), none: 'add a Dialog first' }],
};

/** the children of a trigger that happen when it is activated: everything of Fore's but its messages about itself */
const actionsOf = trigger => [...trigger.children].filter(c => c.localName.startsWith('fx-') && !['fx-alert', 'fx-hint'].includes(c.localName));

/** the fields of an action; one that is written with its content (fx-setvalue, fx-message) is shown that way */
function actionFields(r) {
  const known = ACTION_FIELDS[r.tag];
  if (!known || !r.el) return known;
  const text = !!r.el.textContent.trim();
  if (r.tag === 'fx-setvalue' && text && !r.el.hasAttribute('value')) return [known[0], { key: 'text' }];
  if (r.tag === 'fx-message' && r.el.hasAttribute('value')) return [{ key: 'value' }];
  return known;
}

const actionValue = (r, key) => (key === 'text' ? r.el?.textContent.trim() : r.el?.getAttribute(key)) ?? '';

function actionCard(r, n) {
  const fields = actionFields(r);
  const head = r.el
    ? `<code>&lt;${esc(r.tag)}&gt;</code>`
    : `<label class="f">action<select name="a${n}-tag">${options(Object.keys(ACTION_FIELDS), r.tag)}</select></label>`;
  const body = (fields ?? []).map(f => {
    const name = `a${n}-${f.key}`;
    const choices = f.choices?.().filter(Boolean);
    // a new action starts with the first thing it could mean; what the page has stays as it is, even when empty
    const preset = !r.el && choices?.length;
    const value = preset ? choices[0] : actionValue(r, f.key);
    const locked = f.key === 'text' && r.el?.children.length > 0;
    const input = choices
      ? `<select name="${name}">${options(preset ? choices : ['', ...choices], value)}</select>${choices.length ? '' : `<small>There is none in this form yet: ${f.none}.</small>`}`
      : `<input type="text" name="${name}" value="${esc(value)}" ${locked ? 'readonly' : ''} placeholder="${esc(f.placeholder ?? '')}" autocomplete="off">`;
    // a ref of an action counts from where its button stands
    const picker = f.pick ? pickerHtml(name, f.pick, [...refChain(up(pending.src)), pending.src.getAttribute('ref') ?? '']) : '';
    return `<label class="f">${f.key}${f.required && !r.el ? ' <b>*</b>' : ''}${input}${picker}${locked ? '<small>This has markup of its own: change it in the source.</small>' : ''}</label>`;
  });
  const unknown = fields ? '' : '<small>Change it in the source (&lt;/&gt;).</small>';
  return `<fieldset class="card" data-card="action:${n}">${head}${body.join('')}${unknown}<button type="button" class="rm" data-rm="action:${n}">Remove</button></fieldset>`;
}

/** what the inputs of a card show, to tell later which of them were changed */
function showAction(r, n) {
  r.shown = Object.fromEntries((actionFields(r) ?? []).map(f => [f.key, form.elements[`a${n}-${f.key}`].value]));
}

/** a new action needs its required values; what the page already has is left to the page */
const actionsOk = () =>
  live('action').every(({ r, n }) => r.el || actionFields(r).every(f => !f.required || val(`a${n}-${f.key}`)));

const collectActions = rows =>
  rows.map((r, n) => ({
    ...r,
    values: Object.fromEntries((actionFields(r) ?? []).map(f => [f.key, form.elements[`a${n}-${f.key}`].value])),
  }));

function applyActions(trigger, rows) {
  for (const r of rows) {
    if (r.removed) {
      r.el?.remove();
      continue;
    }
    const node = r.el ?? el(`<${r.tag}></${r.tag}>`);
    for (const [key, value] of Object.entries(r.values)) {
      if (r.el && value === r.shown[key]) continue;
      if (key === 'text') node.textContent = value;
      else setOrDrop(node, key, value.trim());
    }
    if (!r.el) trigger.append(node);
  }
}

function openProps(src, isNew, kind) {
  const fields = propsFields(src, isNew);
  const trigger = src.localName === 'fx-trigger';
  if (!fields.length && !trigger) return false;
  pending = { src, isNew, kind, done: false, fields };
  if (trigger) pending.rows = { action: actionsOf(src).map(a => ({ el: a, tag: a.localName })) };
  const list = trigger
    ? `<div class="grp">actions</div><div data-list="action">${pending.rows.action.map(actionCard).join('')}</div><button type="button" class="addrow" data-add="action">＋ action</button>`
    : '';
  form.innerHTML = `<h3>${isNew ? 'New' : 'Edit'} ${esc(kindName(src).toLowerCase())}</h3><code class="tagline" title="The element this is about">${esc(tagLabel(src))}</code>` + fieldsHtml(fields) + list + ACTIONS;
  pending.rows?.action.forEach(showAction);
  pending.initial = formValues();
  dlg.showModal();
  syncRules();
  checkProps();
  form.querySelector('input:not([readonly]), select')?.focus();
  form.querySelector('input[type=text]:not([readonly])')?.select();
  return true;
}

const formValues = () => Object.fromEntries(pending.fields.map(x => {
  const i = form.elements[x.key];
  return [x.key, x.kind === 'check' ? i.checked : i.value];
}));

/**
 * The values the user changed. Only these are written into an existing element: the dialog knows less than the page can
 * say (a label with markup, say), so writing back what it merely showed would lose that.
 */
const changedValues = () => Object.fromEntries(Object.entries(formValues()).filter(([k, v]) => v !== pending.initial[k]));

function checkProps() {
  if (!pending) return;
  let ok = pending.fields.every(x => !x.required || form.elements[x.key].value.trim());
  if (pending.settings) ok = settingsOk() && ok;
  else if (pending.rows) ok = actionsOk() && ok;
  for (const x of pending.fields.filter(x => x.validate)) {
    const msg = isPicked(x.key) ? '' : x.validate(form.elements[x.key].value);
    form.querySelector(`[data-err="${x.key}"]`).textContent = msg;
    if (msg) ok = false;
  }
  $('#applyProps').disabled = !ok;
}

form.addEventListener('input', e => {
  if (!pending || e.target.dataset.pick) return; // a picker is handled on change
  delete pending.picked?.[e.target.name]; // typed over: no longer what was picked
  for (const lab of form.querySelectorAll('[data-show]')) {
    const [key, value] = lab.dataset.show.split('=');
    lab.hidden = !value.split('|').includes(form.elements[key]?.value);
  }
  if (pending.settings) syncSettings();
  else syncRules();
  const kindOf = /^a(\d+)-tag$/.exec(e.target.name);
  if (kindOf) {
    const n = Number(kindOf[1]);
    const r = pending.rows.action[n];
    r.tag = e.target.value;
    form.querySelector(`[data-card="action:${n}"]`).outerHTML = actionCard(r, n);
    form.elements[e.target.name].focus();
  }
  const f = pending.fields.find(x => x.key === e.target.name);
  if (f?.key === 'name') f.touched = true;
  // the name follows the label until the user edits it
  const follower = f && pending.fields.find(x => x.follows === f.key);
  if (follower && !follower.touched) form.elements[follower.key].value = slug(e.target.value);
  checkProps();
});
form.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !$('#applyProps').disabled) {
    e.preventDefault();
    $('#applyProps').click();
  }
});
form.addEventListener('click', e => {
  if (e.target.id === 'cancelProps') {
    dlg.close('cancel');
    return settle();
  }
  // the form behind a src is edited in a tab of its own: this page, and what is not saved of it, stays as it is
  if (e.target.closest?.('[data-open-src]')) {
    const file = new URL(form.elements.src.value.trim(), state.base).href;
    window.open(`${location.pathname}?open=${encodeURIComponent(file)}`, '_blank');
    return;
  }
  const tab = e.target.closest?.('[data-tab]');
  if (tab && pending?.settings) showTab(tab.dataset.tab);
  const add = e.target.closest?.('[data-add]');
  if (add && pending?.rows) {
    const kind = add.dataset.add;
    const [blank, card, first] = {
      instance: [blankInstance, instanceCard, 'i#-id'],
      submission: [blankSubmission, submissionCard, 's#-id'],
      action: [() => ({ el: null, tag: 'fx-setvalue' }), actionCard, 'a#-tag'],
      bind: [() => ({ el: null }), bindCard, 'b#-ref'],
    }[kind];
    const row = blank();
    pending.rows[kind].push(row);
    const n = pending.rows[kind].length - 1;
    form.querySelector(`[data-list="${kind}"]`).insertAdjacentHTML('beforeend', card(row, n));
    const input = form.querySelector(`[name="${first.replace('#', n)}"]`);
    input.focus();
    if (first.endsWith('-id')) input.select(); // typing replaces the suggested id
    if (pending.settings) syncSettings();
    checkProps();
  }
  const rm = e.target.closest?.('[data-rm]');
  if (rm && pending?.rows && !rm.disabled) {
    const [kind, n] = rm.dataset.rm.split(':');
    pending.rows[kind][Number(n)].removed = true;
    rm.closest('.card').hidden = true;
    if (pending.settings) syncSettings();
    checkProps();
  }
  if (e.target.id === 'applyProps' && pending) {
    const p = pending;
    const v = p.isNew ? formValues() : changedValues();
    const s = p.settings ? collectSettings(p) : null;
    if (p.rows?.action) v.actions = collectActions(p.rows.action);
    v.picked = Object.fromEntries(Object.entries(p.picked ?? {}).filter(([name]) => isPicked(name)));
    p.done = true;
    dlg.close('apply');
    if (p.settings) {
      commit(() => inForm(p.src, () => applySettings(p, v, s)));
    } else if (p.isNew) {
      applyProps(p.src, v, true);
      render();
    } else {
      commit(() => applyProps(p.src, v, false));
    }
    settle();
  }
});

/** the dialog is closed: forget what it was about */
function settle() {
  const p = pending;
  pending = null;
  if (p && !p.done && p.isNew) {
    // cancelled: take the half-made element back out
    restore(state.undo.pop());
    render();
  }
}
// This is for Escape. The event comes late: after Cancel or Apply the next dialog may be open already, and what is
// pending then is that one's.
dlg.addEventListener('close', () => {
  if (!dlg.open) settle();
});

function childOf(src, name) {
  return [...src.children].find(c => c.localName === name);
}

/** a field can be renamed when it is bound to one plain name that nothing else depends on in a way we cannot follow */
function renamable(ctrl) {
  const ref = ctrl.getAttribute('ref') || '';
  return /^[A-Za-z_][\w.-]*$/.test(ref) && !!chainPath(ctrl);
}

/** names already taken next to a field's data node */
function siblingNames(ctrl) {
  const nodes = contextNodes(up(ctrl)) ?? [];
  return new Set(nodes.flatMap(n => [...n.children].map(k => k.localName)));
}

/** renames the data of a field everywhere: the node in every item, the fields bound to it, and its rules */
function renameField(ctrl, name) {
  const old = ctrl.getAttribute('ref');
  const oldPath = chainPath(ctrl);
  const sameData = [...elements(state.doc.documentElement)].filter(
    x => ['fx-control', 'fx-output'].includes(x.localName) && formOf(x) === rootFore() && x.getAttribute('ref') === old && chainPath(x) === oldPath,
  );
  const binds = bindsAt(oldPath); // looked up before anything has the new name
  for (const n of contextNodes(up(ctrl)) ?? []) {
    const k = [...n.children].find(c => c.localName === old);
    if (!k) continue;
    const renamed = state.doc.createElement(name);
    while (k.firstChild) renamed.append(k.firstChild);
    k.replaceWith(renamed);
  }
  for (const x of sameData) x.setAttribute('ref', name);
  for (const b of binds) {
    const ref = b.getAttribute('ref');
    if (ref && ref !== '.') b.setAttribute('ref', ref.replace(/[^/]+$/, name));
  }
}

/** the heading of a group or section */
function setTitle(src, v) {
  if (!('title' in v)) return;
  let h = [...src.children].find(c => /^h[1-6]$/.test(c.localName));
  if (v.title && !h) src.prepend((h = el('<h3></h3>')));
  if (h) v.title ? (h.textContent = v.title) : h.remove();
}

/** v holds all values of a new element, but only the changed ones of an existing one */
function applyProps(src, v, isNew) {
  if (src.localName === 'fx-control') {
    // picked from the data: bind to that node as it is. Typed: rename the node, or make a new one.
    if (v.picked?.name) src.setAttribute('ref', v.name);
    else if (!isNew && 'name' in v && renamable(src) && slug(v.name) !== src.getAttribute('ref')) renameField(src, slug(v.name));
    if (isNew && 'name' in v && !v.picked?.name) {
      const name = addDataNode(up(src), v.name);
      const external = v.name.trim();
      // no data of its own to add to (it comes from a file): bind to the node the form is meant to have
      if (name) src.setAttribute('ref', name);
      else if (SIMPLE.test(external)) src.setAttribute('ref', external);
      else src.removeAttribute('ref');
    }
    if ('label' in v) {
      if (!childOf(src, 'label')) src.prepend(el('<label></label>'));
      childOf(src, 'label').textContent = v.label;
    }
    const path = absRef(src); // null when the field has no plain data path to attach a bind to
    const binds = path ? bindsAt(path) : [];
    const flags = Object.fromEntries(['required', 'readonly'].map(name => [name, flagOf(src, binds, name)]));
    if (v.src?.trim()) src.setAttribute('src', v.src.trim());
    const retyped = 'type' in v && v.type !== widgetType(src);
    if (retyped) setWidget(src, v.type);
    if ('option' in v && ['select', 'radio'].includes(widgetType(src)) && (choicesOf(src)?.simple ?? true)) setChoices(src, v.option);
    const touched = new Set();
    const write = (name, value) => {
      if (!path) return;
      let bind = ruleBind(bindsAt(path), name);
      if (!bind && !value) return;
      bind ??= addBind(path);
      setRule(bind, name, value);
      touched.add(bind);
    };
    for (const name of ['required', 'readonly']) {
      const was = flags[name];
      // a new kind of input keeps what was said about the old one
      if (!(name in v) && !(`${name}Expr` in v) && !(retyped && was.on)) continue;
      const expr = (v[`${name}Expr`] ?? was.expr).trim();
      const on = !expr && (v[name] ?? was.on);
      const native = on && canNative(widgetType(src), name);
      setNative(src, name, native);
      write(name, expr || (on && !native));
    }
    for (const name of ['constraint', 'relevant']) if (name in v) write(name, v[name]);
    // a bind goes when nothing is left of it; it may say more than the dialog knows (calculate, type, nested binds)
    for (const b of touched) if (isEmptyBind(b)) b.remove();
    if ('alert' in v) {
      let a = childOf(src, 'fx-alert');
      if (v.alert && !a) src.append((a = el('<fx-alert></fx-alert>')));
      if (a) v.alert ? (a.textContent = v.alert) : a.remove();
    }
  } else if (src.localName === 'fx-fore') {
    for (const [attr] of FORE_ATTRS) {
      if (!(attr in v)) continue;
      if (['create-nodes', 'show-confirmation', 'strict'].includes(attr)) v[attr] ? src.setAttribute(attr, '') : src.removeAttribute(attr);
      else v[attr].trim() ? src.setAttribute(attr, v[attr].trim()) : src.removeAttribute(attr);
    }
  } else if (src.localName === 'fx-output') {
    if ('label' in v) {
      const text = v.label.trim();
      let l = childOf(src, 'label');
      if (text && !l) src.prepend((l = el('<label slot="label"></label>'))); // the output shows its label through that slot
      if (l) text ? (l.textContent = text) : l.remove();
    }
    if (v.picked?.name) src.setAttribute('ref', v.name);
    else if (isNew && 'name' in v) {
      const want = v.name.trim();
      const nodes = contextNodes(up(src));
      if (!nodes) SIMPLE.test(want) ? src.setAttribute('ref', want) : src.removeAttribute('ref');
      else if (nodes[0] && [...nodes[0].children].some(c => c.localName === slug(want))) src.setAttribute('ref', slug(want)); // it shows what is already there
      else src.setAttribute('ref', addDataNode(up(src), want));
    }
  } else if (src.localName === 'fx-upload') {
    if ('label' in v) {
      if (!childOf(src, 'label')) src.prepend(el('<label></label>'));
      childOf(src, 'label').textContent = v.label;
    }
    if (v.picked?.name) src.setAttribute('ref', v.name);
    else if (isNew) src.setAttribute('ref', addDataNode(up(src), v.name) ?? v.name.trim());
    if ('accept' in v) setOrDrop(src, 'accept', v.accept.trim());
  } else if (src.localName === 'dialog') {
    setTitle(src, v);
    if ('id' in v && v.id.trim() !== src.id) {
      const [from, to] = [src.id, v.id.trim()];
      for (const a of elements(rootFore())) if (['fx-show', 'fx-hide'].includes(a.localName) && a.getAttribute('dialog') === from) a.setAttribute('dialog', to);
      src.id = to;
    }
  } else if (src.localName === 'fx-switch') {
    if ('cases' in v || 'buttons' in v) adjustSwitch(src, Number(v.cases ?? casesOf(src).length), v.buttons ?? togglesOf(src).length > 0);
  } else if (src.localName === 'details') {
    if ('summary' in v) {
      let sum = childOf(src, 'summary');
      if (!sum) src.prepend((sum = el('<summary></summary>')));
      sum.textContent = v.summary;
    }
    if ('open' in v) v.open ? src.setAttribute('open', '') : src.removeAttribute('open');
  } else if (src.localName === 'section') {
    setTitle(src, v);
  } else if (src.localName === 'fx-trigger') {
    if ('label' in v) childOf(src, 'button').textContent = v.label;
    if (v.actions) applyActions(src, v.actions);
  } else if (TEXTY.test(src.localName)) {
    if ('text' in v) src.textContent = v.text;
  } else if (src.classList.contains('fs-repeat')) {
    if (isNew) finishRepeat(src, v.name, v.picked?.name);
  } else if (src.localName === 'fx-group') {
    setTitle(src, v);
    if (!('cols' in v) && !('card' in v)) return;
    if ('cols' in v) {
      src.classList.remove(...[...src.classList].filter(c => /^fs-cols-\d$/.test(c)));
      if (Number(v.cols) > 1) src.classList.add(`fs-cols-${v.cols}`);
    }
    if ('card' in v) src.classList.toggle('fs-card', v.card);
    if (!src.className) src.removeAttribute('class');
    ensureLayout();
  }
}

/* ---------- source: whatever the dialogs do not know ---------- */

const srcDlg = $('#srcDlg');
let sourceJob = null; // {el, text}: what the source editor was opened with; el is null for the whole page

/** browsers write < and > in attribute values as entities; in the editor an expression reads as it is typed */
const readable = html => html.replace(/<[a-zA-Z][^<>]*>/g, tag => tag.replace(/&gt;/g, '>').replace(/&lt;/g, '<'));

/** the markup of an element as it is saved, moved to the left margin */
function elementSource(node) {
  const c = node.cloneNode(true);
  const holder = state.doc.createElement('div');
  holder.append(c);
  for (const t of [...elements(holder)].filter(isPartTemplate)) t.remove();
  for (const e of elements(holder)) e.removeAttribute('data-fs');
  const html = readable(holder.innerHTML);
  if (/<(pre|textarea)\b/i.test(html)) return html;
  const indents = html.split('\n').slice(1).filter(l => l.trim()).map(l => l.match(/^[ \t]*/)[0].length);
  return indents.length ? html.replace(new RegExp(`\n[ \\t]{${Math.min(...indents)}}`, 'g'), '\n') : html;
}

async function openSource(node) {
  await import('../fore-codemirror/dist/fore-codemirror-bundle.js');
  const text = node ? elementSource(node) : readable(serialize(true));
  sourceJob = { el: node, text };
  $('#srcTitle').textContent = node ? `Source of <${node.localName}>` : `Source of ${state.name}`;
  $('#srcErr').textContent = '';
  srcDlg.showModal();
  const editor = $('#srcDlg fore-codemirror');
  editor.content = text;
  editor.focus();
}

/** includes keep the parts that were loaded and edited, as they are saved in files of their own */
function keepParts(root) {
  const parts = new Map([...elements(root)].filter(isPartTemplate).map(t => [t.getAttribute('data-fs-part'), t.innerHTML]));
  return newRoot => {
    for (const inc of [...elements(newRoot)].filter(e => e.localName === 'fx-include' && e.hasAttribute('src'))) {
      if (!parts.has(inc.getAttribute('src')) || [...inc.children].some(isPartTemplate)) continue;
      const t = inc.ownerDocument.createElement('template');
      t.setAttribute('data-fs-part', inc.getAttribute('src'));
      t.innerHTML = parts.get(inc.getAttribute('src'));
      inc.append(t);
    }
  };
}

/** replaces an element, or the whole page, by what was typed. Returns what is wrong with it, if anything. */
function applySource({ el: node, text }, typed) {
  if (typed === text) return '';
  if (node) {
    const t = state.doc.createElement('template');
    t.innerHTML = typed.trim();
    const first = t.content.firstElementChild;
    if (!first) return 'There is no element here. To delete it, use 🗑.';
    for (const e of elements(t.content)) e.removeAttribute('data-fs');
    first.setAttribute('data-fs', node.getAttribute('data-fs'));
    commit(() => {
      const restoreParts = keepParts(node);
      const holder = state.doc.createElement('div');
      holder.append(...t.content.childNodes);
      restoreParts(holder);
      node.replaceWith(...holder.childNodes);
      assignIds();
    });
  } else {
    const doc = new DOMParser().parseFromString(typed.trimEnd(), 'text/html');
    if (rootFore() && !doc.querySelector('fx-fore')) return 'The page has to keep its <fx-fore> element.';
    commit(() => {
      const restoreParts = keepParts(state.doc.documentElement);
      state.doc = doc;
      restoreParts(doc.documentElement);
      for (const e of elements(doc.documentElement)) e.removeAttribute('data-fs');
      assignIds();
      state.cursor = null;
    }, null);
  }
  return '';
}

$('#srcCancel').onclick = () => srcDlg.close();
$('#srcApply').onclick = () => {
  const problem = applySource(sourceJob, $('#srcDlg fore-codemirror').content);
  $('#srcErr').textContent = problem;
  if (!problem) srcDlg.close();
};

/* ---------- adding things ---------- */

/** inserts a new element and, if it has anything to fill in, asks for it; cancelling undoes the insert */
function startNew(kind, target, mode) {
  snapshot();
  const node = insertNew(kind, target, mode);
  state.selected = node.getAttribute('data-fs');
  // after a layout container the next thing most likely goes into it
  state.cursor = { id: state.selected, mode: ['cols2', 'cols3', 'group', 'section', 'details', 'dialog'].includes(kind) ? 'into' : 'after' };
  if (!openProps(node, true, kind)) render();
}

function addAtCursor(kind) {
  const c = cursorTarget();
  pop.hidden = true;
  startNew(kind, c.target, c.mode);
}

const PALETTE = [
  ['Controls', [
    ['text', 'Aa', 'Text'], ['textarea', '¶', 'Long text'], ['number', '12', 'Number'], ['email', '@', 'Email'],
    ['password', '••', 'Password'], ['tel', '☎', 'Phone'], ['url', '🔗', 'URL'], ['date', '📅', 'Date'],
    ['time', '◷', 'Time'], ['datetime-local', '🗓', 'Date & time'], ['checkbox', '☑', 'Checkbox'], ['radio', '◉', 'Radio'],
    ['select', '▾', 'Choice'], ['range', '⎯●', 'Range'], ['color', '🎨', 'Color'], ['upload', '⇪', 'Upload'],
    ['output', '＝', 'Output'], ['button', '⏺', 'Button'],
  ]],
  ['Container', [['group', '▭', 'Group'], ['cols2', '▥', '2 columns'], ['cols3', '▦', '3 columns'], ['repeat', '☰', 'Repeat'], ['switch', '⇄', 'Switch'], ['tabs', '⊟', 'Tabs'], ['dialog', '❐', 'Dialog']]],
  ['Content', [['heading', 'H', 'Heading'], ['paragraph', 'P', 'Paragraph'], ['section', '§', 'Section'], ['details', '▸', 'Details']]],
];
pop.innerHTML = PALETTE.map(([g, items]) => `<div class="grp">${g}</div><div class="tiles">${items.map(([k, i, t]) => `<div class="tile" draggable="true" data-kind="${k}"><i>${i}</i>${t}</div>`).join('')}</div>`).join('');
$('#addbtn').onclick = () => {
  pop.hidden = !pop.hidden;
  placeAdd();
};
pop.addEventListener('click', e => {
  const t = e.target.closest('.tile');
  if (t) addAtCursor(t.dataset.kind);
});
pop.addEventListener('dragstart', e => {
  const t = e.target.closest('.tile');
  dragging = { type: 'new', kind: t.dataset.kind };
  e.dataTransfer.setData(DRAG_TYPE, t.dataset.kind);
  e.dataTransfer.effectAllowed = 'copy';
  // Fade the menu so the page underneath is visible. Only opacity, and not at once: changing the drag source in the
  // first moments can make a browser drop the drag. Whatever is dropped on the faded menu goes to the page below it.
  setTimeout(() => dragging && pop.classList.add('dragging'), 250); // not when the drag is already over
});
pop.addEventListener('dragenter', e => dragging && pageAt(e) && dragEnterPage(e), true);
pop.addEventListener('dragover', e => {
  const at = dragging && pageAt(e);
  if (at) dragOverPage(e, at);
}, true);
pop.addEventListener('drop', e => {
  const at = dragging && pageAt(e);
  if (at) dropOnPage(e, at);
}, true);
pop.addEventListener('dragend', () => {
  dragging = null;
  drop = null;
  pop.classList.remove('dragging');
  pop.hidden = true;
  paintDyn();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') pop.hidden = true;
});

/* ---------- toolbar, palette, files ---------- */

tools.querySelector('#up').onclick = () => nudge(state.selected, -1);
tools.querySelector('#down').onclick = () => nudge(state.selected, 1);
tools.querySelector('#editprops').onclick = editSelected;
tools.querySelector('#elsource').onclick = () => openSource(findById(state.selected));
$('#source').onclick = () => openSource(null);
tools.querySelector('#del').onclick = () => remove(state.selected);
$('#grip').addEventListener('dragstart', e => {
  dragging = { type: 'move', id: state.selected };
  e.dataTransfer.setData(DRAG_TYPE, 'move');
  e.dataTransfer.effectAllowed = 'move';
});
$('#grip').addEventListener('dragend', () => {
  dragging = null;
  drop = null;
  paintDyn();
});

function onKey(e) {
  if (document.querySelector('dialog[open]')) return; // keys belong to the dialog, and its editor
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (e.key === 'Escape' && !typing && state.selected) {
    select(null); // clicking the form itself asks for its settings, so this is how nothing gets selected again
  } else if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
  } else if (!typing && state.selected && (e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault();
    remove(state.selected);
  }
}
document.addEventListener('keydown', onKey);

/**
 * Documentation pages (the demos) show their forms as <demo-snippet><template><fx-fore>… examples. Such a page
 * has no form of its own: each example is one, and is opened as a page of its own.
 */
const snippetsOf = doc => [...doc.querySelectorAll('template')].filter(t => t.content.querySelector('fx-fore'));

function snippetLabel(t) {
  const text = t.content.textContent.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 70) : [...new Set([...t.content.querySelectorAll('*')].map(e => e.localName))].slice(0, 5).join(' ');
}

function pickSnippet(list, html, name, base) {
  $('#pickForm').innerHTML =
    `<h3>This page shows ${list.length} examples</h3><p class="note">Pick the one to edit. It opens as a page of its own.</p>` +
    list.map((t, i) => `<button type="button" class="pick" data-n="${i + 1}"><b>Example ${i + 1}</b><span>${esc(snippetLabel(t))}</span></button>`).join('') +
    '<div class="actions"><button type="button" id="pickCancel">Cancel</button></div>';
  $('#pickDlg').showModal();
  $('#pickForm').onclick = e => {
    const b = e.target.closest('.pick');
    if (b) {
      $('#pickDlg').close();
      load(html, name, base, Number(b.dataset.n));
    } else if (e.target.id === 'pickCancel') $('#pickDlg').close();
  };
}

/** a form with a src is fetched from that file when the page runs: there is nothing in this page to edit */
function askExternalForm(src, base) {
  const url = base ? new URL(src, base) : null;
  const file = (url ?? new URL(src, 'http://x/')).pathname.split('/').pop();
  $('#extForm').innerHTML = `<h3>This form lives in another file</h3>
    <p class="note">The page only points to <code>${esc(src)}</code>, which is loaded when the page runs. ${url ? 'Edit that file instead?' : 'This page was loaded without an address, so that file cannot be found from here.'}</p>
    <div class="actions"><button type="button" id="extCancel">${url ? 'Cancel' : 'Close'}</button>${url ? `<button type="button" id="extOpen" class="primary">Open ${esc(file)}</button>` : ''}</div>`;
  $('#extDlg').showModal();
  $('#extForm').onclick = async e => {
    if (e.target.id === 'extCancel') $('#extDlg').close();
    else if (e.target.id === 'extOpen') {
      $('#extDlg').close();
      try {
        load(await fetchText(url), file, url.href);
      } catch (err) {
        alert(`Could not load ${file}.`);
      }
    }
  };
}

function load(html, name, base = null, snippet = null, fresh = false) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  state.snippets = 0;
  // a page with an address but no form of its own (a script builds what it shows) is opened for editing its source
  const list = doc.querySelector('fx-fore') ? [] : snippetsOf(doc);
  if (!doc.querySelector('fx-fore') && !list.length && !base) return alert('This file has no <fx-fore> element.');
  if (list.length) {
    if (list.length > 1 && snippet == null) return pickSnippet(list, html, name, base);
    const n = Math.min(Math.max(snippet ?? 1, 1), list.length);
    // the page's scripts stay (they load Fore and the widgets), except what only wires up the documentation page
    const scripts = [...doc.body.querySelectorAll('script')].filter(x => x.hasAttribute('src') || !x.textContent.includes('demo-snippet'));
    doc.body.replaceChildren(...[...list[n - 1].content.childNodes].map(c => doc.importNode(c, true)), ...scripts.flatMap(x => [x, '\n']));
    name = `${name.replace(/\.html?$/, '')}-example-${n}.html`;
    state.snippets = list.length;
  }
  // checked after the examples are unwrapped: an example can be a form that only points to another file
  const outer = doc.querySelector('fx-fore');
  if (outer?.hasAttribute('src')) return askExternalForm(outer.getAttribute('src'), base);
  const show = () => {
    state.doc = doc;
    state.name = name;
    state.base = base;
    state.undo = [];
    state.redo = [];
    state.selected = null;
    state.cursor = null;
    state.counter = 0;
    // inline instances are parsed by the browser as HTML; Fore reports an error unless they say so
    for (const i of doc.querySelectorAll('fx-instance:not([src]):not([type])')) {
      if (i.firstElementChild) i.setAttribute('type', 'html');
    }
    assignIds();
    if (fresh) setTheme(true);
    state.saved = savedText();
    const section = fresh && rootFore().querySelector(':scope > fx-group');
    if (section) {
      // start inside the section: the first things added go into it
      state.selected = section.getAttribute('data-fs');
      state.cursor = { id: state.selected, mode: 'into' };
    }
    render();
  };
  partCache.clear();
  // the parts of a page are fetched first; a page picked from disk has no location to find them from
  if (base && [...elements(doc)].some(e => e.localName === 'fx-include' && e.hasAttribute('src'))) {
    state.loading = true; // the page is on its way: nothing else is to be shown meanwhile
    expandIncludes(doc, base).then(() => {
      state.loading = false;
      show();
    });
  } else show();
}

// no button for this: pages are opened with ?open= (or the Edit button of a page); the automated tests choose files here
$('#file').onchange = async e => {
  const f = e.target.files[0];
  if (f) load(await f.text(), f.name);
  e.target.value = '';
};
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
  a.download = name;
  a.click();
}
/** everything Save writes: the page, and the parts that differ from their files */
const savedText = () => [serialize(true), ...(state.base ? partFiles().filter(p => p.changed).map(p => p.text) : [])].join('\0');

/** is there work that leaving the studio would lose? Also what is typed in the source editor but not applied. */
const unsaved = () =>
  !!state.doc && (savedText() !== state.saved || (srcDlg.open && $('#srcDlg fore-codemirror').content !== sourceJob.text));

window.addEventListener('beforeunload', e => {
  if (!unsaved()) return;
  e.preventDefault();
  e.returnValue = '';
});

$('#save').onclick = () => {
  state.saved = savedText();
  download(state.name, serialize(true));
  // the parts pulled in through includes go to their own files, but only the ones that were changed
  partFiles()
    .filter(p => p.changed)
    .forEach((p, i) => setTimeout(() => download(p.name, p.text), 250 * (i + 1)));
};
$('#undo').onclick = undo;
$('#redo').onclick = redo;
$('#theme').onchange = e => commit(() => setTheme(e.target.checked));
$('#edit').onchange = e => {
  state.edit = e.target.checked;
  render();
};
/**
 * The viewer keeps instance panels closed until someone opens them, and remembers which ones are open (by a key per
 * instance). Showing the data is the point of pressing Data, so the studio opens the panels of this page's instances.
 */
function openLens() {
  const keys = [];
  [...state.doc.querySelectorAll('fx-fore')].forEach((fore, n) => {
    const foreId = fore.id || `fx-fore-${n}`;
    for (const inst of fore.querySelectorAll('fx-instance')) {
      if (inst.closest('fx-fore') !== fore) continue;
      keys.push(`${foreId}#${inst.id ? inst.id : inst.hasAttribute('data-src') ? `lookup:${inst.getAttribute('data-src')}` : 'default'}`);
    }
  });
  try {
    localStorage.setItem('lens-open', 'true');
    const known = JSON.parse(localStorage.getItem('lens-panels-keys') || '[]');
    localStorage.setItem('lens-panels-keys', JSON.stringify([...new Set([...known, ...keys])]));
  } catch (e) {
    /* no storage: the viewer starts as it likes */
  }
}

$('#data').onclick = () => {
  state.lens = !state.lens;
  if (state.lens) openLens();
  render();
};

// ?open=<url> loads a page from a URL (relative resources resolve against it)
const q = new URLSearchParams(location.search).get('open');
if (q) {
  const url = new URL(q, location.href);
  const snippet = Number(new URLSearchParams(location.search).get('snippet')) || null;
  fetchText(url)
    .then(t => {
      if (t == null) throw new Error('not found');
      load(t, url.pathname.split('/').pop(), url.href, snippet);
    })
    .catch(() => alert(`Could not load ${url.pathname.split('/').pop()}.`))
    .finally(() => {
      if (!state.doc && !state.loading) openTemplate(); // refused or still being asked: start from a new page meanwhile
    });
} else {
  openTemplate();
}

/** a new page: the template page, opened with its address as the base of the new page */
function openTemplate() {
  const params = new URLSearchParams(location.search);
  const file = params.get('template') || (params.get('new') === 'empty' ? 'template/empty.html' : 'template/page.html');
  const url = new URL(file, location.href);
  fetchText(url)
    .then(t => {
      if (t == null) throw new Error('not found');
      // a page opened meanwhile (the form in another file, asked about at start) is not to be replaced
      if (!state.doc) load(t, 'untitled.html', url.href, null, true);
    })
    .catch(() => {
      alert(`The template page ${url.pathname.split('/').pop()} was not found: starting with a bare page.`);
      load(FALLBACK, 'untitled.html', null, null, true);
    });
}

/** read-only hooks for the automated tests (cypress/e2e/studio): they observe, they never change anything */
window.__studio = {
  loads: () => state.loads,
  snippets: () => state.snippets,
  parts: () => partFiles().map(({ src, name, text, changed }) => ({ src, name, text, changed })),
  source: () => serialize(true),
  instance: () => {
    const inst = state.doc && defaultInstance();
    return inst ? pretty(inst.firstElementChild) : null;
  },
  binds: () => [...state.doc.querySelectorAll('fx-model > fx-bind')].map(b => b.outerHTML.replace(/ data-fs="n\d+"/g, '')),
};

/** ?debug=dnd: shows the last drag events on screen, in the studio and in the page, to see where a drag stops */
if (new URLSearchParams(location.search).get('debug') === 'dnd') {
  const hud = document.createElement('pre');
  hud.id = 'dndHud';
  hud.style.cssText = 'position:fixed;left:.5rem;bottom:.5rem;z-index:99;margin:0;padding:.4rem .6rem;background:#000d;color:#9f9;font:11px/1.35 monospace;max-width:46vw;pointer-events:none;white-space:pre-wrap';
  document.body.append(hud);
  const lines = [];
  let last = '';
  const show = (where, e) => {
    const target = e.target?.nodeType === 1 ? e.target.localName + (e.target.id ? `#${e.target.id}` : '') : String(e.target?.nodeName);
    const line = `${where} ${e.type} ${target} dragging=${dragging ? dragging.type : '-'}${e.defaultPrevented ? ' prevented' : ''}${e.dataTransfer ? ` effect=${e.dataTransfer.dropEffect}` : ''}`;
    if (e.type === 'dragover' && line === last) return;
    last = line;
    lines.push(line);
    hud.textContent = lines.slice(-9).join('\n');
  };
  const types = ['dragstart', 'dragenter', 'dragover', 'drop', 'dragend'];
  // after the handlers of the studio ran (bubbling), so "prevented" tells whether the drag was accepted
  for (const t of types) document.addEventListener(t, e => setTimeout(() => show('studio', e)), true);
  window.__studioDndAttach = d => {
    for (const t of types) d.addEventListener(t, e => setTimeout(() => show('page  ', e)), true);
  };
  window.__studioDndAttach(frame.contentDocument);
}
