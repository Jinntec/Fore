# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Fore** (`@jinntec/fore`) is a declarative UI framework built on HTML5 Web Components, implementing XForms 2.0 concepts for model-driven form and app development. Behavior is defined entirely by Web Components — no JavaScript required. XPath 3.1 is used as binding language across data models. Extensible with custom functions and controls.

Fore is optimized for:

* complex forms
* data-driven applications
* editing of XML and JSON structures
* long-term preservation
* fast development cycle

## References
    - [Fore documentation](https://jinntec.github.io/fore-docs/tags/version-1.0.0/) — official element/attribute reference
    - [Fore demos](https://jinntec.github.io/Fore/doc/demos.html) - curated demos  

## Commands

```bash
npm start                    # Dev server on port 8090 (Vite)
npm run build                # Production bundles → dist/fore.js and dist/fore-dev.js
npm test                     # Run unit tests once (Vitest in headless Chrome)
npm run test:watch           # Watch mode
npm run coverage             # Unit test line coverage (CI: -- --check against coverage-baseline.json)
npm run coverage:all         # Unit + Cypress coverage; -- --update-baseline records the numbers
npm run lint                 # ESLint + Prettier check
npm run format               # Auto-fix ESLint + Prettier
npm run lint:types           # TypeScript type checking via JSDoc
npm run docs                 # Generate Web Component Analyzer docs
npx cypress run              # Run Cypress e2e tests - requires npm start first
```

## Testing

* Unit tests run with Vitest in browser mode (`vitest.config.js`, needs an installed Chrome) and are under the `test/` directory. Each file runs in its own page: import every component it uses (usually `../index.js`).
* e2e tests are using cypress and are under 'cypress/e2e' directory and usually load one of the demo files from 'demo' directory.

**Running a single test file**: `npm test -- test/<file>.test.js` (any part of the path filters the files; `-t <name>` filters by test name). For a single E2E spec: `npx cypress run --spec cypress/e2e/<spec>.cy.ts` (requires `npm start` first).

## Architecture

### Update Cycle (XForms pattern)
Every data change triggers: **Rebuild → Recalculate → Revalidate → Refresh**. This is the central mechanism in `fx-fore.js` and `fx-model.js`.

### Data Model
- **Primary**: XML with XPath 3.1 / XQuery 3.1 (via `fontoxpath`)
- **Alternative**: JSON with JSON Lenses (`src/json/`)
- Both can coexist in one application

### Dependency Tracking
`DepGraph` + `DependencyNotifyingDomFacade` record which XPath expressions read which data nodes. On change, only affected ModelItems and UI controls are updated.

### Entry Point
`index.js` — imports and registers all Web Components with `customElements.define`.

## Key Conventions

- All source is plain ES6+ JavaScript with JSDoc; there is no TypeScript source (type checking runs against JSDoc annotations).
- The `dev` branch is for active development; `master` is for releases.
- Tests live in `test/` and follow the pattern `<feature>.test.js`.
- Demos live in `demo/` and serve as living documentation.