// engine-cards.js - the old cards rebuilt on the new engine (card engine v2, Docs/CARD_REVIEW.md). Each card is a v2 card (the Card
// Builder's export shape, Docs/CARD_DATA.md "Card data file"); EngineCards.all() returns fresh copies ready for EngineLoader.load.
// Only cards whose nodes are built are here; the rest wait in CARD_REVIEW.md ("Built") with what they need.
const EngineCards = (function () {
  const n = x => ['value', x];
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    self = ['self'],
    it = ['it'];
  const spell = (kind, o) =>
    Object.assign(
      {
        name: '',
        kind,
        speed: kind === 'activate' ? 'Slow' : undefined,
        hp: 1,
        cond: null,
        cost: [],
        params: [],
        effect: [],
      },
      kind === 'activate' ? { oncePerTurn: false } : { when: null, may: false },
      o
    );
  const act = o => spell('activate', Object.assign({ on: 'summon', in: ['board'] }, o));
  const trig = o => spell('trigger', Object.assign({ on: 'summon', in: ['board'] }, o));
  const pas = o => Object.assign({ name: '', kind: 'passive', effect: [], on: 'summon', in: ['board'] }, o);
  const dflt = (speed, effect, more) =>
    Object.assign({ kind: 'default', speed, cond: null, cost: [], params: [], effect }, more);
  // a card: frame + printed fields + spells (missing fields come from NodeCatalog.emptyCard via importCard)
  const card = (frame, id, name, o) => Object.assign({ v: 2, frame, id, name }, o);
  // spellHp = the card's stack HP. The old summon cards had none: each got a fixed random 0-3 (owner 2026-12-06)
  const unit = (id, name, spellHp, power, hp, o) =>
    card(
      'summonUnit',
      id,
      name,
      Object.assign(
        { spellHp, summonPower: power, summonHp: hp, defaultSpell: dflt('Slow', [['SummonUnit', null, 'main']]) },
        o
      )
    );
  const ench = (id, name, spellHp, hp, o) =>
    card(
      'summonEnchantment',
      id,
      name,
      Object.assign({ spellHp, summonHp: hp, defaultSpell: dflt('Slow', [['SummonEnchantment', null, 'main']]) }, o)
    );
  // an extra deck unit: condition + what each material is (the fusion card does the rest)
  const extra = (id, name, spellHp, power, hp, condition, materials, o) =>
    card(
      'extraDeckUnit',
      id,
      name,
      Object.assign(
        {
          spellHp,
          summonPower: power,
          summonHp: hp,
          defaultSpell: dflt('Slow', [['SummonUnit', null, 'main']]),
          summonRule: { kind: 'rule', condition, materials },
        },
        o
      )
    );
  const sp = (id, name, speed, hp, effect, more) =>
    card('spell', id, name, { spellHp: hp, defaultSpell: dflt(speed, effect, more) });
  // The Vine: 4 times, the closest zone not holding it or a Vine: its main to the GY, a Vine there
  const vines = ['filter', ['summons', 'any', 'board', 'main'], ['sameText', ['name', it], ['string', 'Vine']]];
  const vineGrow = [
    'repeat',
    n(4),
    [
      'all',
      [
        'pick',
        'me',
        ['closestZone', self, ['except', ['zones', 'any', 'any', 'any'], ['zoneOf', ['union', self, vines]]]],
        n(1),
      ],
      ['Combine', ['move', ['summonsIn', it, 'main'], 'gy'], ['SummonLesserUnit', 'vinetoken', it]],
    ],
  ];
  // King Eye's clouds: each of your zones but its own
  const clouds = ['except', ['zones', 'me', 'any', 'any'], ['zoneOf', self]];
  // your main summons in a column with a foe attack on the stack (Shieldguard)
  const underAttack = [
    'filter',
    ['summons', 'me', 'board', 'main'],
    [
      'count',
      [
        'filter',
        ['stackObjects', 'attack'],
        ['and', ['equal', ['controller', it], foe], ['equal', ['column', it], ['column', ['outer']]]],
      ],
    ],
  ];
  // fusions (owner 2026-12-10): the extra deck card is a target (revealed), its materials are picked at resolution among "from"
  const fusable = from => [
    {
      name: 'fu',
      value: ['target', 'me', ['filter', ['cards', me, 'extra'], ['extraDeckRule', it, from]], n(1), 'required'],
    },
  ];
  const fu = ['param', 'fu'],
    pay = (from, to) => ['move', ['materials', 'me', fu, from], to],
    fusion = (from, to) =>
      dflt('Quick', [['Then', pay(from, to), ['castFree', fu, 'both']]], { params: fusable(from) });
  const myDeck = ['cards', me, 'deck'],
    deadSummons = ['summons', 'me', 'gy', 'all'],
    handBoardDeck = ['union', ['cards', me, 'hand'], ['summons', 'me', 'board', 'all'], myDeck];
  // a material that is a unit: a unit summon, or a Summon Unit card (hand, deck)
  const mat = x => ['param', x],
    unitMat = x => ['or', ['isUnit', mat(x)], ['isFrame', mat(x), 'summonUnit']];
  // the top card of the foe's deck (L4: The Librarian)
  const foeDeck = ['cards', foe, 'deck'],
    foeTop = ['nth', foeDeck, ['count', foeDeck]];
  // Widow Maker: target two adjacent foe main summons; the foe picks one of them: to the GY
  const foeMains = ['summons', 'foe', 'board', 'main'],
    nextTo = x => ['intersect', ['adjacent', x], foeMains],
    widowPair = {
      params: [
        { name: 'x', value: ['target', 'me', ['filter', foeMains, ['count', nextTo(it)]], n(1), 'required'] },
        { name: 'y', value: ['target', 'me', nextTo(['param', 'x']), n(1), 'required'] },
      ],
      effect: [['move', ['pick', 'foe', ['union', ['param', 'x'], ['param', 'y']], n(1)], 'gy']],
    },
    // foe main summons on the foe's side with another one next to them there (same row, or the other row of the column)
    foeSide = ['zones', 'foe', 'any', 'any'],
    crowded = [
      'filter',
      ['intersect', foeMains, ['summonsIn', foeSide, 'main']],
      ['count', ['intersect', ['summonsIn', ['intersect', ['adjacent', ['zoneOf', it]], foeSide], 'main'], foeMains]],
    ];
  // the stack object right below this one (Bolt)
  const under = ['nth', ['stackObjects', 'any'], ['subtract', ['stackPos', self], n(1)]];
  const sameColumn = (x, y) => ['equal', ['column', x], ['column', y]];
  // at least k foe units (Creeping Parasite's modes)
  const foeUnits = k => [
    'greaterThan',
    ['count', ['filter', ['summons', 'foe', 'board', 'main'], ['isUnit', it]]],
    n(k - 1),
  ];
  // the Summon Unit / Enchantment cards of a set
  const summonCards = from => [
    'filter',
    from,
    ['or', ['isFrame', it, 'summonUnit'], ['isFrame', it, 'summonEnchantment']],
  ];
  // the summons of a set in this summon's column or an adjacent one (War Drum, Drummer)
  const near = from => [
    'filter',
    from,
    [
      'and',
      ['greaterThan', ['column', it], ['subtract', ['column', self], n(2)]],
      ['lessThan', ['column', it], ['add', ['column', self], n(2)]],
    ],
  ];

  const CARDS = [
    // Heal: Quick. Gain 3 life.
    sp('heal', 'Heal', 'Quick', 3, [['gainLife', me, n(3)]]),
    // Zap: Quick, spell HP 0. Deal 1 damage to the foe.
    sp('zap', 'Zap', 'Quick', 0, [['dealDamage', foe, n(1), 'normal']]),
    // Archer 3/2: Slow, front row: pay 1 life; deal 2 damage to the foe
    unit('archer', 'Archer', 0, 3, 2, {
      activate: [
        act({
          name: 'Volley',
          hp: 1,
          cond: ['equal', ['row', self], n(0)],
          cost: [['payLife', me, n(1)]],
          effect: [['dealDamage', foe, n(2), 'normal']],
        }),
      ],
    }),
    // Throwing Bandages: Quick. Remove 7 damage from target main summon (supports have no HP)
    sp('bandages', 'Throwing Bandages', 'Quick', 10, [
      ['removeDamage', ['target', 'me', ['summons', 'any', 'board', 'main'], n(1), 'required'], n(7)],
    ]),
    // Charm (enchantment, HP 5): Slow: exile your oldest GY card; draw 1
    ench('charm', 'Charm', 1, 5, {
      activate: [
        act({
          name: 'Recall',
          hp: 1,
          cost: [['move', ['nth', ['cards', me, 'gy'], n(1)], 'exile']],
          effect: [['draw', me, n(1)]],
        }),
      ],
    }),
    // Bolt: Quick, only with something below it on the stack: deal 3 damage to the stack object right below it
    sp('bolt', 'Bolt', 'Quick', 2, [['hitStack', under, n(3)]], { cond: ['greaterThan', ['stackPos', self], n(1)] }),
    // Red Hummingbird 2/1: enters: draw 1; this or a foe summon attacks: you may shift this; from the GY (the summon), Fast: exile it; gain 3
    unit('hummingbird', 'Red Hummingbird', 0, 2, 1, {
      trigger: [
        trig({ name: 'Arrive', when: ['onEnter', self], effect: [['draw', me, n(1)]] }),
        trig({
          name: 'Flit',
          when: ['onAttack', ['union', self, ['summons', 'foe', 'board', 'main']]],
          may: true,
          effect: [['shift', self, null]],
        }),
      ],
      activate: [
        act({
          name: 'Feather Balm',
          speed: 'Fast',
          hp: 1,
          cost: [['move', self, 'exile']],
          effect: [['gainLife', me, n(3)]],
          in: ['gy'],
        }),
      ],
    }),
    // Black Hawk 1/0: at the start of your combat: double this summon's power 5 times (until end of turn)
    unit('blackhawk', 'Black Hawk', 2, 1, 0, {
      trigger: [
        trig({
          name: 'Dive',
          when: ['onCombatStart', me],
          effect: [['repeat', n(5), ['addMap', self, 'power', ['multiply', ['prev'], n(2)], 'endOfTurn']]],
        }),
      ],
    }),
    // Shield Army 0/10: enters (not a Lesser copy): make 2 Lesser copies of it (P4: the old Duplicate 2)
    unit('shieldarmy', 'Shield Army', 2, 0, 10, {
      trigger: [
        trig({
          name: 'Muster',
          when: ['onEnter', self],
          cond: ['not', ['isLesser', self]],
          effect: [['repeat', n(2), ['SummonLesserUnit', 'shieldarmy', null]]],
        }),
      ],
    }),
    // Superbolt: Slow. Deal 20 damage to any target (a main summon or a player)
    sp('superbolt', 'Superbolt', 'Slow', 3, [
      [
        'dealDamage',
        ['target', 'me', ['union', ['summons', 'any', 'board', 'main'], ['players', 'any']], n(1), 'required'],
        n(20),
        'normal',
      ],
    ]),
    // GrainFall: Slow. Target player mills 10
    sp('grainfall', 'GrainFall', 'Slow', 2, [['mill', ['target', 'me', ['players', 'any'], n(1), 'required'], n(10)]]),
    // Quick Intuition: Quick. Draw until 7 in hand; up to 1 target main summon or stack object takes no damage until end of turn.
    // From the GY (the card), Fast, while a foe attack is on the stack: exile it; cancel that attack
    card('spell', 'intuition', 'Quick Intuition', {
      spellHp: 4,
      defaultSpell: dflt('Quick', [
        ['draw', me, ['subtract', n(7), ['count', ['cards', me, 'hand']]]],
        [
          'addMap',
          ['target', 'me', ['union', ['summons', 'any', 'board', 'main'], ['stackObjects', 'any']], n(1), 'optional'],
          'damageTo',
          n(0),
          'endOfTurn',
        ],
      ]),
      activate: [
        act({
          name: 'Foresight',
          speed: 'Fast',
          hp: 1,
          on: 'card',
          in: ['gy'],
          cost: [['move', self, 'exile']],
          effect: [
            [
              'cancelAttack',
              [
                'target',
                'me',
                ['filter', ['stackObjects', 'attack'], ['equal', ['controller', it], foe]],
                n(1),
                'required',
              ],
            ],
          ],
        }),
      ],
    }),
    // Bolt Master 2/3: enters: put a Superbolt from your deck into your hand
    unit('boltmaster', 'Bolt Master', 3, 2, 3, {
      trigger: [
        trig({
          name: 'Call the bolt',
          when: ['onEnter', self],
          effect: [
            [
              'move',
              [
                'pick',
                'me',
                ['filter', ['cards', me, 'deck'], ['sameText', ['name', it], ['string', 'Superbolt']]],
                n(1),
              ],
              'hand',
            ],
          ],
        }),
      ],
    }),
    // Scout 1/1: Fast, a foe unit faces this: put this summon into the GY; deal 3 damage to the foe units in its column. The column is
    // read when put on the stack (fix): the cost has moved Scout away by resolution; a unit that moved away dodges
    unit('scout', 'Scout', 2, 1, 1, {
      activate: [
        act({
          name: 'Ambush',
          speed: 'Fast',
          hp: 0,
          cond: [
            'count',
            ['filter', ['summons', 'foe', 'board', 'main'], ['and', ['isUnit', it], sameColumn(it, self)]],
          ],
          cost: [['move', self, 'gy']],
          effect: [
            [
              'dealDamage',
              [
                'filter',
                ['summons', 'foe', 'board', 'main'],
                ['and', ['isUnit', it], ['equal', ['column', it], ['fix', ['column', self]]]],
              ],
              n(3),
              'normal',
            ],
          ],
        }),
      ],
    }),
    // Infinity Wall: Quick. Target a full column (its 4 zones hold a main summon): exile every summon in it; the column is unusable
    // for the rest of the game; return this card to your hand
    card('spell', 'infinitywall', 'Infinity Wall', {
      spellHp: 6,
      defaultSpell: dflt(
        'Quick',
        [
          [
            'if',
            ['count', ['param', 'col']],
            [
              'Then',
              ['move', ['filter', ['summons', 'any', 'board', 'all'], sameColumn(it, ['param', 'col'])], 'exile'],
              [
                'addMap',
                ['filter', ['zones', 'any', 'any', 'any'], sameColumn(it, ['param', 'col'])],
                'zoneUsable',
                n(0),
                'never',
              ],
              ['move', self, 'hand'],
            ],
            null,
          ],
        ],
        {
          params: [
            {
              name: 'col',
              value: [
                'target',
                'me',
                [
                  'filter',
                  ['zones', 'me', 'front', 'any'],
                  [
                    'equal',
                    ['count', ['filter', ['zones', 'any', 'any', 'occupied'], sameColumn(it, ['outer'])]],
                    n(4),
                  ],
                ],
                n(1),
                'required',
              ],
            },
          ],
        }
      ),
    }),
    // Ward (enchantment, HP 4): Fast, if you lost life (damage or paid life): put this summon into the GY; gain 3 life
    ench('ward', 'Ward', 2, 4, {
      activate: [
        act({
          name: 'Restore',
          speed: 'Fast',
          hp: 2,
          cond: ['or', ['hasWrapper', me, 'damage'], ['hasWrapper', me, 'paid']],
          cost: [['move', self, 'gy']],
          effect: [['gainLife', me, n(3)]],
        }),
      ],
    }),
    // War Drum (enchantment, HP 0): foe summons in its column and the adjacent ones get -1/-1. Summons it, a Drummer (Lesser), then
    // you may spend 1 action point: a unit summon from your GY returns to the board and attacks (owner P2: paid in the effect)
    ench('wardrum', 'War Drum', 2, 0, {
      defaultSpell: dflt('Slow', [
        ['SummonEnchantment', null, 'main'],
        ['SummonLesserUnit', 'drummer', null],
        [
          'Then',
          ['sayYes', me],
          ['spendAP', me, n(1)],
          [
            'all',
            ['pick', 'me', ['filter', ['summons', 'me', 'gy', 'all'], ['isUnit', it]], n(1)],
            ['Then', ['move', it, 'board'], ['attack', it]],
          ],
        ],
      ]),
      passive: [
        pas({
          name: 'Beat',
          effect: [
            ['buff', near(['summons', 'foe', 'board', 'main']), 'power', n(-1)],
            ['buff', near(['summons', 'foe', 'board', 'main']), 'hp', n(-1)],
          ],
        }),
      ],
    }),
    // Drummer (Lesser, 3/3): summons you control in its column and the adjacent ones get +1/+1
    card('summonUnit', 'drummer', 'Drummer', {
      token: true,
      summonPower: 3,
      summonHp: 3,
      defaultSpell: dflt('Slow', [['SummonUnit', null, 'main']]),
      passive: [
        pas({
          name: 'Rhythm',
          effect: [
            ['buff', near(['summons', 'me', 'board', 'main']), 'power', n(1)],
            ['buff', near(['summons', 'me', 'board', 'main']), 'hp', n(1)],
          ],
        }),
      ],
    }),
    // Heaven and Sun (enchantment, HP 5): enters (stack HP 7): exile 5 cards of your deck (your choice), a counter named after each
    // on this summon. At the start of your turn: your foe picks one of those exiled cards (a counter with its name): it goes to
    // your hand, its counter is removed. A counter removed = lost track; a card gone from exile = nothing
    ench('heavensun', 'Heaven and Sun', 3, 5, {
      trigger: [
        trig({
          name: 'Dawn',
          hp: 7,
          when: ['onEnter', self],
          effect: [
            [
              'all',
              ['pick', 'me', ['cards', me, 'deck'], n(5)],
              ['Combine', ['move', it, 'exile'], ['addCounter', self, ['name', it], n(1)]],
            ],
          ],
        }),
        trig({
          name: 'Noon',
          when: ['onTurnStart', me],
          effect: [
            [
              'all',
              ['pick', 'foe', ['filter', ['cards', me, 'exile'], ['counters', self, ['name', it]]], n(1)],
              ['Combine', ['move', it, 'hand'], ['removeCounter', self, ['name', it], n(1)]],
            ],
          ],
        }),
      ],
    }),
    // Creeping Parasite 0/0: enters: choose one mode, unlocked by how many foe units there are (k+ = at least k):
    // 0+ a card of your choice from the foe's hand to their GY; 1+ 4 damage to any target; 2+ take control of target foe unit;
    // 3+ cast a card from your hand for free (its condition ignored); 4+ draw one per foe unit; 5+ every summon to the GY
    unit('parasite', 'Creeping Parasite', 0, 0, 0, {
      trigger: [
        trig({
          name: 'Infest',
          when: ['onEnter', self],
          effect: [
            [
              'choose',
              'me',
              ['mode', foeUnits(0), ['move', ['pick', 'me', ['cards', foe, 'hand'], n(1)], 'gy']],
              [
                'mode',
                foeUnits(1),
                [
                  'dealDamage',
                  [
                    'target',
                    'me',
                    ['union', ['summons', 'any', 'board', 'main'], ['players', 'any']],
                    n(1),
                    'required',
                  ],
                  n(4),
                  'normal',
                ],
              ],
              [
                'mode',
                foeUnits(2),
                [
                  'gainControl',
                  ['target', 'me', ['filter', ['summons', 'foe', 'board', 'main'], ['isUnit', it]], n(1), 'required'],
                  me,
                  'leaves',
                ],
              ],
              ['mode', foeUnits(3), ['castFree', ['pick', 'me', ['cards', me, 'hand'], n(1)], 'cond']],
              [
                'mode',
                foeUnits(4),
                ['draw', me, ['count', ['filter', ['summons', 'foe', 'board', 'main'], ['isUnit', it]]]],
              ],
              ['mode', foeUnits(5), ['move', ['summons', 'any', 'board', 'all'], 'gy']],
            ],
          ],
        }),
      ],
    }),
    // Ambush of the Night: Slow, spell HP 0. You draw 2, return 2 GY cards to hand, cast 2 summon cards from your hand for free.
    // Then your foe returns 2 GY cards to hand, casts 2 summon cards from their GY for free, draws 2 ("up to 2" = 2 when there are)
    sp('ambush', 'Ambush of the Night', 'Slow', 0, [
      ['draw', me, n(2)],
      ['move', ['pick', 'me', ['cards', me, 'gy'], n(2)], 'hand'],
      ['castFree', ['pick', 'me', summonCards(['cards', me, 'hand']), n(2)], 'both'],
      ['move', ['pick', 'foe', ['cards', foe, 'gy'], n(2)], 'hand'],
      ['castFree', ['pick', 'foe', summonCards(['cards', foe, 'gy']), n(2)], 'both'],
      ['draw', foe, n(2)],
    ]),
    // Double Summon: Slow. Pay 3 life; cast 2 summon cards from your hand for free
    sp(
      'doublesummon',
      'Double Summon',
      'Slow',
      1,
      [['castFree', ['pick', 'me', summonCards(['cards', me, 'hand']), n(2)], 'both']],
      {
        cost: [['payLife', me, n(3)]],
      }
    ),
    // Deep Sea Shark 6/4. Enters: you may pay 3 life: your foe's next combat button does nothing but end this (a map on their
    // enterCombat that removes itself: the action point is spent, no combat; owner 2026-12-06). After your first combat ends: you
    // may have your foe draw 5 (cost): enter a second combat now
    unit('shark', 'Deep Sea Shark', 2, 6, 4, {
      trigger: [
        trig({
          name: 'Dread of the Deep',
          when: ['onEnter', self],
          may: true,
          cost: [['payLife', me, n(3)]],
          effect: [['addMap', foe, 'enterCombat', ['unmap'], 'never']],
        }),
        trig({
          name: 'Feeding Frenzy',
          when: ['onCombatEnd', me],
          may: true,
          cond: ['equal', ['combats', me], n(1)],
          cost: [['draw', foe, n(5)]],
          effect: [['enterCombat', me]],
        }),
      ],
    }),
    // Vanguard 2/3. Fast: spend an attack counter on this (the game's counters, owner 2026-12-06), target a main summon: 3
    // temporary non-lethal damage to it
    unit('vanguard', 'Vanguard', 1, 2, 3, {
      activate: [
        act({
          name: 'Spearpoint',
          speed: 'Fast',
          cost: [['removeCounter', self, ['string', 'attack'], n(1)]],
          effect: [
            [
              'dealDamage',
              ['target', 'me', ['summons', 'any', 'board', 'main'], n(1), 'required'],
              n(3),
              'temporaryNonLethal',
            ],
          ],
        }),
      ],
    }),
    // The Vine 1/1 + Vine (Lesser, 1/1). Enters, and at the start of your turn: 4 times: pick the closest zone (any row, either
    // side) not holding this or a Vine; the main summon there goes to the GY (its supports die with it); a Vine in that zone
    // (a named zone takes any row and the foe's side: owner 2026-12-06)
    unit('vine', 'The Vine', 1, 1, 1, {
      trigger: [
        trig({ name: 'Overgrow', when: ['onEnter', self], effect: [vineGrow] }),
        trig({ name: 'Creep', when: ['onTurnStart', me], effect: [vineGrow] }),
      ],
    }),
    card('summonUnit', 'vinetoken', 'Vine', {
      token: true,
      summonPower: 1,
      summonHp: 1,
      defaultSpell: dflt('Slow', [['SummonUnit', null, 'main']]),
    }),
    // King Eye 6/10. Passive: a cloud covers each of your other zones: only you see those zones and the summons in them; your foe
    // targeting there picks a cloud, and the effect passes to what lies underneath (resolveTarget; nothing legal = fizzles)
    unit('kingeye', 'King Eye', 3, 6, 10, {
      passive: [
        pas({
          name: 'Black Clouds',
          effect: [['passiveMap', ['union', clouds, ['summonsIn', clouds, 'all']], 'visibleTo', ['players', 'me']]],
        }),
      ],
    }),
    // Underworld Fusion: Quick. Target an extra deck card whose summon rule is met with the summons in your GY: exile its materials,
    // cast it free. Undo Fusion (GY, Fast): exile this; target extra deck card in your GY returns to the extra deck
    card('spell', 'underworldfusion', 'Underworld Fusion', {
      spellHp: 10,
      defaultSpell: fusion(deadSummons, 'exile'),
      activate: [
        act({
          name: 'Undo Fusion',
          speed: 'Fast',
          on: 'card',
          in: ['gy'],
          cost: [['move', self, 'exile']],
          effect: [
            [
              'move',
              ['target', 'me', ['filter', ['cards', me, 'gy'], ['isFrame', it, 'extraDeckUnit']], n(1), 'required'],
              'extra',
            ],
          ],
        }),
      ],
    }),
    // Depth Sea Fusion: Quick. The same from your hand, board and deck, the materials go to the GY. Recover (deck or GY, Fast): spend
    // an action point; this card to your hand
    card('spell', 'depthfusion', 'Depth Sea Fusion', {
      spellHp: 7,
      defaultSpell: fusion(handBoardDeck, 'gy'),
      activate: [
        act({
          name: 'Recover',
          speed: 'Fast',
          on: 'card',
          in: ['deck', 'gy'],
          cost: [['spendAP', me, n(1)]],
          effect: [['move', self, 'hand']],
        }),
      ],
    }),
    // Biology Cultivator 4/9: enters: target an extra deck card whose summon rule is met with your deck: its materials to your hand
    unit('cultivator', 'Biology Cultivator', 0, 4, 9, {
      trigger: [
        trig({ name: 'Cultivate', when: ['onEnter', self], params: fusable(myDeck), effect: [pay(myDeck, 'hand')] }),
      ],
    }),
    // Avatar of Rabies 3/7 (owner 2026-12-10). Prowl: any summon attacks: you may shift this. Bite Back: combat damage to this: 1
    // damage to another main summon. Infect (a passive, instant): whatever it deals damage to (0 counts, never a player) loses
    // every spell it had and has Avatar's, Infect included, until it leaves the board; spells it gains later still work
    unit('avatar', 'Avatar of Rabies', 0, 3, 7, {
      trigger: [
        trig({
          name: 'Prowl',
          when: ['onAttack', ['summons', 'any', 'board', 'main']],
          may: true,
          effect: [['shift', self, null]],
        }),
        trig({
          name: 'Bite Back',
          when: ['onDamaged', self, 'combat'],
          effect: [
            [
              'dealDamage',
              ['target', 'me', ['except', ['summons', 'any', 'board', 'main'], self], n(1), 'required'],
              n(1),
              'normal',
            ],
          ],
        }),
      ],
      passive: [
        pas({
          name: 'Infect',
          effect: [
            [
              'passiveMap',
              self,
              'dealtDamage',
              [
                'Combine',
                ['prev'],
                [
                  'addMap',
                  ['except', ['callArg', 2], ['players', 'any']],
                  'spellsOf',
                  ['printedSpells', 'avatar'],
                  'leaves',
                ],
              ],
            ],
          ],
        }),
      ],
    }),
    // Shieldguard 5/15 (owner 2026-12-09/10). Swap In (the card, from hand): Fast, target your main summon in a column with a foe
    // attack on the stack: summoned on top of it, the card goes to the GY. Cover: when this leaves, the summon it covered becomes
    // the main instead of dying. Retaliate (a trigger): an attack deals it damage: its power (the last one if it died) to the attacker
    unit('shieldguard', 'Shieldguard', 3, 5, 15, {
      activate: [
        act({
          name: 'Swap In',
          speed: 'Fast',
          on: 'card',
          in: ['hand'],
          params: [{ name: 'mine', value: ['target', 'me', underAttack, n(1), 'required'] }],
          effect: [
            [
              'Then',
              ['isIn', self, 'hand'],
              ['count', ['param', 'mine']],
              ['SummonUnit', ['zoneOf', ['param', 'mine']], 'top'],
              ['move', self, 'gy'],
            ],
          ],
        }),
      ],
      trigger: [
        trig({
          name: 'Retaliate',
          when: ['onDamaged', self, 'attack'],
          effect: [['dealDamage', ['eventObj', 'source'], ['lastPower', self], 'normal']],
        }),
      ],
      passive: [
        pas({
          name: 'Cover',
          effect: [['passiveMap', self, 'mainLeft', ['fallback', ['rise', ['covered', self]], ['prev']]]],
        }),
      ],
    }),
    // ---- extra deck units
    // Widow Maker 6/7 (owner 2026-12-10). Condition: any player lost life this game (paid life too). Materials: two units with the
    // same printed power or HP. Enters / attacks: target two adjacent foe main summons: your foe puts one of them into the GY.
    // A foe summon enters next to another one on the foe's side: target unit you control makes an extra attack
    extra(
      'widowmaker',
      'Widow Maker',
      3,
      6,
      7,
      ['greaterThan', ['history', ['players', 'any'], 'lifeLost', 'game'], n(0)],
      [
        { name: 'a', where: unitMat('a') },
        {
          name: 'b',
          where: [
            'and',
            unitMat('b'),
            [
              'or',
              ['equal', ['printedPower', mat('b')], ['printedPower', mat('a')]],
              ['equal', ['printedHp', mat('b')], ['printedHp', mat('a')]],
            ],
          ],
        },
      ],
      {
        trigger: [
          trig(Object.assign({ name: 'Kiss', when: ['onEnter', self] }, widowPair)),
          trig(Object.assign({ name: 'Bite', when: ['onAttack', self] }, widowPair)),
          trig({
            name: 'Web',
            hp: 0,
            when: ['onEnter', crowded],
            effect: [
              [
                'attack',
                ['target', 'me', ['filter', ['summons', 'me', 'board', 'main'], ['isUnit', it]], n(1), 'required'],
              ],
            ],
          }),
        ],
      }
    ),
    // L4: The Librarian 10/10 (owner 2026-12-10). Condition: each player drew 8 or more cards this game (not the opening hand).
    // Materials: a unit and an enchantment. Enters, if Heaven and Sun was a material: look at the top 3 cards of the foe's deck, put
    // them back in any order. Enters: declare a card name, look at the foe's top card: if it has that name you may cast it free (you
    // control it), and again; a miss, a "no" or a card that cannot be cast ends it. Your turn starts: draw 1
    extra(
      'librarian',
      'L4: The Librarian',
      3,
      10,
      10,
      [
        'and',
        ['greaterThan', ['history', me, 'draws', 'game'], n(7)],
        ['greaterThan', ['history', foe, 'draws', 'game'], n(7)],
      ],
      [
        { name: 'a', where: unitMat('a') },
        { name: 'b', where: ['or', ['isEnchantment', mat('b')], ['isFrame', mat('b'), 'summonEnchantment']] },
      ],
      {
        trigger: [
          trig({
            name: 'Foreseen Pages',
            hp: 5,
            when: ['onEnter', self],
            cond: [
              'count',
              ['filter', ['materialsOf', self], ['sameText', ['name', it], ['string', 'Heaven and Sun']]],
            ],
            effect: [['lookReorder', me, foe, n(3)]],
          }),
          trig({
            name: 'Name the Page',
            hp: 10,
            when: ['onEnter', self],
            effect: [
              [
                'loop',
                [
                  'all',
                  foeTop,
                  [
                    'Then',
                    ['declareName', me],
                    ['revealTo', me, it],
                    ['sameText', ['name', it], ['declaredName']],
                    ['sayYes', me],
                    ['castFreeBy', me, it, 'both'],
                  ],
                ],
              ],
            ],
          }),
          trig({ name: 'Study', when: ['onTurnStart', me], effect: [['draw', me, n(1)]] }),
        ],
      }
    ),
  ];
  // fresh copies (a test or a game may not change the pool)
  const all = () => CARDS.map(c => NodeCatalog.importCard(c));
  const ids = () => CARDS.map(c => c.id);
  return { all, ids, act, trig, pas };
})();
