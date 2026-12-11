# Tiny City sprites (development only)

`build-sprites.mjs` generates **`../../assets/tiles.svg`**, the only graphic file of the page, and
`contact-sheet.svg` (all sprites in a grid, for a quick look). The page loads `assets/tiles.svg` and nothing
from this directory.

```
node demo/tiny-city/tools/sprites/build-sprites.mjs
```

All artwork is original, drawn from basic shapes for this demo, and CC0.

## How the page uses them

`tiles.svg` holds one `<symbol viewBox>` per sprite. The page draws one with

```html
<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><use href="assets/tiles.svg#house"></use></svg>
```

- **The catalogue names the graphic**: `<building type="house" sprite="house" ...>`. There is no CSS rule per
  building type; a new building needs a symbol and a `sprite` attribute.
- **Connected roads**: a building with `connects="true"` has sixteen graphics, `road-0` to `road-15`. The page
  appends the mask of its road neighbours (north 1, east 2, south 4, west 8), computed in the tile template from the
  derived `stats/road-tiles` key list.
- Names: `grass house shop factory park solar water`, tool icons `demolish inspect`, `road-0 … road-15`.

## Sprite approaches that were compared (Phase 5)

| Approach | Result |
|---|---|
| One PNG/SVG sheet as a CSS background, positioned with custom properties | Works, but neighbouring cells bleed into a tile at fractional tile sizes (the map scales), and every graphic needs a computed position. Rejected. |
| One CSS rule per type (Phases 1–4) | No catalogue-driven graphics; 8 files; no road variants. Replaced. |
| **External `<use href="assets/tiles.svg#name">`** | One file, crisp at any size, no bleed, the name is a plain catalogue attribute. The unevaluated template (`#{…}`) requests the same file as the evaluated one, so it does not hit the early-fetch problem of `<img src="{…}">` (FORE-ISSUES #12). **Chosen.** |
