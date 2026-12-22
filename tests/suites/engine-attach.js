// engine-attach.js - spells granted by passives (passiveMap on spellsOf, spellsOfKind) and the cards made with them (owner
// 2026-12-22): Vigorous Champion, Machine Replica, Blood Axe, played through commands. "Attached" = a support beneath a main summon.
Tests.add('engine-attach', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    me = ['player', 'me'],
    self = ['self'];
  const CH = '94_vigorous_champion',
    RE = '95_machine_replica',
    AX = '96_blood_axe';
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (kind, frame, more) => Object.assign(C.newSpell(kind, frame), more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['gainLife', me, num(0)]];
  const unit = (id, more) => card(id, 'summonUnit', Object.assign({ summonPower: 1, summonHp: 5 }, more));
  // +2 power to its controller's main units; a copy on another unit counts again
  const banner = unit('banner', {
    passive: [
      spell('passive', 'summonUnit', { name: 'Rally', effect: [['buff', self, 'power', num(2)]], in: ['board'] }),
    ],
  });
  const buzzer = unit('buzzer', {
    activate: [
      spell('activate', 'summonUnit', {
        name: 'Buzz',
        speed: 'Fast',
        hp: 0,
        in: ['board'],
        oncePerTurn: true,
        effect: [['gainLife', me, ['power', self]]],
      }),
    ],
    trigger: [
      spell('trigger', 'summonUnit', {
        name: 'Last Buzz',
        hp: 0,
        may: false,
        in: ['board'],
        when: ['onDies', self],
        effect: [['gainLife', me, num(7)]],
      }),
    ],
    passive: [spell('passive', 'summonUnit', { name: 'Hum', effect: [['buff', self, 'hp', num(1)]], in: ['board'] })],
  });
  // two units whose passives each take the other's passives away: no stable answer, must not hang
  const nope = unit('nope', {
    passive: [
      spell('passive', 'summonUnit', {
        name: 'Nope',
        in: ['board'],
        effect: [
          [
            'passiveMap',
            ['except', ['summons', 'any', 'board', 'main'], self],
            'spellsOf',
            ['except', ['prev'], ['spellsOfKind', ['summons', 'any', 'board', 'main'], 'passive']],
          ],
        ],
      }),
    ],
  });
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, unit('pup'), banner, buzzer, nope])));
  eq('attach: every card loads', pool.errors, []);
  eq(
    'attach: no card has a Card Builder problem',
    [CH, RE, AX].flatMap(id => C.validateCard(EngineCards.get(id))),
    []
  );
  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Object.assign({ stops: [none, none] }, Kit.cfg()));
    for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.settle(st);
    run(st, ['gainAP', me, num(4)]);
    return st;
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0, choose: (w, o, k) => o.slice(0, k) });
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const cast = (st, id, pick) => {
    const c = Board.addCard(st, id, 0, 'hand'),
      r = go(st, 0, 'cast', { card: c });
    if (r && r !== 'choice') return r;
    Kit.settle(st, pick);
    return c;
  };
  const hit = (st, id, n, flags) => {
    run(st, ['dealDamage', ['$v', [id]], num(n), flags || 'normal'], 1);
    Damage.check(st);
  };
  const stat = (st, id) => ['power', 'hp', 'maxHp'].map(f => run(st, [f, ['$v', [id]]]));
  const names = (st, id, k) => Stats.spellsOf(st, st.objs[id], k).map(e => e.sp.name);
  const at = (st, id) => {
    const pl = st.objs[id].place;
    return pl.at === 'board' ? pl.zone + ' ' + pl.role : pl.at;
  };
  const counters = (st, id) => run(st, ['counters', ['$v', [id]], ['string', '+1/+1']]);

  // ======== Vigorous Champion (2/5): damage becomes +1/+1 counters
  let st = game();
  const ap = Turn.ap(st, 0),
    ch = cast(st, CH);
  eq('Champion: 1 AP, summoned as a main unit', [at(st, ch).split(' ')[1], ap - Turn.ap(st, 0)], ['main', 1]);
  hit(st, ch, 3);
  eq('Champion: the damage is there until the trigger resolves', stat(st, ch), [2, 2, 5]);
  Kit.settle(st);
  eq('Champion: 3 damage = 3 +1/+1 counters, no damage left', [counters(st, ch), stat(st, ch)], [3, [5, 8, 8]]);
  hit(st, ch, 2);
  hit(st, ch, 1);
  Kit.settle(st);
  eq(
    'Champion: two hits before the triggers resolve: each point counts once',
    [counters(st, ch), stat(st, ch)],
    [6, [8, 11, 11]]
  );
  hit(st, ch, 0);
  Kit.settle(st);
  eq('Champion: 0 damage gives nothing', counters(st, ch), 6);
  // lethal damage kills it first (deaths are checked before a trigger resolves); it is then attached to a unit you control
  const pup = put(st, 'pup', 0, 'z0f4'),
    pup2 = put(st, 'banner', 0, 'z0f3'),
    foePup = put(st, 'pup', 1, 'z1f1');
  let asked = null;
  hit(st, ch, 50);
  eq('Champion: lethal damage kills it', at(st, ch), 'gy');
  Kit.settle(st, c => {
    if (!c.options.includes(pup)) return null;
    asked = c.options.slice().sort();
    return [pup];
  });
  eq(
    'Champion: died as a main unit: attached to a unit you control (only yours are offered)',
    [at(st, ch), asked],
    ['z0f4 support', [pup, pup2].sort()]
  );
  eq('Champion: attached: that summon has Vigor, and only Vigor', names(st, pup, 'trigger'), ['Vigor']);
  hit(st, pup, 2);
  hit(st, foePup, 2);
  Kit.settle(st);
  eq(
    'Champion: the summon it is attached to turns damage into counters; another one does not',
    [
      [counters(st, pup), stat(st, pup)],
      [counters(st, foePup), stat(st, foePup)],
    ],
    [
      [2, [3, 7, 7]],
      [0, [1, 3, 5]],
    ]
  );
  // the view: the client reads the spells of a changed summon from the state
  const seen = EngineView.see(st, 1),
    vs = JSON.stringify(seen);
  check(
    'Champion: the foe sees the granted trigger on the summon',
    vs.includes('Vigor') && vs.includes('Its spells were changed')
  );
  // the main dies: the attached Champion goes to the GY as a support, its Pass On does not trigger
  hit(st, pup, 50);
  put(st, 'pup', 0, 'z0f1');
  Kit.settle(st);
  eq('Champion: a support that dies is not attached again', [at(st, pup), at(st, ch)], ['gy', 'gy']);
  // no unit left to attach to
  st = game();
  const lone = put(st, CH, 0, 'z0f2');
  hit(st, lone, 50);
  Kit.settle(st);
  eq('Champion: no unit you control: it stays in the GY', at(st, lone), 'gy');

  // ======== Blood Axe: Quick, 0 AP, attached to a unit; +3/+3 and the passives of every other unit on the board
  st = game();
  const a = put(st, 'pup', 0, 'z0f0'),
    b = put(st, 'buzzer', 0, 'z0f1');
  put(st, 'banner', 1, 'z1f3');
  run(st, ['spendAP', me, num(Turn.ap(st, 0))]);
  const zones = [];
  const axe = cast(st, AX, c => {
    if (c.options.includes('z0f0')) zones.push(...c.options);
    return c.options.includes('z0f0') ? ['z0f0'] : null;
  });
  eq('Axe: 0 AP; attached to a unit you control', [at(st, axe), zones], ['z0f0 support', ['z0f0', 'z0f1']]);
  eq('Axe: the unit has the passives of the other units, the foe’s too', names(st, a, 'passive').sort(), [
    'Hum',
    'Rally',
  ]);
  eq('Axe: +3/+3, Hum +1 HP and Rally +2 power work on it', stat(st, a), [6, 9, 9]);
  eq('Axe: the other units keep only their own', [stat(st, b), names(st, a, 'trigger')], [[1, 6, 6], []]);
  const late = put(st, 'banner', 0, 'z0f3');
  eq('Axe: one spell counts once, whoever else has it', stat(st, a), [6, 9, 9]);
  run(st, ['move', ['$v', [late, st.zones.z1f3.main]], 'gy']);
  eq('Axe: the passives are lost when their units leave', [stat(st, a), names(st, a, 'passive')], [[4, 9, 9], ['Hum']]);
  put(st, 'banner', 1, 'z1f0');
  eq('Axe: a unit summoned after the Axe counts too', stat(st, a), [6, 9, 9]);
  hit(st, a, 7);
  run(st, ['move', ['$v', [axe]], 'hand']);
  Damage.check(st);
  eq('Axe: when it leaves, the bonus goes: 7 damage on 5 HP kills', [at(st, a), at(st, axe)], ['gy', 'hand']);
  // as written it has no condition: cast with no unit you control, it does nothing and goes to the GY (like any failed summon)
  st = game();
  put(st, 'pup', 1, 'z1f1');
  eq('Axe: no unit you control: it goes to the GY', at(st, cast(st, AX)), 'gy');
  // two Axes read each other's units
  st = game();
  const x = put(st, 'banner', 0, 'z0f0'),
    y = put(st, 'buzzer', 1, 'z1f0');
  put(st, AX, 0, 'z0f0', 'support');
  put(st, AX, 1, 'z1f0', 'support');
  eq(
    'two Axes: each unit has both passives once',
    [stat(st, x), stat(st, y)],
    [
      [6, 9, 9],
      [6, 9, 9],
    ]
  );
  // newest wins: an infection after the Axe wipes what it granted; an Axe after the infection grants again
  const rabies = put(st, '32_avatar_of_rabies', 1, 'z1f4');
  Engine.run(['dealDamage', ['$v', [x]], num(0), 'normal'], { state: st, controller: 1, self: rabies });
  check('infected after the Axe: the granted passives are gone', !names(st, x, 'passive').includes('Hum'));
  run(st, ['move', ['summonsIn', ['$v', ['z0f0']], 'support'], 'gy']);
  put(st, AX, 0, 'z0f0', 'support');
  check('an Axe attached after the infection grants them again', names(st, x, 'passive').includes('Hum'));

  // ======== Machine Replica: up to 3 unit cards from your GY beneath it; it has their activates and triggers
  st = game();
  const g = ['buzzer', CH, 'pup', 'banner'].map(id => Board.addCard(st, id, 0, 'gy'));
  Board.addCard(st, 'filler', 0, 'gy');
  Board.addCard(st, 'buzzer', 1, 'gy');
  let q = null;
  const re = cast(st, RE, c => {
    if (!c.options.includes(g[0])) return null;
    q = [c.options.slice().sort(), c.min || 0, c.n || c.max];
    return [g[0], g[1]];
  });
  eq('Replica: offers the unit cards in your GY, up to 3', q, [g.slice().sort(), 0, 3]);
  const z = st.objs[re].place.zone;
  eq(
    'Replica: they are attached to it',
    [at(st, g[0]), at(st, g[1]), at(st, g[2])],
    [z + ' support', z + ' support', 'gy']
  );
  eq(
    'Replica: it has their activates and triggers, not their passives',
    [names(st, re, 'activate'), names(st, re, 'trigger').sort(), names(st, re, 'passive')],
    [['Buzz'], ['Assemble', 'Last Buzz', 'Pass On', 'Vigor'], ['Replicate']]
  );
  const life = Damage.lifeOf ? Damage.lifeOf(st, 0) : run(st, ['life', me]);
  eq(
    'Replica: it can use the activate',
    EngineView.actions(st, 0).filter(c => c.t === 'activate' && c.obj === re).length,
    1
  );
  eq('Replica: activated', go(st, 0, 'activate', { obj: re, i: 0 }), null);
  Kit.settle(st);
  eq('Replica: the spell is its own: it reads its own power', run(st, ['life', me]) - life, 2);
  eq('Replica: once per turn counts for it', go(st, 0, 'activate', { obj: re, i: 0 }), 'once');
  hit(st, re, 1);
  Kit.settle(st);
  eq('Replica: Vigor once, though Champion’s passive grants it too', counters(st, re), 1);
  put(st, 'pup', 0, z === 'z0f4' ? 'z0f3' : 'z0f4');
  hit(st, re, 50);
  Kit.settle(st);
  eq(
    'Replica: dying it still has what was attached: Last Buzz, and Pass On attaches it',
    [run(st, ['life', me]) - life, st.objs[re].place.role, at(st, g[0])],
    [9, 'support', 'gy']
  );
  // none chosen / an empty GY
  st = game();
  const bare = cast(st, RE);
  eq('Replica: an empty GY: just the unit', [st.objs[bare].place.role, names(st, bare, 'activate')], ['main', []]);

  // ======== passives that undo each other: an answer, always the same one, no hang
  const undo = () => {
    const s = game(),
      ids = [put(s, 'nope', 0, 'z0f0'), put(s, 'nope', 1, 'z1f0')];
    return ids.map(i => names(s, i, 'passive').length);
  };
  eq('passives that take each other away: the same answer every time', undo(), undo());

  // ======== the words
  const text = id => EngineText.card(pool.cards[id], { pool: Object.values(pool.cards) }).text;
  check('text: a granting passive is worded as a gain', / gains the trigger spell "Vigor" of /.test(text(CH)));
  check('text: Replica', / gains the activate spells of /.test(text(RE)) && /the trigger spells of /.test(text(RE)));
});
