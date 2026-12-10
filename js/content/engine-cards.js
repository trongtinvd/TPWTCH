// engine-cards.js - the cards of the new engine: one JSON file per card, cards/<id>.json (the Card Builder's export shape,
// Docs/CARD_DATA.md "Card data file"), listed in cards/index.json (a web page cannot list a folder). id = number_name
// (17_l4_the_librarian, owner 2026-12-11): decks, capsules and art find a card by it, so it stays when the card is renamed.
// load() fetches them once at start (js/main.js); the tests hand them in with set(). EngineCards.all() returns fresh copies ready
// for EngineLoader.load.
const EngineCards = (function () {
  const DIR = 'cards/';
  // the ids before 2026-12-11 (saved decks, the art in card-view.js)
  const OLD_IDS = {
    heal: '2_heal',
    zap: '3_zap',
    archer: '4_archer',
    bandages: '5_throwing_bandages',
    charm: '6_charm',
    bolt: '7_bolt',
    hummingbird: '1_red_hummingbird',
    blackhawk: '8_black_hawk',
    shieldarmy: '9_shield_army',
    superbolt: '10_superbolt',
    grainfall: '11_grainfall',
    intuition: '12_quick_intuition',
    boltmaster: '13_bolt_master',
    scout: '14_scout',
    infinitywall: '15_infinity_wall',
    ward: '16_ward',
    wardrum: '18_war_drum',
    drummer: '19_drummer',
    heavensun: '20_heaven_and_sun',
    parasite: '21_creeping_parasite',
    ambush: '22_ambush_of_the_night',
    doublesummon: '23_double_summon',
    shark: '24_deep_sea_shark',
    vanguard: '25_vanguard',
    vine: '26_the_vine',
    vinetoken: '27_vine_token',
    kingeye: '28_king_eye',
    underworldfusion: '29_underworld_fusion',
    depthfusion: '30_depth_sea_fusion',
    cultivator: '31_biology_cultivator',
    avatar: '32_avatar_of_rabies',
    shieldguard: '33_shieldguard',
    widowmaker: '34_widow_maker',
    librarian: '17_l4_the_librarian',
  };
  const NEW_OF = Object.assign(Object.create(null), OLD_IDS),
    OLD_OF = Object.assign(Object.create(null), Object.fromEntries(Object.entries(OLD_IDS).map(([o, n]) => [n, o])));
  let cards = [],
    errors = []; // what could not be read: 'file: reason'
  const listeners = [],
    changed = () => listeners.forEach(f => f()),
    numberOf = id => (/^\d+/.test(id) ? parseInt(id, 10) : Infinity),
    byNumber = (a, b) => numberOf(a) - numberOf(b) || (a < b ? -1 : a > b ? 1 : 0);
  // the whole pool: card objects, or {file, error} for a file that could not be read
  function set(list) {
    cards = [];
    errors = [];
    for (const x of list)
      try {
        if (x && x.error) throw new Error(x.error);
        const c = NodeCatalog.importCard(x && x.card ? x.card : x);
        if (x.file && x.file !== c.id) throw new Error('the file has the card id "' + c.id + '"');
        cards.push(c);
      } catch (e) {
        errors.push(((x && x.file) || (x && x.id) || '?') + '.json: ' + e.message);
      }
    cards.sort((a, b) => byNumber(a.id, b.id));
    changed();
  }
  // one card added or replaced (the Card Builder's Save): the next game uses it
  function put(card) {
    const c = NodeCatalog.importCard(card);
    cards = cards
      .filter(x => x.id !== c.id)
      .concat([c])
      .sort((a, b) => byNumber(a.id, b.id));
    changed();
  }
  // read every card file. A broken file costs that card only (errors says which)
  async function load(get) {
    const read =
      get ||
      (f =>
        fetch(DIR + f, { cache: 'no-cache' }).then(r =>
          r.ok ? r.json() : Promise.reject(new Error('not found (HTTP ' + r.status + ')'))
        ));
    let ids;
    try {
      ids = (await read('index.json')).cards;
      if (!Array.isArray(ids)) throw new Error('no "cards" list');
    } catch (e) {
      set([{ file: 'index', error: e.message }]);
      return;
    }
    set(
      await Promise.all(
        ids.map(id =>
          read(id + '.json').then(
            card => ({ file: id, card }),
            e => ({ file: id, error: e.message })
          )
        )
      )
    );
  }
  const clone = x => JSON.parse(JSON.stringify(x)),
    all = () => cards.map(clone), // fresh copies (a test or a game may not change the pool)
    ids = () => cards.map(c => c.id),
    get = id => {
      const c = cards.find(x => x.id === id);
      return c ? clone(c) : null;
    };
  const slug = name =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  // the id of a new card: the next free number and the name
  const newId = name => 1 + Math.max(0, ...ids().map(numberOf).filter(isFinite)) + '_' + (slug(name || '') || 'card');
  const indexJson = list => JSON.stringify({ cards: [...new Set(list)].sort(byNumber) }, null, 2) + '\n';
  return {
    DIR,
    set,
    put,
    load,
    all,
    ids,
    get,
    newId,
    indexJson,
    get errors() {
      return errors.slice();
    },
    onChange: f => listeners.push(f),
    current: id => NEW_OF[id] || id, // an id as it is now
    before: id => OLD_OF[id] || id, // ... as it was before 2026-12-11
  };
})();
