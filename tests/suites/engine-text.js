// engine-text.js - js/engine/text.js: plain English card text generated from the card trees (templates in js/dev/node-catalog.js
// TEXT, structural nodes in text.js). Agreed 2026-12-06: plain English, too complex math falls back to a short formula in brackets.
Tests.add('engine-text', () => {
  const { check, eq } = Tests.ctx;
  const C = NodeCatalog;
  const ex = (n, o) => EngineText.expr(n, o);
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    v = n => ['value', n],
    foeS = ['summons', 'foe', 'board', 'all'],
    myS = ['summons', 'me', 'board', 'all'],
    tgt = (n, need) => ['target', 'me', foeS, v(n), need || 'required'];
  const card = (frame, o) => Object.assign(C.setFrame(C.emptyCard(), frame), { id: 't', name: 'Test' }, o);
  const sp = (kind, effect, o) => Object.assign(C.newSpell(kind), { effect }, o);

  eq('text: every catalog node has a text (template or text.js)', EngineText.missing(), []);

  // noObjects (owner 2026-12-15, Tearlaments Sulliek)
  eq(
    'text: a spellsOf map to nothing = loses all its spells',
    ex(['addMap', tgt(1), 'spellsOf', ['noObjects'], 'leaves']),
    'Target foe summon loses all its spells until it leaves the board'
  );

  // modes (owner 2026-12-17 playtest, Kitkallos: both modes read "1:", their always-true condition)
  eq(
    'text: modes: an always-offered mode shows only what it does; a conditional one says when',
    ex([
      'choose',
      'me',
      ['mode', v(1), ['draw', me, v(1)]],
      ['mode', ['greaterThan', ['life', me], v(5)], ['draw', me, v(2)]],
      ['draw', me, v(3)],
    ]),
    'Choose one — draw 1 card • if your life is greater than 5: draw 2 cards • draw 3 cards'
  );
  // players: "you" as the subject of an action = an order
  eq('text: you draw = order', ex(['draw', me, v(1)]), 'Draw 1 card');
  eq('text: foe draws, plural noun', ex(['draw', foe, v(5)]), 'Your foe draws 5 cards');
  eq('text: turn player', ex(['gainLife', ['player', 'active'], v(2)]), 'The turn player gains 2 life');
  eq(
    'text: shuffle your / their deck',
    [ex(['shuffle', me]), ex(['shuffle', foe])],
    ['Shuffle your deck', 'Your foe shuffles their deck']
  );

  // sets and targets
  eq('text: 1 required target', ex(['dealDamage', tgt(1), v(3), 'normal']), 'Deal 3 damage to target foe summon');
  eq(
    'text: up to n targets',
    ex(['dealDamage', tgt(2, 'optional'), v(3), 'normal']),
    'Deal 3 damage to up to 2 target foe summons'
  );
  eq(
    'text: foe chooses the target',
    ex(['move', ['target', 'foe', myS, v(1), 'required'], 'hand']),
    "Return target summon you control (chosen by your foe) to its owner's hand"
  );
  eq(
    'text: a plain set = each',
    ex(['dealDamage', foeS, v(1), 'nonLethal']),
    'Deal 1 non-lethal damage to each foe summon'
  );
  eq('text: cards in a pile', ex(['move', ['cards', me, 'gy'], 'exile']), 'Exile each card in your GY');
  eq(
    'text: summons on the board to the deck (a bounce, owner 2026-12-13)',
    ex(['move', ['summons', 'foe', 'board', 'main'], 'deckTop']),
    "Put each foe main summon on top of its owner's deck"
  );
  eq(
    'text: pick',
    ex(['move', ['pick', 'foe', ['cards', foe, 'hand'], v(1)], 'gy']),
    "Put 1 card in your foe's hand of your foe's choice into its owner's GY"
  );
  eq('text: default summon zone', ex(['SummonUnit', null, 'main']), 'Summon this unit in an empty front zone');
  eq(
    'text: summon in a zone set, as support',
    ex(['SummonUnit', ['zones', 'foe', 'front', 'empty'], 'support']),
    "Summon this unit as a support summon in an empty front zone on your foe's side"
  );
  eq(
    'text: Lesser Summon by name from the pool',
    ex(['SummonLesserUnit', 'wolf', null], { pool: [{ id: 'wolf', name: 'Wolf' }] }),
    'Summon a Lesser Wolf in an empty front zone'
  );
  eq(
    'text: Lesser Summon without a pool shows the id',
    ex(['SummonLesserEnchantment', 'fog', null]),
    'Summon a Lesser fog in an empty back zone'
  );
  eq(
    'text: filter with it',
    ex(['count', ['filter', foeS, ['greaterThan', ['power', ['it']], v(2)]]]),
    'the number of foe summons where its power is greater than 2'
  );
  eq('text: stack objects', ex(['cancelAttack', ['stackObjects', 'attack']]), 'Cancel each attack on the stack');

  // agreement in passives
  eq('text: plural subject', ex(['buff', myS, 'power', v(1)]), 'Summons you control get +1 power');
  eq(
    'text: single subject, self on a summon',
    ex(['buff', ['self'], 'hp', v(-2)], { self: 'summon' }),
    'This summon gets -2 HP'
  );
  eq('text: disabled spells', ex(['disableSpells', foeS, 'trigger']), 'The trigger spells of foe summons do nothing');

  // numbers: a non-literal amount goes in brackets; nested math too
  eq(
    'text: amount from math',
    ex(['dealDamage', foeS, ['add', ['power', ['it']], v(2)], 'normal']),
    'Deal (its power + 2) damage to each foe summon'
  );
  eq('text: nested math brackets', ex(['multiply', ['add', v(1), v(2)], v(3)]), '(1 + 2) × 3');
  eq('text: count as an amount', ex(['draw', me, ['count', foeS]]), 'Draw (the number of foe summons) cards');
  eq('text: total power of a set', ex(['power', myS]), 'the total power of summons you control');
  eq(
    'text: and of conditions',
    ex(['and', ['lessThan', ['life', me], v(10)], ['isIn', ['self'], 'gy']], { self: 'card' }),
    'your life is less than 10 and this card is in a GY'
  );

  // flow
  eq('text: Then', ex(['Then', ['payLife', me, v(3)], ['draw', me, v(2)]]), 'Pay 3 life. Then draw 2 cards');
  eq('text: Combine', ex(['Combine', ['draw', me, v(1)], ['draw', foe, v(1)]]), 'Draw 1 card. Your foe draws 1 card');
  eq(
    'text: if / otherwise',
    ex(['if', ['lessThan', ['life', me], v(10)], ['gainLife', me, v(3)], ['draw', me, v(1)]]),
    'If your life is less than 10, gain 3 life. Otherwise, draw 1 card'
  );
  eq(
    'text: all with it',
    ex(['all', foeS, ['dealDamage', ['it'], ['power', ['it']], 'normal']]),
    'For each foe summon: deal (its power) damage to it'
  );
  eq('text: repeat', ex(['repeat', v(3), ['draw', me, v(1)]]), 'Repeat 3 times: draw 1 card');
  eq(
    'text: force in a Then',
    ex(['Then', ['payLife', me, v(1)], ['force', ['draw', me, v(1)]]]),
    'Pay 1 life. Then, in any case, draw 1 card'
  );
  eq('text: a note prints nothing', ex(['Then', ['note', 'designer only'], ['draw', me, v(1)]]), 'Draw 1 card');
  eq(
    'text: addMap with prev',
    ex(['addMap', foeS, 'power', ['multiply', ['prev'], v(2)], 'passingResolved']),
    'Until end of turn, the power of each foe summon becomes the previous value × 2'
  );
  eq('text: map', ex(['map', 'add', 'subtract', ['gainLife', me, v(3)]]), 'Gain 3 life (with add read as subtract)');

  // params, fallback and capsules: the card prints the fallback branch, a capsule the passed value
  const bolt = card('spell', {
    id: 'bolt',
    name: 'Bolt',
    defaultSpell: sp('default', [['dealDamage', ['fallback', ['param', 'target'], me], v(3), 'normal']], {
      params: [{ name: 'target', value: null }],
    }),
  });
  eq('text: fallback on its own card', EngineText.card(bolt).spells[0].text, 'Deal 3 damage to you.');
  eq(
    'text: capsule prints the passed value',
    ex(['capsule', 'bolt', ['arg', 'target', tgt(1)]], { pool: [bolt] }),
    'Deal 3 damage to target foe summon'
  );
  eq('text: capsule with no pool', ex(['capsule', 'bolt']), 'Cast the spell of "bolt"');
  const loop = card('spell', { id: 'loop', name: 'Loop', defaultSpell: sp('default', [['capsule', 'loop']]) });
  check(
    'text: a capsule cycle stops',
    /Cast the spell of "Loop"/.test(EngineText.card(loop, { pool: [loop] }).text),
    EngineText.card(loop, { pool: [loop] }).text
  );

  // whole cards
  const drum = card('summonEnchantment', {
    name: 'War Drum',
    types: ['Instrument'],
    spellHp: 1,
    summonHp: 3,
    passive: [sp('passive', [['buff', myS, 'power', v(1)]], { in: ['board'] })],
  });
  eq(
    'text: War Drum',
    EngineText.card(drum).text,
    'War Drum\nSummon Enchantment — Instrument · Spell HP 1 · HP 3\nSummon the described enchantment.\nPassive: Summons you control get +1 power.'
  );
  const shark = card('spell', {
    name: 'Shark',
    spellHp: 1,
    defaultSpell: sp('default', [['Then', ['dealDamage', tgt(1), v(3), 'normal'], ['draw', me, v(1)]]], {
      speed: 'Quick',
      cost: [['draw', foe, v(5)]],
    }),
  });
  eq(
    'text: speed, cost; effect',
    EngineText.card(shark).spells[0].text,
    'Quick. Your foe draws 5 cards; deal 3 damage to target foe summon. Then draw 1 card.'
  );
  const cond = card('spell', {
    defaultSpell: sp('default', [['draw', me, v(2)]], {
      cond: ['lessThan', ['life', me], v(10)],
      cost: [['payLife', me, v(3)]],
    }),
  });
  eq(
    'text: Condition: Cost; Effect',
    EngineText.card(cond).spells[0].text,
    'If your life is less than 10: pay 3 life; draw 2 cards.'
  );
  const wolf = card('summonUnit', {
    name: 'Wolf',
    summonPower: 2,
    summonHp: 2,
    trigger: [
      sp('trigger', [['draw', me, v(1)]], {
        when: ['onDies', ['self']],
        may: true,
        hp: 2,
        in: ['board'],
      }),
    ],
    activate: [
      sp('activate', [['gainLife', me, v(1)]], {
        speed: 'Fast',
        hp: 1,
        oncePerTurn: true,
        cost: [['payLife', me, v(1)]],
        in: ['gy'],
      }),
    ],
  });
  const wt = EngineText.card(wolf);
  eq('text: unit stats line', wt.typeLine, 'Summon Unit · Spell HP 0 · Power 2 · HP 2');
  eq(
    'text: trigger with may',
    wt.spells.find(s => s.kind === 'trigger').text,
    'Trigger, HP 2: When this card dies, you may draw 1 card.'
  );
  eq(
    'text: activate head (Fast, once, where)',
    wt.spells.find(s => s.kind === 'activate').text,
    'Activate, HP 1, once per turn, in the GY: Fast. Pay 1 life; gain 1 life.'
  );
  const mayFoe = card('summonUnit', {
    trigger: [sp('trigger', [['draw', foe, v(1)]], { when: ['onDies', ['self']], may: true, in: ['board'] })],
  });
  eq(
    'text: may with another subject',
    EngineText.spell(mayFoe.trigger[0], mayFoe).text,
    'Trigger, HP 1: When this card dies, you may: your foe draws 1 card.'
  );
  const trig = card('summonUnit', {
    trigger: [
      sp('trigger', [['dealDamage', ['eventObj', 'subject'], ['eventAmount'], 'normal']], {
        when: ['onDamaged', foeS, 'combat'],
        in: ['board'],
        may: false,
      }),
    ],
  });
  eq(
    'text: event object and amount',
    trig.trigger.map(s => EngineText.spell(s, trig).text),
    ['Trigger, HP 1: When one of the foe summons is dealt combat damage, deal that amount damage to that summon.']
  );
  // a target parameter is written in full once; value steps of Then read as "If .."
  const once = sp('default', [
    ['Then', ['count', ['param', 'x']], ['move', ['param', 'x'], 'exile'], ['gainLife', me, v(1)]],
  ]);
  once.params = [{ name: 'x', value: ['target', 'me', ['summons', 'foe', 'board', 'main'], v(1), 'required'] }];
  eq(
    'text: a target parameter in full once, then "that summon"; a value step = If',
    EngineText.spell(once, card('spell')).text,
    'If target foe main summon is still legal, exile that summon. Then gain 1 life.'
  );
  eq('text: turn events', ex(['onTurnStart', foe]), "At the start of your foe's turn");
  eq(
    'text: replacement',
    ex(['replacement', ['onDies', ['self']], ['move', ['self'], 'exile']], { self: 'summon' }),
    'If this summon would die, instead exile this summon'
  );
  const fusion = card('extraDeckUnit', {
    name: 'Fusion',
    summonPower: 5,
    summonHp: 5,
    defaultSpell: sp('default', [['SummonUnit', null, 'main']]),
    summonRule: Object.assign(C.newSpell('rule'), {
      condition: ['greaterThan', ['history', me, 'draws', 'game'], v(7)],
      materials: [{ name: 'a', where: ['and', ['isSummon', ['param', 'a']], ['isIn', ['param', 'a'], 'gy']] }],
    }),
  });
  const ft = EngineText.card(fusion);
  eq(
    'text: summon rule',
    ft.spells[1].text,
    'Summon rule: If the number of cards drawn by you this game is greater than 7. Material "a": it is a Summon and it is in a GY.'
  );

  // every random fuzz card prints clean text
  let bad = null,
    n = 0;
  for (let seed = 1; seed <= 25 && !bad; seed++) {
    const p = Fuzz.pool(Fuzz.rng(seed), 12);
    for (const c of p.source) {
      let t;
      try {
        t = EngineText.card(c, { pool: p.source }).text;
      } catch (e) {
        bad = 'seed ' + seed + ' ' + c.id + ' throws ' + e.message;
        break;
      }
      n++;
      if (/undefined|null|NaN|object Object|\{|\[|\.\.\./.test(t)) {
        bad = 'seed ' + seed + ' ' + c.id + ': ' + t;
        break;
      }
    }
  }
  check('text: every fuzz card prints clean text (' + n + ' cards)', !bad && n > 100, bad);
});
