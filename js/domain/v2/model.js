// Shared read-only helpers for v2 machine projects.

export const SCORING_TYPES = ['bumper', 'slingshot', 'target', 'rollover'];

export function isScoringType(type) {
  return SCORING_TYPES.includes(type);
}

export function scoringSwitchId(part) {
  if (!part || typeof part !== 'object') return null;
  if (part.type === 'slingshot') return `${part.id}_switch`;
  if (part.type === 'plunger') return `${part.id}_lane`;
  if (part.type === 'flipper') return `${part.id}_flipper`;
  return part.id;
}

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
