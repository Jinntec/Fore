/**
 * A copy of a variable scope, including what `fx-var` records on it to tell shadowing from a second
 * declaration.
 */
function copyScope(scope) {
  const copy = new Map(scope);
  if (scope.__inheritedNames) copy.__inheritedNames = scope.__inheritedNames;
  if (scope.__locallyDeclared) copy.__locallyDeclared = new Set(scope.__locallyDeclared);
  return copy;
}

/**
 * Hands the Fore elements below `root` the variables they can see. Scoping is lexical: an `fx-var` is
 * visible to its following siblings and their descendants. Variables of the `fx-model` are visible
 * to everything that follows the model, too.
 *
 * @param {Element} root
 * @param {Map} scope the variables visible at the start of `root`'s content; those declared by its
 *   children are added to it
 * @param {(element: Element) => boolean} [isOwnScope] true for elements that register their content
 *   themselves
 */
export function registerVariables(root, scope, isOwnScope = () => false) {
  for (const child of root.children) {
    if (child.nodeName === 'FX-VAR' && 'setInScopeVariables' in child) {
      child.setInScopeVariables(scope); // adds itself
    } else {
      if ('setInScopeVariables' in child) child.setInScopeVariables(copyScope(scope));
      if (!isOwnScope(child)) {
        registerVariables(
          child,
          child.nodeName === 'FX-MODEL' ? scope : copyScope(scope),
          isOwnScope,
        );
      }
    }
  }
}
