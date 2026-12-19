// avatar-kit.js - test helpers for the avatar turn (owner 2026-12-19: the old turn is deleted; every game has two avatars).
// Kit.hero(): a plain test character ("kit_hero", never in the card pool): Value spell = gain 1 AP (like the old turn's point),
// Combat spell = Slow, 1 AP: an attack counter on each summoned unit you control until end of turn (like the old combat), Passing
// spell = end your turn; its Combat rules: attack at Slow speed. Kit.pool(cards) adds it to a test pool, Kit.cfg(..) the game options
// (both players the test hero, no race, player 1 first, no strike back unless asked, no rule draw unless asked). Kit.settle,
// Kit.toMain, Kit.combat, Kit.endTurn and Kit.toTurn drive a game. Card suites use the real avatars (Prisoner, Village Maiden).
const Kit = (function () {
  const C = NodeCatalog;
  const me = ['player', 'me'],
    num = x => ['value', x];
  const HERO = 'kit_hero';
  function hero(id, o) {
    o = o || {};
    const role = (kind, r, effect, more) =>
      Object.assign(
        C.newSpell(kind, 'character'),
        { name: r[0].toUpperCase() + r.slice(1) + ' spell', role: r, effect, hp: 0 },
        more
      );
    const c = Object.assign(C.setFrame(C.emptyCard(), 'character'), { id: id || HERO, name: o.name || 'Test Hero' });
    return Object.assign(c, {
      life: o.life != null ? o.life : 20,
      race: { distance: 0, speed: 1, acceleration: 0 },
      trigger: [
        role('trigger', 'value', o.value || [['gainAP', me, num(1)]], { when: ['onTurnStart', me], may: false }),
      ],
      activate: [
        role(
          'activate',
          'combat',
          o.combat || [
            [
              'addCounter',
              ['filter', ['summons', 'me', 'board', 'main'], ['isUnit', ['it']]],
              ['string', 'attack'],
              num(1),
              'passingResolved',
            ],
          ],
          { speed: 'Slow', cost: o.combatCost || [['spendAP', me, num(1)]] }
        ),
        role('activate', 'passing', o.passing || [['endTurn', me]], { speed: 'Slow' }),
      ],
      passive: [
        Object.assign(C.newSpell('passive', 'character'), {
          name: 'Combat rules',
          effect: [['passiveMap', ['players', 'me'], 'attackSpeed', ['string', o.speed || 'slow']]],
        }),
      ],
    });
  }
  const pool = (cards, heroes) => cards.concat(heroes || [hero()]);
  const cfg = extra =>
    Object.assign({ avatars: [HERO, HERO], noRace: true, first: 0, noStrikeBack: true }, extra || {});
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  // answers questions (the picker's ids, else "yes", else the first options) and passes until the stack is empty and no window
  // is open; the state after
  function settle(st, pick) {
    Turn.flow(st);
    for (let i = 0; i < 200 && (st.choice || st.stack.length || st.turn.window) && !st.result; i++) {
      if (st.choice) {
        const c = st.choice,
          o = c.options,
          mine = pick && pick(c);
        go(st, c.player, 'answer', {
          ids: mine || (o.includes('yes') ? ['yes'] : o.slice(0, Math.max(c.min || 0, 1))),
        });
      } else go(st, st.turn.priority, 'pass');
    }
    return st;
  }
  const toMain = (st, pick) => settle(st, pick); // the Value spell resolves (and the stack-emptied window closes)
  // the player's Combat spell (activate 0), resolved; null or the refusal
  function combat(st, p, pick) {
    const r = go(st, p, 'activate', { obj: 'player', i: 0 });
    if (!r) settle(st, pick);
    return r;
  }
  // the turn player's Passing spell (activate 1): the turn ends, the next player's Value spell resolves
  function endTurn(st, p, pick) {
    const r = go(st, p == null ? st.turn.player : p, 'activate', { obj: 'player', i: 1 });
    if (!r) settle(st, pick);
    return r;
  }
  // ends turns until it is p's main phase (at most 6)
  function toTurn(st, p, pick) {
    settle(st, pick);
    for (let i = 0; i < 6 && st.turn.player !== p && !st.result; i++) endTurn(st, st.turn.player, pick);
    return st;
  }
  return { HERO, hero, pool, cfg, settle, toMain, combat, endTurn, toTurn };
})();
