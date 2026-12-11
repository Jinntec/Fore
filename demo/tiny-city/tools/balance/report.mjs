/** prints a search result as a compact table */
export function table(result) {
  const rows = result.families
    .sort((a, b) => (a.fastest?.victoryDay ?? 99) - (b.fastest?.victoryDay ?? 99) || (b.fastest?.minTreasury ?? -1e9) - (a.fastest?.minTreasury ?? -1e9))
    .map(f => {
      const s = f.fastest, t = f.safest;
      const pick = r => (r ? `${r.label} → day ${r.victoryDay}, min €${r.minTreasury}, pop ${r.population}, hap ${r.happiness}, holds ${r.hold.holds}/10` : '—');
      return `${f.family.padEnd(28)} viable ${String(f.viable).padStart(4)} of ${String(f.wins).padStart(4)} wins / ${String(f.tried).padEnd(5)} fastest: ${pick(s)}\n${''.padEnd(28)} safest:  ${pick(t)}`;
    });
  const u = result.usage;
  const share = n => (u.total ? Math.round((100 * n) / u.total) + '%' : '-');
  rows.push(`near-optimal recipes (viable, day <= ${u.bestDay + 1}, min >= 100): ${u.total}; use shops ${share(u.shop)}, factories ${share(u.factory)}, parks ${share(u.park)}`);
  return rows.join('\n');
}
