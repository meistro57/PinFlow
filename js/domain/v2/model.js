// Shared read-only helpers for v2 machine projects.

export function switchListV2(m) {
  return m.parts.flatMap((p) => {
    if (p.type === 'flipper') return [{ id: `${p.id}_flipper`, number: p.switch, tags: `${p.side}_flipper` }];
    if (p.type === 'plunger') return [{ id: `${p.id}_lane`, number: p.switch }];
    if (p.type === 'trough') return Array.isArray(p.switches) ? p.switches.map((number, i) => ({ id: `${p.id}_${i + 1}`, number })) : [];
    if (p.type === 'slingshot') return [{ id: `${p.id}_switch`, number: p.switch }];
    if (p.type === 'target' || p.type === 'rollover') return [{ id: p.id, number: p.switch, tags: 'playfield_active' }];
    return [{ id: p.id, number: p.switch, tags: p.tag }];
  });
}
