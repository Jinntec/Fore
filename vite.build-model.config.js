import { defineConfig } from 'vite';

// The model without a page (`createModel()`, see src/model/): `@jinntec/fore/model`.
// Plain ES module for bundlers and Node. `fontoxpath` is inlined, as in fore.js: it is a CommonJS
// package whose named exports Node's ESM loader does not see.
export default defineConfig({
  publicDir: false,
  build: {
    lib: {
      entry: './src/model/index.js',
      formats: ['es'],
      fileName: 'fore-model',
    },
    outDir: 'dist',
    emptyOutDir: false,
    minify: false,
    target: 'es2020',
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'fore-model.js',
      },
    },
  },
});
