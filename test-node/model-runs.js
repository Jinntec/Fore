// How long the property tests search. A failure prints the seed and the smallest counterexample. To
// search further than the build does:
//   FC_RUNS=20000 FC_SEED=random npm run test:model
export const runs = Number(process.env.FC_RUNS ?? 300);
export const seed =
  process.env.FC_SEED === 'random' ? undefined : Number(process.env.FC_SEED ?? 20261204);
