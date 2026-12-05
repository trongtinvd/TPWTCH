// engine-cards.js - the old cards rebuilt on the new engine (card engine v2, Docs/CARD_REVIEW.md). Each card is a v2 card (the Card
// Builder's export shape, Docs/CARD_DATA.md "Card data file"); EngineCards.all() returns fresh copies ready for EngineLoader.load.
// Only cards whose nodes are built are here; the rest wait in CARD_REVIEW.md (column "Built") with what they need.
const EngineCards = (function () {
  const n = x => ['value', x];
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    self = ['self'];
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
  const act = o => spell('activate', o);
  const trig = o => spell('trigger', o);
  // a card: frame + printed fields + spells (missing fields come from NodeCatalog.emptyCard via importCard)
  const card = (frame, id, name, o) => Object.assign({ v: 2, frame, id, name }, o);
  const unit = (id, name, power, hp, o) =>
    card(
      'summonUnit',
      id,
      name,
      Object.assign(
        {
          summonPower: power,
          summonHp: hp,
          defaultSpell: {
            kind: 'default',
            speed: 'Slow',
            cond: null,
            cost: [],
            params: [],
            effect: [['SummonUnit', null, 'main']],
          },
        },
        o
      )
    );
  const ench = (id, name, hp, o) =>
    card(
      'summonEnchantment',
      id,
      name,
      Object.assign(
        {
          summonHp: hp,
          defaultSpell: {
            kind: 'default',
            speed: 'Slow',
            cond: null,
            cost: [],
            params: [],
            effect: [['SummonEnchantment', null, 'main']],
          },
        },
        o
      )
    );
  const sp = (id, name, speed, hp, effect, more) =>
    card('spell', id, name, {
      spellHp: hp,
      defaultSpell: Object.assign({ kind: 'default', speed, cond: null, cost: [], params: [], effect }, more),
    });
  // the stack object right below this one (Bolt)
  const under = ['nth', ['stackObjects', 'any'], ['subtract', ['stackPos', self], n(1)]];

  const CARDS = [
    // Heal: Quick. Gain 3 life.
    sp('heal', 'Heal', 'Quick', 3, [['gainLife', me, n(3)]]),
    // Zap: Quick, spell HP 0. Deal 1 damage to the foe.
    sp('zap', 'Zap', 'Quick', 0, [['dealDamage', foe, n(1), 'normal']]),
    // Archer 3/2: Slow, front row: pay 1 life; deal 2 damage to the foe
    unit('archer', 'Archer', 3, 2, {
      activate: [
        act({
          name: 'Volley',
          hp: 1,
          cond: ['equal', ['row', self], n(0)],
          cost: [['payLife', me, n(1)]],
          effect: [['dealDamage', foe, n(2), 'normal']],
          on: 'summon',
          in: ['board'],
        }),
      ],
    }),
    // Throwing Bandages: Quick. Remove 7 damage from target main summon (supports have no HP)
    sp('bandages', 'Throwing Bandages', 'Quick', 10, [
      ['removeDamage', ['target', 'me', ['summons', 'any', 'board', 'main'], n(1), 'required'], n(7)],
    ]),
    // Charm (enchantment, HP 5): Slow: exile your oldest GY card; draw 1
    ench('charm', 'Charm', 5, {
      activate: [
        act({
          name: 'Recall',
          hp: 1,
          cost: [['move', ['nth', ['cards', me, 'gy'], n(1)], 'exile']],
          effect: [['draw', me, n(1)]],
          on: 'summon',
          in: ['board'],
        }),
      ],
    }),
    // Bolt: Quick, only with something below it on the stack: deal 3 damage to the stack object right below it
    sp('bolt', 'Bolt', 'Quick', 2, [['hitStack', under, n(3)]], { cond: ['greaterThan', ['stackPos', self], n(1)] }),
    // Red Hummingbird 2/1: enters: draw 1; this or a foe summon attacks: you may shift this; from your GY (the summon): Fast, exile it; gain 3 life
    unit('hummingbird', 'Red Hummingbird', 2, 1, {
      trigger: [
        trig({
          name: 'Arrive',
          hp: 1,
          when: ['onEnter', self],
          effect: [['draw', me, n(1)]],
          on: 'summon',
          in: ['board'],
        }),
        trig({
          name: 'Flit',
          hp: 1,
          when: ['onAttack', self],
          may: true,
          effect: [['shift', self, null]],
          on: 'summon',
          in: ['board'],
        }),
        trig({
          name: 'Flit away',
          hp: 1,
          when: ['onAttack', ['summons', 'foe', 'board', 'main']],
          may: true,
          effect: [['shift', self, null]],
          on: 'summon',
          in: ['board'],
        }),
      ],
      activate: [
        act({
          name: 'Feather Balm',
          speed: 'Fast',
          hp: 1,
          cost: [['move', self, 'exile']],
          effect: [['gainLife', me, n(3)]],
          on: 'summon',
          in: ['gy'],
        }),
      ],
    }),
    // Black Hawk 1/0: at the start of your combat: double this summon's power 5 times (until end of turn)
    unit('blackhawk', 'Black Hawk', 1, 0, {
      trigger: [
        trig({
          name: 'Dive',
          hp: 1,
          when: ['onCombatStart', me],
          effect: [['repeat', n(5), ['addMap', self, 'power', ['multiply', ['prev'], n(2)], 'endOfTurn']]],
          on: 'summon',
          in: ['board'],
        }),
      ],
    }),
    // Shield Army 0/10: enters (not a Lesser copy): make 2 Lesser copies of it (P4: the old Duplicate 2)
    unit('shieldarmy', 'Shield Army', 0, 10, {
      trigger: [
        trig({
          name: 'Muster',
          hp: 1,
          when: ['onEnter', self],
          cond: ['not', ['isLesser', self]],
          effect: [['repeat', n(2), ['SummonLesserUnit', 'shieldarmy', null]]],
          on: 'summon',
          in: ['board'],
        }),
      ],
    }),
  ];
  // fresh copies (a test or a game may not change the pool)
  const all = () => CARDS.map(c => NodeCatalog.importCard(c));
  const ids = () => CARDS.map(c => c.id);
  return { all, ids };
})();
