// Virtual bench: a pure, deterministic model of one player's game.
// act(machine, state, action) returns the next state; time comes in with the action, so
// replaying the same actions always gives the same history. MPF stays the real rules
// engine: test/scenarios is played through both, and only what is there is known to match.

export function newBench(m) {
  return { phase: 'attract', ball: 0, score: 0,
    events: [{ at: 0, text: `Bench reset. Closed switches: ${m.initialState.activeSwitches.join(', ') || 'none'}` }] };
}

/** action: { do: 'start' | 'plunge' | 'drain' | 'hit', part?, at } (at = milliseconds) */
export function act(m, s, a) {
  const next = (change, text) => ({ ...s, ...change, events: [...s.events, { at: a.at ?? 0, text }] });
  switch (a.do) {
    case 'start':
      if (s.phase !== 'attract') return next({}, 'Start ignored: the bench plays one player');
      return next({ phase: 'lane', ball: 1, score: 0 }, 'Game started, ball 1 in the lane');
    case 'plunge':
      if (s.phase !== 'lane') return next({}, 'Plunge ignored: no ball in the lane');
      return next({ phase: 'play' }, `Ball ${s.ball} in play`);
    case 'hit': {
      if (s.phase !== 'play') return next({}, `${a.part} ignored: no ball in play`);
      const add = m.rules.filter((r) => r.when === a.part).reduce((n, r) => n + r.addScore, 0);
      return next({ score: s.score + add }, `${a.part} hit, +${add} = ${s.score + add}`);
    }
    case 'drain':
      if (s.phase !== 'play') return next({}, 'Drain ignored: no ball in play');
      if (s.ball >= m.game.ballsPerGame) return next({ phase: 'attract' }, `Ball ${s.ball} drained, game over at ${s.score}`);
      return next({ phase: 'lane', ball: s.ball + 1 }, `Ball ${s.ball} drained, ball ${s.ball + 1} in the lane`);
    default:
      throw new Error(`Unknown bench action "${a.do}"`);
  }
}
