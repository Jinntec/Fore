import { parseScript } from 'fontoxpath';

/**
 * Answers whether every variable an XPath expression refers to is bound by the expression itself
 * (`let`, `for`, `some`/`every`, parameters of an inline function). Such a variable is no input from
 * outside: what the expression yields still follows from the data it reads.
 *
 * Decided on the syntax tree, with XPath's scoping: in `(for $x in 1 return $x) + $x` the second
 * `$x` comes from outside. Whatever this does not know - an expression that does not parse, another
 * binding construct - counts as referring to outside variables.
 */

const results = new Map();
let parserDocument;

const elements = node => [...node.childNodes].filter(child => child.nodeType === 1);
const child = (node, name) => elements(node).find(c => c.localName === name);
const variableName = node => `${node.getAttribute('xqx:prefix') ?? ''}:${node.textContent}`;

/**
 * @param {Element} node a node of the syntax tree
 * @param {Set<string>} bound the variables in scope
 * @returns {boolean} whether all variable references below `node` are in scope
 */
function isClosed(node, bound) {
  switch (node.localName) {
    case 'varRef':
      return bound.has(variableName(child(node, 'name')));

    case 'flworExpr': {
      // each binding is in scope for what follows it, its own expression not included
      const scope = new Set(bound);
      return elements(node).every(clause => {
        if (clause.localName !== 'letClause' && clause.localName !== 'forClause') {
          return isClosed(clause, scope);
        }
        return elements(clause).every(item => {
          const source = child(item, 'letExpr') ?? child(item, 'forExpr');
          if (!source || !isClosed(source, scope)) return false;
          const variable = child(item, 'typedVariableBinding');
          if (variable) scope.add(variableName(child(variable, 'varName')));
          const position = child(item, 'positionalVariableBinding');
          if (position) scope.add(variableName(position));
          return true;
        });
      });
    }

    case 'quantifiedExpr': {
      const scope = new Set(bound);
      return elements(node).every(part => {
        if (part.localName !== 'quantifiedExprInClause') return isClosed(part, scope);
        if (!isClosed(child(part, 'sourceExpr'), scope)) return false;
        scope.add(variableName(child(child(part, 'typedVariableBinding'), 'varName')));
        return true;
      });
    }

    case 'inlineFunctionExpr': {
      const scope = new Set(bound);
      const parameters = child(node, 'paramList');
      if (parameters) {
        elements(parameters).forEach(p => scope.add(variableName(child(p, 'varName'))));
      }
      return isClosed(child(node, 'functionBody'), scope);
    }

    default:
      return elements(node).every(c => isClosed(c, bound));
  }
}

/**
 * @param {string} expr an XPath 3.1 expression
 * @returns {boolean}
 */
export function usesOnlyOwnVariables(expr) {
  let result = results.get(expr);
  if (result === undefined) {
    try {
      if (!parserDocument) parserDocument = document.implementation.createDocument(null, 'parser');
      result = isClosed(parseScript(expr, {}, parserDocument), new Set());
    } catch (_e) {
      result = false;
    }
    results.set(expr, result);
  }
  return result;
}
