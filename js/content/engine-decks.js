// engine-decks.js - the cards (cards/*.json, js/content/engine-cards.js) as a deck pool: entries for the deck editor (the def shape it draws:
// id, name, type creature / enchantment / spell, timing, hp, atk, extra, text), the built-in decks, the deck checks and the deck list
// a game is set up with (js/game/engine-match.js). Tokens (Lesser Summons) never go in a deck. No DOM.
const EngineDecks = (function () {
  const MIN = 0, // an empty deck is allowed (owner 2026-12-14)
    MAX = 100, // the editor grid is 10 x 10
    EXTRA = 20; // the extra deck grid is 10 x 2
  let cache = null;
  EngineCards.onChange(() => (cache = null));
  TypeVocab.onChange(() => (cache = null)); // the type tree changes what hasType answers (js/engine/loader.js)
  // the source cards and the loaded cards, loaded once (the pool is frozen)
  function pool() {
    if (!cache) {
      const every = EngineCards.all(),
        types = TypeVocab.raw(),
        res = EngineLoader.load(every, { types }),
        source = every.filter(c => res.cards[c.id]); // a card with an error stays out, the others still play
      const loaded = res.cards,
        list = Object.values(loaded),
        defs = source
          // capsule-only cards (owner 2026-12-12) and characters (avatars, owner 2026-12-18) are never in decks
          .filter(c => !loaded[c.id].token && !loaded[c.id].capsule && c.frame !== 'character')
          .map(c => {
            const l = loaded[c.id],
              type = c.frame === 'spell' ? 'spell' : c.frame === 'summonEnchantment' ? 'enchantment' : 'creature',
              speed = (c.defaultSpell && c.defaultSpell.speed) || 'Slow';
            let text = '',
              boxes = [];
            try {
              text = EngineText.card(l, { pool: list }).text;
              boxes = EngineText.boxes(l, { pool: list });
            } catch (e) {
              text = '(no text: ' + ((e && e.message) || e) + ')';
            }
            return {
              id: c.id,
              name: c.name,
              type,
              timing: speed === 'Quick' || speed === 'Fast' ? 'Quick' : 'Slow',
              extra: c.frame === 'extraDeckUnit',
              hp: type === 'spell' ? c.spellHp || 0 : c.summonHp || 0,
              atk: type === 'creature' ? c.summonPower || 0 : undefined,
              spellHp: c.spellHp || 0,
              packs: c.packs || [], // the card's collections: the deck editor sorts and filters by them (owner 2026-12-12)
              types: c.types || [],
              text,
              boxes,
            };
          });
      cache = {
        errors: res.errors,
        source,
        types,
        cards: loaded,
        defs,
        byId: Object.fromEntries(defs.map(d => [d.id, d])),
      };
    }
    return cache;
  }
  const defs = () => pool().defs,
    packs = () =>
      [
        ...new Set(
          pool()
            .defs.flatMap(d => d.packs)
            .filter(Boolean)
        ),
      ].sort((a, b) => a.localeCompare(b)),
    byId = id => pool().byId[id] || null;
  // the default decks (never overwritten: the editor saves a changed one under a new name)
  function builtins() {
    const d = defs();
    return [
      {
        name: 'Full Pool',
        builtin: true,
        cards: d.filter(x => !x.extra).map(x => x.id),
        extra: d.filter(x => x.extra).map(x => x.id),
      },
    ];
  }
  // null when the deck is legal, else the reason
  function problem(cards, extra) {
    extra = extra || [];
    const d = id => byId(id);
    if (extra.length > EXTRA) return 'The extra deck holds at most ' + EXTRA + ' cards';
    if (new Set(extra).size !== extra.length || new Set(cards).size !== cards.length)
      return 'Decks are singleton: no duplicate cards';
    if (cards.concat(extra).some(id => !d(id))) return 'Unknown card in the deck';
    if (extra.some(id => !d(id).extra)) return 'Only extra deck units go in the extra deck';
    if (cards.some(id => d(id).extra)) return 'Extra deck units go in the extra deck';
    if (cards.length < MIN) return 'A deck needs at least ' + MIN + ' cards (' + cards.length + ')';
    if (cards.length > MAX) return 'A deck holds at most ' + MAX + ' cards';
    return null;
  }
  // a small deck may be played, but the editor warns (owner 2026-12-22): drawing from an empty deck loses the game
  const SMALL = 20;
  function warning(cards) {
    const n = cards.length;
    if (n >= SMALL) return null;
    return (
      (n ? 'Only ' + n + (n > 1 ? ' cards' : ' card') : 'No cards') + ': drawing from an empty deck loses the game'
    );
  }
  // the deck as a game takes it (Replay decks in add order; a draw takes deck[0], so the editor's position 1 = the top), shuffled with rng
  // (Fuzz.rng shape: int(lo, hi)) or kept in order (null); extra deck cards first (they go to the extra deck, order kept)
  function listFor(deck, rng) {
    const main = (deck.cards || []).slice();
    if (rng)
      for (let i = main.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [main[i], main[j]] = [main[j], main[i]];
      }
    return (deck.extra || []).slice().concat(main);
  }
  // the avatars (characters, owner 2026-12-18): picked per deck in the deck editor; {id, name, art, life, boxes (its spells)}
  const avatars = () =>
    pool()
      .source.filter(c => c.frame === 'character')
      .map(c => {
        let boxes = [];
        try {
          boxes = EngineText.boxes(pool().cards[c.id], { pool: Object.values(pool().cards) });
        } catch (e) {
          boxes = [];
        }
        return { id: c.id, name: c.name, art: c.art || '', life: c.life, boxes };
      });
  // a deck's avatar (owner 2026-12-18): deck.avatar when it names a character, else Prisoner (old decks and decks saved before the
  // picker), else none (a pool without characters: that game plays the old turn)
  const DEFAULT_AVATAR = '92_prisoner';
  function avatarOf(deck) {
    const cards = pool().cards,
      ok = id => !!id && !!cards[id] && cards[id].frame === 'character';
    if (deck && ok(deck.avatar)) return deck.avatar;
    return ok(DEFAULT_AVATAR) ? DEFAULT_AVATAR : null;
  }
  return {
    MIN,
    MAX,
    EXTRA,
    DEFAULT_AVATAR,
    pool,
    defs,
    packs,
    byId,
    builtins,
    problem,
    warning,
    listFor,
    avatars,
    avatarOf,
  };
})();
