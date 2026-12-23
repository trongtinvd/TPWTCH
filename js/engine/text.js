// text.js - card text: plain English generated from a card's trees (Docs/CARD_DATA.md "Validation and text"; agreed 2026-12-06).
// Node templates live in js/dev/node-catalog.js (TEXT); structural nodes (sets, flow, meta, players, sums) are written here.
// Reads only the card data (and a pool for capsules / Lesser Summon names): works outside a game (deck editor, builder, log).
// EngineText.expr(node, opts) -> one string; EngineText.spell(spell, card, opts) -> {kind, head, body, text};
// EngineText.card(card, opts) -> {name, typeLine, spells, text}; EngineText.boxes(card, opts) -> what the inspector draws; opts: {pool: [cards], self: 'card'|'summon'|'both'}.
const EngineText = (function () {
  const MAX_CAPSULE = 6; // capsule nesting printed inline (the loader refuses real cycles; this guards drafts)
  // the first letter, A to Z only (the C++ engine writes the same texts)
  const up = s => (s ? s.replace(/^[a-z]/, c => c.toUpperCase()) : s);
  const KEEP = /^(Lesser|HP|GY)\b/;
  const low = s => (!s || KEEP.test(s) || /^[A-Z]{2}/.test(s) ? s : s.replace(/^[A-Z]/, c => c.toLowerCase()));
  const art = s => (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s;
  const list = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
  const join = (...xs) => xs.filter(Boolean).join(' ');
  const EMPTY = '…'; // an unfilled slot of a draft card

  // ---- phrases: {t} plus, for sets, {sg, pl, noun, single, noEach}; players {you, poss}; numbers {lit, simple, op}; actions {sents}
  const set = (noun, pre, post) => ({
    sg: join(pre, noun[0], post),
    pl: join(pre, noun[1], post),
    noun: noun[0],
    single: false,
  });
  const one = (sg, poss, noun) => ({ sg, pl: sg, single: true, poss: poss || sg + "'s", noun: noun || sg });
  const num = (t, o) => Object.assign({ t }, o);
  const PLAYER = {
    me: { t: 'you', you: true, poss: 'your', single: true },
    foe: { t: 'your foe', poss: "your foe's", single: true },
    active: { t: 'the turn player', poss: "the turn player's", single: true },
    nonActive: { t: 'the other player', poss: "the other player's", single: true },
  };
  const PILE = { hand: 'hand', deck: 'deck', gy: 'GY', exile: 'exile', extra: 'extra deck' };
  const SELF = { card: 'this card', summon: 'this summon', both: 'this' };
  const text = ph => (ph.sents ? ph.sents.map(low).join('; ') : ph.t != null ? ph.t : ph.single ? ph.sg : ph.pl);
  const sents = ph => (ph.sents ? ph.sents : [up(text(ph))]);
  const body = ss => (ss.length ? ss.map(low).join('; ') : 'do nothing');

  // a phrase in a slot, by mode
  function fmt(ph, mode, type) {
    if (ph.sents) {
      // an action read as a value (a map / mask in a number slot): its result
      const s = ph.sents.map(low).join('; ');
      if (mode === 's') return 's';
      return type && type !== 'action' && type !== 'any' && mode !== 'bare' ? '(the result of: ' + s + ')' : s;
    }
    const isSet = ph.sg != null;
    switch (mode) {
      case 'each':
        return !isSet ? text(ph) : ph.single || ph.noEach ? text(ph) : 'each ' + ph.sg;
      case 'one':
        return !isSet ? text(ph) : ph.single ? ph.sg : ph.noEach ? 'one of ' + ph.pl : 'one of the ' + ph.pl;
      case 'pl':
        return isSet ? ph.pl : text(ph);
      case 'poss':
        return ph.poss || (isSet && !ph.single ? ph.pl + "'" : text(ph) + "'s");
      case 'in':
      case 'to':
        return mode + ' ' + (!isSet || ph.single ? text(ph) : art(ph.sg));
      case 'with':
        return ' with ' + text(ph);
      case 'incl':
        return ', including ' + (isSet ? ph.pl : text(ph));
      case 'among':
        return ' among the ' + (isSet ? ph.pl : text(ph));
      case 's':
        return ph.lit === 1 || ph.lit === -1 ? '' : 's';
      case 'signed':
        return ph.lit != null ? (ph.lit < 0 ? '' : '+') + ph.lit : '+(' + text(ph) + ')';
      case 'bare':
        return text(ph);
      case 'op':
        return ph.op ? '(' + text(ph) + ')' : text(ph);
    }
    if (type === 'num' || mode === 'num' || (type === 'any' && ph.lit !== undefined))
      return ph.lit != null || ph.simple ? text(ph) : '(' + text(ph) + ')';
    return text(ph);
  }

  // ---- templates. Returns {t, plural, you, lead}; imp: an action (a "you" subject becomes an order); would: after "would"
  function template(n, d, ctx, imp, would) {
    let tpl = d.text,
      words = tpl.words || {};
    if (typeof tpl === 'object' && tpl.by) tpl = tpl.cases[n[1 + d.args.findIndex(a => a.n === tpl.by)]];
    else if (typeof tpl === 'object') tpl = tpl.t;
    let subj = null,
      subjName = null;
    const piece = (name, mode, alt) => {
      const i = d.args.findIndex(a => a.n === name),
        a = d.args[i];
      if (!a) return '';
      if (a.kind === 'enum') {
        const k = n[i + 1] ?? (a.opts || [])[0]; // a tail enum left out reads as its first choice
        return (words[name] || {})[k] ?? k;
      }
      if (a.kind === 'lit')
        return mode === 'name' ? cardName(ctx, n[i + 1]) : ((words[name] || {})[n[i + 1]] ?? String(n[i + 1] ?? ''));
      if (a.rest) return body(n.slice(i + 1).flatMap(x => stmts([x], ctx)));
      const val = n[i + 1];
      if (val == null) return alt != null ? alt : EMPTY;
      if (mode === 'ifc') return ', if ' + cond(val, ctx); // an event's condition (owner 2026-12-14)
      const ph = R(val, ctx),
        s = fmt(ph, mode, a.t);
      if (!subj) {
        subj = ph;
        subjName = name;
        subj.form =
          (mode === 'each' && !(ph.noEach && !ph.single)) || mode === 'one'
            ? 'single'
            : ph.you || (ph.sg != null && !ph.single)
              ? 'plural'
              : 'single';
      }
      return s;
    };
    let t = tpl.replace(/\{(\w+)(?::(\w+))?(?:\|([^}]*))?\}|\[([^\]]*)\]/g, (m, name, mode, alt, alts) => {
      if (name) return piece(name, mode, alt);
      const [a, b, w] = alts.split('|');
      if (would) return 'would ' + (w || a);
      return subj && subj.form === 'plural' ? a : b;
    });
    if (would && !/\[/.test(tpl)) t += ' would happen';
    if (imp && subj && subj.you && tpl.startsWith('{' + subjName)) t = t.replace(/^you /, '');
    return t;
  }

  const cardName = (ctx, id) => {
    const c = ctx.pool && ctx.pool[id];
    return c && c.name ? c.name : String(id);
  };

  // ---- an event: {lead, clause}
  function event(n, ctx, would) {
    if (n && n[0] === 'anyEvent') {
      // any of: the first one's lead, each clause in turn ("When this summon enters the board or this summon dies")
      const es = n.slice(1).map(x => event(x, ctx, would));
      return es.length
        ? { lead: es[0].lead, clause: es.map(e => e.clause).join(' or ') }
        : { lead: 'When', clause: EMPTY };
    }
    const d = NodeCatalog.byId[n && n[0]];
    if (!d || !d.text || !d.text.lead) return { lead: 'When', clause: EMPTY };
    return { lead: d.text.lead, clause: template(n, d, ctx, false, would) };
  }
  // what "that object" means inside a trigger of this event
  function eventObj(when, ctx) {
    const d = NodeCatalog.byId[when && when[0]];
    const i = d ? d.args.findIndex(a => a.n === 'what') : -1;
    if (i < 0 || !when[i + 1]) return null;
    const ph = R(when[i + 1], ctx);
    return ph.single ? ph.sg : 'that ' + (ph.noun || 'object');
  }

  // a number read as yes / no: count(set) = "there is a ..."; a declared target = "... is still legal"
  function cond(n, ctx) {
    if (!Array.isArray(n) || n[0] !== 'count' || !Array.isArray(n[1])) return fmt(R(n, ctx), 'bare');
    const S = R(n[1], ctx);
    if (S.sg == null) return fmt(R(n, ctx), 'bare');
    return S.single ? S.sg + ' is still legal' : 'there is ' + art(S.sg);
  }
  // statements -> sentences
  const stmts = (list, ctx) => (list || []).flatMap(x => (x == null ? [] : sents(R(x, ctx))));

  // ---- one node -> a phrase
  function R(n, ctx) {
    if (n == null) return num(EMPTY, { simple: true });
    if (!Array.isArray(n)) return num(String(n), { simple: true });
    const id = n[0],
      f = CODE[id];
    if (f) return f(n, ctx);
    return viaTemplate(n, ctx);
  }
  function viaTemplate(n, ctx) {
    const d = NodeCatalog.byId[n[0]];
    if (!d || !d.text) return num(NodeCatalog.toText(n));
    if (d.cat === 'event') {
      const e = event(n, ctx);
      return num(e.lead + ' ' + e.clause);
    }
    const t = template(n, d, ctx, d.ret === 'action' || d.ret === 'passive');
    if (d.ret === 'action' || d.ret === 'passive') return { sents: [up(t)] };
    return num(t, { op: !!d.text.op });
  }

  // structural nodes
  const ops = (sep, o) => (n, ctx) =>
    num(
      n
        .slice(1)
        .map(x => fmt(R(x, ctx), 'op'))
        .join(sep),
      Object.assign({ op: true }, o)
    );
  const words = (sep, o) => (n, ctx) =>
    num(
      o +
        n
          .slice(1)
          .map(x => fmt(R(x, ctx), 'bare'))
          .join(', ')
          .replace(/, ([^,]*)$/, sep + '$1')
    );
  const stat = label => (n, ctx) => {
    const ph = R(n[1], ctx);
    return num(ph.single || ph.sg == null ? fmt(ph, 'poss') + ' ' + label : 'the total ' + label + ' of ' + ph.pl);
  };
  const who = (n, ctx, i) => R(n[i], ctx);
  const choice = c => (c === 'foe' ? "your foe's" : 'your');
  const ofPlayer = (kind, at) =>
    at === 'gy' || at === 'exile'
      ? [null, 'in ' + (kind === 'me' ? 'your ' : kind === 'foe' ? "your foe's " : 'a ') + PILE[at]]
      : null;
  const CODE = {
    anyEvent: (n, ctx) => {
      const e = event(n, ctx);
      return num(e.lead + ' ' + e.clause);
    },
    value: n => num(String(n[1]), { lit: Number(n[1]), simple: true }),
    string: n => num('"' + n[1] + '"', { simple: true }),
    self: (n, ctx) => {
      const s = SELF[ctx.self] || SELF.card;
      return one(s, s + "'s", s.replace(/^this ?/, '') || 'object');
    },
    it: (n, ctx) => (ctx.itPh ? ctx.itPh : one('it', 'its', 'object')),
    outerIt: () => one('that object', "that object's", 'object'),
    union: (n, ctx) => {
      const parts = n.slice(1).map(x => R(x, ctx)),
        pl = parts.map(p => (p.single ? p.sg || text(p) : p.pl || text(p)));
      const sg = pl.join(' or ').replace(/^target /, ''),
        all = pl.join(' and ');
      // members: named objects (targets), not kinds of objects
      return { sg, pl: all, noun: 'object', single: false, members: parts.every(p => p.single) };
    },
    players: n =>
      n[1] === 'any'
        ? { sg: 'player', pl: 'players', noun: 'player', single: false }
        : Object.assign({}, PLAYER[n[1]] || PLAYER.me),
    player: n => Object.assign({}, PLAYER[n[1]] || PLAYER.me),
    owner: (n, ctx) => {
      const p = fmt(R(n[1], ctx), 'poss');
      return { t: p + ' owner', poss: p + " owner's", single: true };
    },
    controller: (n, ctx) => {
      const p = fmt(R(n[1], ctx), 'poss');
      return { t: p + ' controller', poss: p + " controller's", single: true };
    },
    eventAmount: () => num('that amount', { simple: true }),
    previousValue: (n, ctx) => (ctx.acts ? { sents: [] } : num('the previous value', { simple: true })),
    endThisMap: () => ({ t: 'nothing, once', single: true }),
    eventObj: (n, ctx) =>
      n[1] === 'source'
        ? one('the source of that', 'its source', 'source')
        : one(ctx.eventObj || 'that object', null, 'object'),
    summons: n => {
      const [, of, role] = n,
        adj = { all: '', main: 'main', support: 'support', lesser: 'Lesser' }[role];
      return set(['summon', 'summons'], join(of === 'foe' ? 'foe' : '', adj), of === 'me' ? 'you control' : '');
    },
    cards: (n, ctx) => set(['card', 'cards'], '', 'in ' + fmt(who(n, ctx, 1), 'poss') + ' ' + PILE[n[2]]),
    zones: n => {
      const [, of, row, state] = n;
      const side = of === 'me' ? 'on your side' : of === 'foe' ? "on your foe's side" : '';
      return set(['zone', 'zones'], join(state === 'any' ? '' : state, row === 'any' ? '' : row), side);
    },
    stackObjects: n => {
      const noun = { any: ['object', 'objects'], spell: ['spell', 'spells'], ability: ['ability', 'abilities'] }[
        n[1]
      ] || [n[1], n[1] + 's'];
      return set(noun, '', 'on the stack');
    },
    target: (n, ctx) => {
      const [, chooser, from, cnt, need] = n,
        S = R(from, ctx),
        N = R(cnt, ctx),
        by = chooser === 'foe' ? ' (chosen by your foe)' : '',
        upTo = need === 'optional' ? 'up to ' : '',
        sg = 'target ' + (S.sg || text(S)) + by;
      if (N.lit === 1) return Object.assign(one(upTo ? 'up to 1 ' + sg : sg, null, S.noun), { noEach: true });
      return {
        sg,
        pl: upTo + fmt(N, 'num') + ' target ' + (S.pl || text(S)) + by,
        noun: S.noun,
        single: false,
        noEach: true,
      };
    },
    pick: (n, ctx) => {
      const [, chooser, from, cnt, , need] = n,
        S = R(from, ctx),
        N = R(cnt, ctx),
        upTo = need === 'optional' ? 'up to ' : '',
        of = ' of ' + choice(chooser) + ' choice';
      if (S.members && N.lit === 1)
        return Object.assign(one(upTo + 'one of ' + S.pl + ' (' + choice(chooser) + ' choice)', null, S.noun), {
          noEach: true,
        });
      if (N.lit === 1) return Object.assign(one(upTo + '1 ' + (S.sg || text(S)) + of, null, S.noun), { noEach: true });
      return {
        sg: (S.sg || text(S)) + of,
        pl: upTo + fmt(N, 'num') + ' ' + (S.pl || text(S)) + of,
        noun: S.noun,
        single: false,
        noEach: true,
      };
    },
    filter: (n, ctx) => {
      const S = R(n[1], ctx),
        w = ' where ' + cond(n[2], Object.assign({}, ctx, { itPh: null }));
      return Object.assign({}, S, { sg: (S.sg || text(S)) + w, pl: (S.pl || text(S)) + w });
    },
    adjacent: (n, ctx) => {
      const w = fmt(R(n[1], ctx), 'each');
      return {
        sg: 'zone or summon adjacent to ' + w,
        pl: 'zones and summons adjacent to ' + w,
        noun: 'object',
        single: false,
      };
    },
    nthOldest: (n, ctx) => {
      const S = R(n[1], ctx),
        top =
          n[1] && n[1][0] === 'cards' && n[1][2] === 'deck' && JSON.stringify(n[2]) === JSON.stringify(['count', n[1]]);
      if (top) return one('the top card of ' + fmt(R(n[1][1], ctx), 'poss') + ' deck', null, 'card');
      return one('the ' + (S.sg || text(S)) + ' at position ' + fmt(R(n[2], ctx), 'num'), null, S.noun);
    },
    except: (n, ctx) => {
      const S = R(n[1], ctx),
        X = R(n[2], ctx),
        w = ' other than ' + fmt(X, 'each');
      if (S.single) return one(text(S) + ' (not ' + (X.single || !X.sg ? text(X) : art(X.sg)) + ')', null, S.noun);
      return { sg: (S.sg || text(S)) + w, pl: (S.pl || text(S)) + w, noun: S.noun, single: false };
    },
    intersect: (n, ctx) => {
      // "X adjacent to Y": the adjacent node names no kind of object itself
      const adj = Array.isArray(n[1]) && n[1][0] === 'adjacent',
        S = R(n[adj ? 2 : 1], ctx),
        w = adj ? ' adjacent to ' + fmt(R(n[1][1], ctx), 'each') : ' that are also ' + fmt(R(n[2], ctx), 'pl'),
        w1 = adj ? w : ' that is also one of the ' + fmt(R(n[2], ctx), 'pl');
      return { sg: (S.sg || text(S)) + w1, pl: (S.pl || text(S)) + w, noun: S.noun || 'object', single: false };
    },
    zoneOf: (n, ctx) => {
      const W = R(n[1], ctx);
      return W.single
        ? one('the zone of ' + text(W), null, 'zone')
        : { sg: 'zone of ' + (W.sg || text(W)), pl: 'zones of ' + (W.pl || text(W)), noun: 'zone', single: false };
    },
    summonsIn: (n, ctx) => {
      const adj = { all: '', main: 'main ', support: 'support ' }[n[2]] || '';
      return set([adj + 'summon', adj + 'summons'], '', 'in ' + fmt(R(n[1], ctx), 'each'));
    },
    summonedOnTopOf: (n, ctx) => one('the summon covered by ' + fmt(R(n[1], ctx), 'each'), null, 'summon'),
    printedSpells: (n, ctx) => one('the spells of ' + cardName(ctx, n[1]), null, 'spell'),
    spellsOfKind: (n, ctx) => {
      const k = n[2] === 'all' ? '' : n[2] + ' ',
        named = Array.isArray(n[3]) && n[3][0] === 'string' ? ' "' + n[3][1] + '"' : '';
      return named
        ? one('the ' + k + 'spell' + named + ' of ' + fmt(R(n[1], ctx), 'each'), null, 'spell')
        : one('the ' + k + 'spells of ' + fmt(R(n[1], ctx), 'pl'), null, 'spell');
    },
    noObjects: () => one('nothing', null, 'object'),
    eventSpell: () => one('the spell it happened in', null, 'object'),
    callArg: (n, ctx) =>
      ctx.acts === 'whenDamageDealt' && n[1] !== 'n'
        ? one(n[1] === 'source' ? 'the source' : 'the damaged object', null, 'object')
        : ctx.acts === 'whenLifeGained' && n[1] === 'n'
          ? num('the life gained', { simple: true })
          : ctx.acts === 'whenCannotDraw' && n[1] === 'n'
            ? num('the number of cards missing', { simple: true })
            : num(n[1] + ' (call argument)', { simple: true }),
    addMap: (n, ctx) => {
      if (n[2] !== 'spellsOf') return viaTemplate(n, ctx);
      const until =
        {
          turnEnd: ' until end of turn',
          passingPut: ' until the Passing spell is put on the stack',
          leaves: ' until it leaves the board',
          myTurnEnd: ' until the end of your next turn',
          foeTurnEnd: " until the end of your foe's next turn",
        }[n[4]] || '';
      // union(prev, more): it keeps its spells and gains more (owner 2026-12-12, Avacyn: Back in 1 turn)
      const to = n[3],
        keeps =
          Array.isArray(to) && to[0] === 'union' && to.slice(1).some(x => Array.isArray(x) && x[0] === 'previousValue');
      if (keeps) {
        const more = to.slice(1).filter(x => !(Array.isArray(x) && x[0] === 'previousValue'));
        const who = fmt(R(n[1], ctx), 'each');
        return {
          sents: [
            up(who) +
              (/^you$/i.test(who) ? ' gain ' : ' gains ') +
              more.map(x => fmt(R(x, ctx), 'bare')).join(' and ') +
              until,
          ],
        };
      }
      // noObjects: it just loses them (owner 2026-12-15, Tearlaments Sulliek)
      if (Array.isArray(to) && to[0] === 'noObjects')
        return { sents: [up(fmt(R(n[1], ctx), 'each')) + ' loses all its spells' + until] };
      return {
        sents: [up(fmt(R(n[1], ctx), 'each')) + ' loses all its spells and has ' + fmt(R(n[3], ctx), 'bare') + until],
      };
    },
    // a map on something the game does: what happens then ("as usual" = the older meaning)
    passiveMap: (n, ctx) => {
      // spells granted while the passive works (owner 2026-12-22): worded like addMap's
      if (n[2] === 'spellsOf') return CODE.addMap(['addMap', n[1], 'spellsOf', n[3], 'never'], ctx);
      if (n[2] === 'summonAs') {
        const id = Array.isArray(n[3]) && n[3][0] === 'string' ? n[3][1] : null;
        return {
          sents: [
            'If ' +
              fmt(R(n[1], ctx), 'each') +
              ' would summon a unit, ' +
              (id ? 'a Lesser ' + cardName(ctx, id) : fmt(R(n[3], ctx), 'bare')) +
              ' is summoned instead',
          ],
        };
      }
      const lead = {
        whenMainLeaves: 'When {} leaves the board: ',
        whenDamageDealt: 'Whenever {} deals damage (even 0): ',
        whenLifeGained: 'Whenever {} gains life (at once, not on the stack): ',
        whenCannotDraw: 'If {} would draw from an empty deck, instead of losing: ',
      }[n[2]];
      if (!lead) return viaTemplate(n, ctx);
      const subj = fmt(R(n[1], ctx), 'each');
      if (n[2] === 'whenCannotDraw' && JSON.stringify(n[3]) === '["value",0]')
        return {
          sents: [
            (/^you$/i.test(subj) ? "You don't lose" : up(subj) + " doesn't lose") + ' by drawing from an empty deck',
          ],
        };
      if (n[2] === 'whenLifeGained' && /^you$/i.test(subj)) {
        const ph = R(n[3], Object.assign({}, ctx, { acts: n[2] }));
        return { sents: ['Whenever you gain life (at once, not on the stack): ' + body(sents(ph))] };
      }
      const ph = R(n[3], Object.assign({}, ctx, { acts: n[2] }));
      return { sents: [lead.replace('{}', fmt(R(n[1], ctx), 'each')) + body(sents(ph))] };
    },
    pickMaterials: (n, ctx) => {
      const C = R(n[2], ctx),
        t =
          'the materials of ' +
          fmt(C, 'each') +
          ' (' +
          (n[1] === 'foe' ? "your foe's" : 'your') +
          ' choice among ' +
          fmt(R(n[3], ctx), 'pl') +
          (n[4] != null ? ', including ' + fmt(R(n[4], ctx), 'each') : '') +
          ')';
      return { sg: t, pl: t, noun: 'material', single: false, noEach: true };
    },
    shuffled: (n, ctx) => {
      const S = R(n[1], ctx),
        w = ' in a random order';
      return { sg: (S.sg || text(S)) + w, pl: (S.pl || text(S)) + w, noun: S.noun, single: S.single, noEach: true };
    },
    randomOf: (n, ctx) => {
      const S = R(n[1], ctx),
        N = R(n[2], ctx);
      if (N.lit === 1) return Object.assign(one('1 random ' + (S.sg || text(S)), null, S.noun), { noEach: true });
      const t = fmt(N, 'num') + ' random ' + (S.pl || text(S));
      return { sg: t, pl: t, noun: S.noun, single: false, noEach: true };
    },
    pickTotal: (n, ctx) => {
      const [, chooser, from, worth, least, names] = n,
        S = R(from, ctx),
        t =
          (S.pl || text(S)) +
          (names === 'different' ? ' with different names' : '') +
          ' of ' +
          choice(chooser) +
          ' choice, whose ' +
          fmt(R(worth, Object.assign({}, ctx, { itPh: null })), 'bare') +
          ' adds up to ' +
          fmt(R(least, ctx), 'bare') +
          ' or more (none that could be left out)';
      return { sg: t, pl: t, noun: S.noun, single: false, noEach: true };
    },
    drawnByThis: () => set(['card', 'cards'], '', 'drawn this way'),
    materialsOf: (n, ctx) => set(['material', 'materials'], '', 'used to summon ' + fmt(R(n[1], ctx), 'each')),
    cardOf: (n, ctx) => set(['card', 'cards'], '', 'that summoned ' + fmt(R(n[1], ctx), 'each')),
    closestZones: (n, ctx) => {
      const S = R(n[2], ctx),
        w = ' closest to ' + fmt(R(n[1], ctx), 'each');
      return { sg: (S.sg || text(S)) + w, pl: (S.pl || text(S)) + w, noun: S.noun, single: false };
    },
    power: stat('power'),
    lastPower: stat('last power'),
    printedPower: stat('printed power'),
    printedHp: stat('printed HP'),
    hp: stat('HP'),
    stackHp: stat('stack HP'),
    add: ops(' + '),
    subtract: ops(' - '),
    multiply: ops(' × '),
    min: words(' and ', 'the lowest of '),
    max: words(' and ', 'the highest of '),
    and: (n, ctx) =>
      num(list(n.slice(1).map(x => (Array.isArray(x) && x[0] === 'or' ? '(' + cond(x, ctx) + ')' : cond(x, ctx))))),
    or: (n, ctx) =>
      num(
        n
          .slice(1)
          .map(x => fmt(R(x, ctx), 'bare'))
          .join(' or ')
      ),
    readWhenPut: (n, ctx) => num(fmt(R(n[1], ctx), 'bare') + ' (read when cast)'),
    // flow: sentences
    then: (n, ctx) => {
      const out = [];
      let ifs = []; // value steps: the steps after them run only if they are truthy
      n.slice(1).forEach(x => {
        const d = Array.isArray(x) && NodeCatalog.byId[x[0]];
        if (d && d.ret === 'num') return ifs.push(cond(x, ctx));
        const isForce = Array.isArray(x) && x[0] === 'force',
          ss = stmts([isForce ? x[1] : x], ctx);
        if (!ss.length) return;
        if (ifs.length && !isForce) {
          ss[0] = (out.length ? 'Then if ' : 'If ') + ifs.join(' and ') + ', ' + low(ss[0]);
          ifs = [];
        } else if (out.length) ss[0] = (isForce ? 'Then, in any case, ' : 'Then ') + low(ss[0]);
        else if (isForce) ss[0] = 'In any case, ' + low(ss[0]);
        out.push(...ss);
      });
      if (ifs.length) out.push((out.length ? 'Then check that ' : 'Check that ') + ifs.join(' and '));
      return { sents: out };
    },
    combine: (n, ctx) => ({ sents: stmts(n.slice(1), ctx) }),
    if: (n, ctx) => {
      const out = ['If ' + cond(n[1], ctx) + ', ' + body(stmts([n[2]], ctx))];
      const e = stmts([n[3]], ctx);
      if (e.length) out.push('Otherwise, ' + body(e));
      return { sents: out };
    },
    forEach: (n, ctx) => {
      const S = R(n[1], ctx),
        lead =
          S.sg == null
            ? 'For ' + text(S)
            : S.noEach
              ? 'For each of ' + text(S)
              : S.single
                ? 'For ' + S.sg
                : 'For each ' + S.sg;
      return { sents: [lead + ': ' + body(stmts([n[2]], ctx))] };
    },
    forPicked: (n, ctx) => {
      const [, chooser, from, cnt, act] = n,
        S = R(from, ctx),
        N = R(cnt, ctx),
        what = N.lit === 1 ? '1 ' + (S.sg || text(S)) : fmt(N, 'num') + ' ' + (S.pl || text(S)),
        lead = chooser === 'foe' ? 'Your foe chooses ' : 'Choose ';
      return { sents: [lead + what + (N.lit === 1 ? ': ' : '; for each: ') + body(stmts([act], ctx))] };
    },
    chooseNow: (n, ctx) => CODE.choose(n, ctx),
    choose: (n, ctx) => {
      const who = n[1] === 'foe' ? 'Your foe chooses one' : 'Choose one';
      return {
        sents: [
          who +
            ' — ' +
            n
              .slice(2)
              .map(m => body(stmts([m], ctx)))
              .join(' • '),
        ],
      };
    },
    // a mode whose condition is always true (a literal) shows only what it does; else "if <cond>: <does>" (owner 2026-12-17)
    mode: (n, ctx) => {
      const c = R(n[1], ctx),
        does = body(stmts([n[2]], ctx));
      return { sents: [c.lit != null && c.lit !== 0 ? does : 'if ' + fmt(c, 'bare') + ': ' + does] };
    },
    repeat: (n, ctx) => {
      const N = R(n[1], ctx),
        times = N.lit != null ? N.lit + ' time' + (N.lit === 1 ? '' : 's') : '(' + text(N) + ') times';
      return { sents: ['Repeat ' + times + ': ' + body(stmts([n[2]], ctx))] };
    },
    secretly: (n, ctx) => ({
      sents: ['In secret (only ' + (n[1] === 'foe' ? 'your foe knows' : 'you know') + '): ' + body(stmts([n[2]], ctx))],
    }),
    loop: (n, ctx) => ({ sents: [up(body(stmts([n[1]], ctx))) + '; if all of that happened, repeat this'] }),
    force: (n, ctx) => {
      const ss = stmts([n[1]], ctx);
      if (ss.length) ss[0] = 'In any case, ' + low(ss[0]);
      return { sents: ss };
    },
    note: () => ({ sents: [] }),
    // meta: parameters, fallback, capsules, maps
    param: (n, ctx) => {
      const name = n[1];
      if (ctx.args && name in ctx.args) return ctx.args[name];
      if (ctx.matIt === name) return one('it', 'its', 'material');
      if (ctx.materials && ctx.materials.includes(name)) return one('material "' + name + '"', null, 'material');
      const p = (ctx.params || []).find(x => x.name === name);
      if (p && p.value != null) {
        // a declared target is written in full once, then "that summon"
        const isTarget = Array.isArray(p.value) && p.value[0] === 'target',
          ph = isTarget && ctx.seen && ctx.seen[name];
        if (ph) return one('that ' + ph.noun, null, ph.noun);
        const full = R(p.value, Object.assign({}, ctx, { args: null }));
        if (isTarget && full.single && ctx.seen) ctx.seen[name] = full;
        return full;
      }
      if (!p) return one('the noted ' + name); // kept by remember ("Note .. as .."): no parameter of the spell
      return Object.assign(one('the "' + name + '" parameter'), { empty: true });
    },
    orElse: (n, ctx) => {
      const a = R(n[1], ctx);
      if (ctx.acts && a.sents)
        return { sents: a.sents.concat(stmts([n[2]], ctx).map(x => 'If that did not happen, ' + low(x))) };
      return a.empty ? R(n[2], ctx) : a;
    },
    arg: (n, ctx) => num(n[1] + ' = ' + fmt(R(n[2], ctx), 'bare')),
    capsule: (n, ctx) => {
      const c = ctx.pool && ctx.pool[n[1]],
        d = ctx.depth || 0;
      if (!c || !c.defaultSpell || d >= MAX_CAPSULE) {
        const args = n.slice(2).map(x => fmt(R(x, ctx), 'bare'));
        return {
          sents: ['Cast the spell of "' + cardName(ctx, n[1]) + '"' + (args.length ? ' with ' + list(args) : '')],
        };
      }
      const args = {};
      for (const a of n.slice(2)) if (Array.isArray(a) && a[0] === 'arg') args[a[1]] = R(a[2], ctx);
      const inner = Object.assign({}, ctx, {
        args,
        params: c.defaultSpell.params,
        seen: {},
        depth: d + 1,
        materials: null,
        matIt: null,
      });
      return { sents: stmts(c.defaultSpell.effect, inner) };
    },
    // a check: its value, worded in place (the passed values as its parameters); with no pool, its name
    check: (n, ctx) => {
      const c = ctx.pool && ctx.pool[n[1]],
        d = ctx.depth || 0;
      if (!c || !c.defaultSpell || !(c.defaultSpell.effect || []).length || d >= MAX_CAPSULE)
        return num('the check "' + cardName(ctx, n[1]) + '"');
      const args = {};
      for (const a of n.slice(2)) if (Array.isArray(a) && a[0] === 'arg') args[a[1]] = R(a[2], ctx);
      return R(
        c.defaultSpell.effect[0],
        Object.assign({}, ctx, { args, params: c.defaultSpell.params, depth: d + 1, materials: null, matIt: null })
      );
    },
    map: (n, ctx) => {
      const lab = id => (NodeCatalog.byId[id] ? id : cardName(ctx, id));
      const D = R(n[3], ctx),
        tail = ' (with ' + lab(n[1]) + ' read as ' + lab(n[2]) + ')';
      if (D.sents)
        return { sents: D.sents.length ? D.sents.slice(0, -1).concat(D.sents[D.sents.length - 1] + tail) : [] };
      return num(fmt(D, 'bare') + tail);
    },
  };

  // ---- options -> a render context
  function context(opts, card, spell) {
    const o = opts || {},
      pool = {};
    for (const c of o.pool || []) if (c && c.id) pool[c.id] = c;
    const mats =
      card && card.frame === 'extraDeckUnit' && card.summonRule && spell && spell.kind === 'rule'
        ? (card.summonRule.materials || []).map(m => m.name)
        : null;
    return {
      pool,
      self: o.self || 'card', // a summoned card is the card itself (owner 2026-12-13): "this card"
      params: spell ? spell.params : null,
      seen: {}, // the target parameters already written in full
      materials: mats,
      depth: 0,
    };
  }

  function expr(n, opts) {
    const ph = R(n, context(opts));
    return ph.sents ? ph.sents.join('. ') : text(ph);
  }

  // one spell -> {kind, head: [..], body, text}
  const SUBJECT = /^(your foe|the |this |its? |each |one of |up to |target |\d|summons |foe |\(|…)/i; // not an order: "you may: .."
  const WHERE = {
    hand: 'in hand',
    board: 'on the board',
    support: 'beneath a main summon',
    gy: 'in the GY',
    exile: 'in exile',
    deck: 'in the deck',
    stack: 'on the stack',
  };
  const KIND = { activate: 'Activate', trigger: 'Trigger', passive: 'Passive' };
  // the untouched Summon node a summon frame's default spell starts with
  const plainSummon = (n, card) =>
    !!card && JSON.stringify([n]) === JSON.stringify(NodeCatalog.defaultEffect(card.frame));
  // the parts of a spell's text: {lead + clause (triggers), cond, cost: [..], eff: [sentences]}. The effect is read first: a target is
  // written in full there, "that summon" in the other parts (owner 2026-12-11: targets stay in the effect)
  function parts(s, card, ctx) {
    const ev = s.kind === 'trigger' || castsAsTrigger(s); // a default spell cast as a trigger (owner 2026-12-16) reads like one
    if (ev) ctx.eventObj = eventObj(s.when, ctx);
    const first = s.kind === 'default' && plainSummon((s.effect || [])[0], card),
      eff = first
        ? ['Summon the described ' + (card.frame === 'summonEnchantment' ? 'enchantment' : 'unit')].concat(
            stmts(s.effect.slice(1), ctx)
          )
        : stmts(s.effect, ctx),
      cost = stmts(s.cost, ctx);
    const e = !ev ? null : s.when ? event(s.when, ctx) : { lead: 'When', clause: EMPTY };
    return { event: e, cond: s.cond ? cond(s.cond, ctx) : null, cost, eff };
  }
  const castsAsTrigger = s => s.kind === 'default' && s.when !== undefined;
  const youMay = main => (SUBJECT.test(main) ? 'you may: ' : 'you may ');
  const sentences = eff => eff.map((x, i) => (i ? x : low(x))).join('. ') || 'do nothing';
  function heads(s, card) {
    const out = [];
    // a Value / Combat / Passing spell (owner 2026-12-18): no HP; the Value and Combat spells once per turn by rule
    if (s.role) out.push('no HP');
    else if (s.hp != null && s.kind !== 'default') out.push('HP ' + s.hp);
    if (s.oncePerTurn || s.role === 'value' || s.role === 'combat') out.push('once per turn');
    if (s.oneOrMore) out.push('once for one or more at a time');
    if (s.in && KIND[s.kind]) {
      const def = NodeCatalog.whereFor(card ? card.frame : 'spell');
      if (JSON.stringify(s.in) !== JSON.stringify(def.in)) out.push(s.in.map(p => WHERE[p] || p).join(' or '));
    }
    return out;
  }
  function spell(s, card, opts) {
    const ctx = context(opts, card, s);
    if (s.kind === 'rule') return rule(s, card, ctx);
    const head = [KIND[s.kind], s.name ? '"' + s.name + '"' : ''].filter(Boolean).concat(heads(s, card)),
      p = parts(s, card, ctx);
    let b;
    if (s.kind === 'passive') b = p.eff.map(up).join('. ');
    else {
      const main = (p.cost.length ? p.cost.map(low).join(', ') + '; ' : '') + sentences(p.eff);
      if (p.event)
        b =
          p.event.lead +
          ' ' +
          p.event.clause +
          ', ' +
          (p.cond ? 'if ' + p.cond + ', ' : '') +
          (castsAsTrigger(s) ? 'you may cast this card. ' + up(main) : (s.may ? youMay(main) : '') + main);
      else {
        b = (p.cond ? 'If ' + p.cond + ': ' : '') + main;
        if (s.speed && s.speed !== 'Slow') b = s.speed + '. ' + up(b);
      }
    }
    b = up(b) + (b ? '.' : '');
    return { kind: s.kind, head, body: b, text: head.length ? head.join(', ') + ': ' + b : b };
  }
  const material = (m, ctx) => (m.where ? fmt(R(m.where, Object.assign({}, ctx, { matIt: m.name })), 'bare') : 'any');
  function rule(s, card, ctx) {
    const out = [];
    if (s.condition) out.push('If ' + fmt(R(s.condition, ctx), 'bare'));
    for (const m of s.materials || []) out.push('Material "' + m.name + '": ' + material(m, ctx));
    const b = out.join('. ') + (out.length ? '.' : '');
    return { kind: 'rule', head: ['Summon rule'], body: b, text: 'Summon rule: ' + b };
  }

  // ---- the boxes the inspector draws, one per spell (owner 2026-12-11), plain data: {kind: default | activate | trigger | passive |
  // condition | materials, label, name, head: [speed, HP, ..], written: the written description or null, lines: the generated text as
  // [{k: when | if | cost | effect | mat, t}], nodes: NodeCatalog.treeLines}. A summon rule = a condition box and a materials box
  function spellBoxes(s, card, opts) {
    const ctx = context(opts, card, s),
      box = (kind, label, key, lines, o) =>
        Object.assign({ kind, label, name: '', head: [], written: s[key] ? s[key].text : null, lines }, o);
    if (s.kind === 'rule') {
      const out = [];
      if (s.condition)
        out.push(
          box('condition', 'Condition', 'desc', [{ k: 'if', t: up(fmt(R(s.condition, ctx), 'bare')) }], {
            nodes: NodeCatalog.treeLines(s, 'condition'),
          })
        );
      if ((s.materials || []).length)
        out.push(
          box(
            'materials',
            'Materials',
            'matDesc',
            s.materials.map(m => ({ k: 'mat', t: m.name + ': ' + material(m, ctx) })),
            { nodes: NodeCatalog.treeLines(s, 'materials') }
          )
        );
      return out;
    }
    const p = parts(s, card, ctx),
      lines = [];
    if (p.event) lines.push({ k: 'when', t: p.event.lead + ' ' + p.event.clause });
    if (p.cond) lines.push({ k: 'if', t: 'If ' + p.cond });
    if (p.cost.length) lines.push({ k: 'cost', t: 'Cost: ' + p.cost.map(low).join(', ') });
    const eff = s.kind === 'passive' ? p.eff.map(up).join('. ') || EMPTY : sentences(p.eff),
      main = (s.may ? youMay(eff) : '') + eff;
    if (castsAsTrigger(s)) lines[0].t += ', you may cast this card';
    lines.push({ k: 'effect', t: (lines.length ? 'Effect: ' + main : up(main)) + '.' });
    return [
      box(s.kind, KIND[s.kind] || 'Spell', 'desc', lines, {
        name: s.name || '',
        head: (s.speed ? [s.speed] : []).concat(heads(s, card)),
        nodes: NodeCatalog.treeLines(s),
      }),
    ];
  }
  // a card's boxes: the condition and materials first (an extra deck unit), then its spells. A token is never cast: no default spell
  // (spellList: the spells in that order, for the marks the engine puts on them: EngineView track)
  function spellList(c) {
    const list = [];
    if (c.frame === 'extraDeckUnit' && c.summonRule) list.push(c.summonRule);
    if (!c.token && c.defaultSpell && (c.defaultSpell.effect || []).length) list.push(c.defaultSpell);
    for (const l of ['activate', 'trigger', 'passive']) list.push(...(c[l] || []));
    return list;
  }
  const boxes = (c, opts) => spellList(c).flatMap(s => spellBoxes(s, c, opts));

  function card(c, opts) {
    const F = NodeCatalog,
      label = (c.token ? 'Lesser ' : '') + (F.FRAME_LABELS[c.frame] || c.frame),
      stats = [label + ((c.types || []).length ? ' — ' + c.types.join(', ') : '')];
    if (!c.token) stats.push('Spell HP ' + (c.spellHp || 0));
    if (F.POWER_FRAMES.includes(c.frame)) stats.push('Power ' + (c.summonPower || 0));
    if (F.SUMMON_FRAMES.includes(c.frame)) stats.push('HP ' + (c.summonHp || 0));
    const spells = [];
    if (c.defaultSpell && (c.defaultSpell.effect || []).length) spells.push(spell(c.defaultSpell, c, opts));
    if (c.frame === 'extraDeckUnit' && c.summonRule) spells.push(spell(c.summonRule, c, opts));
    for (const l of ['activate', 'trigger', 'passive']) for (const s of c[l] || []) spells.push(spell(s, c, opts));
    const typeLine = stats.join(' · ');
    return {
      name: c.name || c.id || '',
      typeLine,
      spells,
      text: [c.name || c.id || '', typeLine].concat(spells.map(s => s.text)).join('\n'),
    };
  }

  // catalog nodes with no text (a test keeps this empty)
  const missing = () => NodeCatalog.NODES.filter(d => !d.text && !CODE[d.id]).map(d => d.id);
  return { expr, spell, card, spellBoxes, boxes, spellList, missing, CODE: Object.keys(CODE) };
})();
