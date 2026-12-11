// The model must not know the page: this pins what src/model/ may import.
import { readdirSync, readFileSync } from 'node:fs';

// each of these runs without a page itself
const OUTSIDE = [
  'fontoxpath',
  '../dep_graph.js',
  '../DependencyNotifyingDomFacade.js',
  '../functions/format-number.js',
  '../json/JSONNode.js',
  '../xpath-path.js',
];
const modules = readdirSync(new URL('../src/model/', import.meta.url));

it.each(modules)('src/model/%s imports nothing from the page', name => {
  const source = readFileSync(new URL(`../src/model/${name}`, import.meta.url), 'utf8');
  const imports = [...source.matchAll(/^(?:import|export)\b[^;]*?from\s+'([^']+)'/gms)].map(
    m => m[1],
  );
  const foreign = imports.filter(path => !path.startsWith('./') && !OUTSIDE.includes(path));
  expect(foreign).toEqual([]);
  const code = source.replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');
  expect(code).not.toMatch(/\b(document|window|customElements|HTMLElement)\./);
});
