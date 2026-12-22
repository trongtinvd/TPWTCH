// card-builder.js - DEV ONLY: the Card Builder. A Vs Self game (js/screens/engine-vs.js, two clients, the Full
// Pool deck unshuffled for both, cfg.dev) runs on the left; the builder panel sits on the right
// (phone: it slides over the game, the tab on its edge shows / hides it). Shown in the main menu only on a dev host (localhost,
// 127.0.0.1, a file: page) or with ?dev in the address. Sections, top to bottom: 1 frame (Spell / Summon Enchantment / Summon Unit /
// Extra Deck Unit / Character), 2 frame panel, 3 spell builder (opens when a spell is selected), 4 nodes (by category), 5 actions. The card data and the node catalog are js/dev/node-catalog.js (pure, tested);
// this file is only the DOM. "Add to hand" gives the card to the game's manager (EngineManager.dev -> EngineHost.addCard -> the
// devAdd command, suite engine-builder): it joins the game's cards and that player's hand, the game stays a replay. A character
// (owner 2026-12-19) never goes in a hand: "Use as P1's / P2's avatar" starts a new game with the draft as that seat's avatar
// (EngineMatch.create avatarCard: it joins the game's cards the same way).
const CardBuilder = (function () {
  const C = NodeCatalog,
    DRAFT = 'tpw_cardBuilderDraft', // the card being edited survives a reload (Store = localStorage)
    FROM = 'tpw_cardBuilderFrom', // the id of the card file the draft was loaded from ('' = a new card)
    UNDO_MAX = 60;
  let root = null,
    body = null,
    card = null,
    sel = null, // the selected spell: its path in the card, ['defaultSpell'] | ['summonRule'] | ['activate', 0] | ...
    slot = null, // the selected slot of that spell: {path (inside the spell), type, append (a list's "+" row)}
    shown = false,
    fitOnly = true, // the node list shows only the nodes that fit the selected slot
    search = '',
    picked = null; // {path, file, url}: an art file picked from the computer, written to its path by Save
  const undo = [],
    folded = new Set(), // folded capsules and closed sections / categories (keys)
    enabled = () =>
      /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ||
      location.protocol === 'file:' ||
      /[?&]dev\b/.test(location.search);
  // ---- data helpers
  const getAt = (o, path) => path.reduce((x, k) => (x == null ? x : x[k]), o);
  const spell = () => (sel ? getAt(card, sel) : null);
  // the function mapped by the nearest addMap / passiveMap whose "to" holds this path, '' for none
  function mappedAround(sp, path) {
    for (let k = path.length - 1; k > 0; k--) {
      const n = path[k] === 3 && getAt(sp, path.slice(0, k));
      if (Array.isArray(n) && (n[0] === 'addMap' || n[0] === 'passiveMap')) return n[2] || '';
    }
    return '';
  }
  const kindOf = s => C.SPELL_KINDS[s.kind];
  const key = p => p.join('.');
  const samePath = (a, b) => !!a && !!b && key(a) === key(b);
  function save() {
    try {
      Store.set(DRAFT, JSON.stringify(card));
    } catch (e) {}
  }
  function snapshot() {
    undo.push(JSON.stringify({ card, sel, from: from() }));
    if (undo.length > UNDO_MAX) undo.shift();
  }
  function change(fn) {
    // every edit: undo point, the edit, save, redraw
    snapshot();
    fn();
    save();
    render();
  }
  function load() {
    try {
      const raw = Store.get(DRAFT);
      if (raw) {
        card = C.importCard(raw);
        return;
      }
    } catch (e) {
      console.warn('[builder] the saved draft could not be read: ' + e.message);
    }
    card = C.emptyCard();
  }
  // the spells a frame shows, with their labels
  function spellItems() {
    const out = [{ path: ['defaultSpell'], label: 'Default spell' }];
    if (card.frame === 'extraDeckUnit') out.push({ path: ['summonRule'], label: 'Summon rule', rule: true });
    for (const f in C.LISTS)
      card[f].forEach((s, i) =>
        out.push({
          path: [f, i],
          label: s.name || C.SPELL_KINDS[f].label + ' ' + (i + 1),
          list: f,
          role: card.frame === 'character' && s.role ? s.role : null, // a character's fixed Value / Combat / Passing spell
        })
      );
    return out;
  }
  // ---- errors, keyed by their path in the card (rows and spell items light up)
  let problems = [];
  const errAt = p => problems.some(e => e.level === 'error' && key(e.path) === key(p));
  const errUnder = p => problems.some(e => e.level === 'error' && key(e.path).startsWith(key(p)));
  // ---- DOM helpers
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = (text, fn, cls, title) => {
    const b = el('button', 'cb-btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    b.onclick = e => {
      e.stopPropagation();
      fn(e);
    };
    if (title) b.title = title;
    return b;
  };
  function field(label, input) {
    const w = el('label', 'cb-field');
    w.append(el('span', null, label), input);
    return w;
  }
  function input(type, value, onSet, attrs) {
    const i = el('input', 'cb-in');
    i.type = type;
    i.value = value;
    Object.assign(i, attrs || {});
    i.addEventListener('change', () => change(() => onSet(type === 'number' ? Math.trunc(+i.value || 0) : i.value)));
    return i;
  }
  function select(opts, value, onSet) {
    const s = el('select', 'cb-in');
    for (const o of opts) {
      const op = el('option', null, o);
      op.value = o;
      s.appendChild(op);
    }
    s.value = value;
    s.addEventListener('change', () => change(() => onSet(s.value)));
    return s;
  }
  function section(id, title, fill, opts = {}) {
    const s = el('section', 'cb-sec' + (opts.cls ? ' ' + opts.cls : ''));
    const closed = opts.closed != null ? opts.closed : folded.has('sec:' + id);
    const h = el('h3', 'cb-sec-h', (closed ? '▸ ' : '▾ ') + title);
    if (opts.closed == null)
      h.onclick = () => {
        folded.has('sec:' + id) ? folded.delete('sec:' + id) : folded.add('sec:' + id);
        render();
      };
    s.appendChild(h);
    if (!closed) {
      const b = el('div', 'cb-sec-b');
      fill(b);
      s.appendChild(b);
    } else if (opts.hint) s.appendChild(el('div', 'cb-hint', opts.hint));
    return s;
  }
  // ---- 1. frame
  function frameSection(b) {
    const row = el('div', 'cb-tabs');
    for (const f of C.FRAMES)
      row.appendChild(
        btn(
          C.FRAME_LABELS[f],
          () => change(() => setFrame(f)),
          card.frame === f ? 'on' : '',
          C.FRAME_LABELS[f] + ' frame'
        )
      );
    b.appendChild(row);
  }
  function setFrame(f) {
    // an untouched default spell and untouched spell places follow the frame; a locked default spell is reset (node-catalog.js)
    C.setFrame(card, f);
    sel = null;
    slot = null;
  }
  function checkbox(label, value, onSet, title) {
    const w = el('label', 'cb-check');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !!value;
    c.addEventListener('change', () => change(() => onSet(c.checked)));
    w.append(c, document.createTextNode(' ' + label));
    if (title) w.title = title;
    return w;
  }
  // ---- a text box with a drop down of suggestions (owner 2026-12-12: packs and types). items(query) -> [{value, alias?,
  // parent?, from?}] (TypeVocab.rank / suggest). Clicking a row or Enter on the highlighted one fills the box and commits it; a
  // typed text in no list is fine too (Enter or leaving the box commits it). The list lives on <html> like the panel, not in it, so
  // the panel's scrolling never cuts it and a redraw of the panel never leaves it behind.
  let sugBox = null;
  const closeSug = () => sugBox && (sugBox.remove(), (sugBox = null));
  function suggestInput(value, onSet, items, attrs) {
    const i = el('input', 'cb-in');
    i.type = 'text';
    i.value = value;
    i.autocomplete = 'off';
    Object.assign(i, attrs || {});
    let rows = [],
      at = -1,
      done = false; // committed: the redraw removes this box, and its blur must not commit it again
    const commit = () => {
      if (done) return;
      closeSug();
      const v = i.value.trim();
      if (v === String(value)) return;
      done = true;
      change(() => onSet(v));
    };
    const draw = () => {
      rows = items(i.value);
      at = Math.min(at, rows.length - 1);
      if (!rows.length || document.activeElement !== i) return closeSug();
      if (!sugBox) {
        sugBox = el('div', 'cb-sug');
        document.documentElement.appendChild(sugBox); // beside the panel, outside <body> (its transform would clip it)
      }
      const r = i.getBoundingClientRect(),
        below = innerHeight - r.bottom;
      sugBox.style.left = r.left + 'px';
      sugBox.style.width = Math.max(r.width, 220) + 'px';
      sugBox.style.maxHeight = Math.max(below, r.top) - 12 + 'px';
      if (below >= 160 || below >= r.top) ((sugBox.style.top = r.bottom + 2 + 'px'), (sugBox.style.bottom = ''));
      else ((sugBox.style.bottom = innerHeight - r.top + 2 + 'px'), (sugBox.style.top = ''));
      sugBox.replaceChildren(
        ...rows.map((x, k) => {
          const row = el('div', 'cb-sug-row' + (k === at ? ' on' : ''));
          row.appendChild(el('b', null, x.value));
          const note = [x.alias && '“' + x.alias + '”', x.parent && 'in ' + x.parent, x.from]
            .filter(Boolean)
            .join(' · ');
          if (note) row.appendChild(el('span', null, note));
          // pointerdown + preventDefault: the box keeps the focus, so it does not commit the half typed text first
          row.addEventListener('pointerdown', e => {
            e.preventDefault();
            i.value = x.value;
            commit();
          });
          return row;
        })
      );
      if (at >= 0) sugBox.children[at].scrollIntoView({ block: 'nearest' });
    };
    i.addEventListener('focus', () => ((at = -1), draw()));
    i.addEventListener('input', () => ((at = -1), draw()));
    i.addEventListener('blur', () => setTimeout(() => document.activeElement !== i && commit(), 0));
    i.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!rows.length) return;
        at =
          (at + (e.key === 'ArrowDown' ? 1 : rows.length - 1) + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % rows.length;
        draw();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (at >= 0 && rows[at]) i.value = rows[at].value;
        commit();
      } else if (e.key === 'Escape' && sugBox) {
        e.preventDefault();
        e.stopPropagation();
        closeSug();
      }
    });
    return i;
  }
  // every pack / type the cards use, for the suggestions
  const inUse = key => [...new Set(EngineCards.all().flatMap(c => c[key] || []))];
  // a list of texts on the card (packs, types): one box per text (empty it or press × to remove it), then a box to add one.
  // sug(query, the card's other texts) -> suggestions
  let listFocus = null; // after a redraw: [key, the box to focus again] (the add box: length)
  function listField(key, label, one, sug, hint) {
    const w = el('div', 'cb-field cb-list');
    w.appendChild(el('span', null, label));
    const list = card[key] || [],
      boxes = [],
      set = l => (card[key] = l);
    list.forEach((t, k) => {
      const row = el('div', 'cb-list-row');
      const i = suggestInput(
        t,
        v => {
          const next = (card[key] || []).slice();
          if (v) next[k] = v;
          else next.splice(k, 1);
          set(next);
        },
        q =>
          sug(
            q,
            list.filter((_, j) => j !== k)
          )
      );
      row.append(
        i,
        btn('×', () => change(() => set((card[key] || []).filter((_, j) => j !== k))), 'cb-x', 'Remove this ' + one)
      );
      boxes.push(i);
      w.appendChild(row);
    });
    const add = suggestInput(
      '',
      v => {
        if (!v) return;
        if (!(card[key] || []).includes(v)) set((card[key] || []).concat(v));
        listFocus = [key, (card[key] || []).length]; // keep typing: the next add box
      },
      q => sug(q, list),
      { placeholder: list.length ? 'Add another ' + one : hint }
    );
    boxes.push(add);
    w.appendChild(add);
    if (listFocus && listFocus[0] === key) {
      const k = listFocus[1];
      listFocus = null;
      setTimeout(() => boxes[k] && boxes[k].isConnected && boxes[k].focus(), 0);
    }
    return w;
  }
  // ---- 2. frame panel
  function framePanel(b) {
    const top = el('div', 'cb-nums');
    top.appendChild(
      field(
        'Id',
        input('text', card.id, v => (card.id = v.trim()), { placeholder: '35_fire_ball (empty: made on Save)' })
      )
    );
    top.appendChild(
      field(
        'Name',
        input('text', card.name, v => (card.name = v), { placeholder: 'Card name' })
      )
    );
    b.appendChild(top);
    b.appendChild(
      listField(
        'packs',
        'Packs',
        'pack',
        (q, have) =>
          TypeVocab.rank(
            q,
            inUse('packs').filter(p => !have.includes(p)),
            30
          ),
        'No pack: type a new one or pick one'
      )
    );
    // the art: one path, a GLB (or a PNG). Any size fits (CardArt scales it). Pick one of the files the cards use, type a path, or
    // pick a file from the computer: Save writes it to assets/3dModels/cards/ (a PNG: assets/cardArt/)
    const art = el('div', 'cb-art');
    const p = input('text', card.art, v => (card.art = v.trim()), {
      placeholder: 'assets/3dModels/cards/' + (card.id || 'id') + '.glb',
    });
    p.setAttribute('list', 'cbModels');
    const dl = el('datalist');
    dl.id = 'cbModels';
    [...new Set(EngineCards.all().map(c => c.art))]
      .filter(Boolean)
      .sort()
      .forEach(m => dl.appendChild(Object.assign(el('option'), { value: m })));
    art.append(dl, field('Art (GLB / PNG)', p));
    const f = el('input');
    f.type = 'file';
    f.accept = '.glb,.gltf,.png';
    f.className = 'cb-file';
    f.onchange = () => {
      const file = f.files[0];
      if (!file) return;
      const png = /\.png$/i.test(file.name);
      picked = {
        path: (png ? 'assets/cardArt/' : 'assets/3dModels/cards/') + file.name,
        file,
        url: URL.createObjectURL(file) + (png ? '#.png' : '#.glb'),
      };
      change(() => (card.art = picked.path));
    };
    art.appendChild(field('Pick a file', f));
    // the preview: the picture the game shows (lists, inspector, card face), drawn again when the file arrives
    const src = picked && picked.path === card.art ? picked.url : card.art;
    if (src) {
      const img = el('img', 'cb-art-img'),
        note = el('div', 'cb-art-note'),
        show = () => {
          const st = CardArt.state(src);
          img.src = artCanvas({ id: 'cb-preview:' + src, art: src }).toDataURL();
          note.textContent =
            st === 'bad'
              ? 'Not found or not a model: the game shows the placeholder.'
              : st === 'ok'
                ? src === card.art
                  ? ''
                  : 'Picked: Save copies it to ' + card.art
                : 'Loading…';
        };
      img.alt = '';
      show();
      if (CardArt.state(src) !== 'ok' && CardArt.state(src) !== 'bad')
        CardArt.load(src).then(() => (delete artCache['cb-preview:' + src], img.isConnected && show()));
      art.append(img, note);
    }
    b.appendChild(art);
    b.appendChild(
      listField(
        'types',
        'Types (species, jobs, titles ..)',
        'type',
        (q, have) => TypeVocab.suggest(q, { used: inUse('types'), have }),
        'Add a type: type to search, e.g. dog, wolf, knight'
      )
    );
    const nums = el('div', 'cb-nums');
    if (card.frame === 'character') {
      // a character (owner 2026-12-19): its starting life and its race numbers (the turn order race); no spell HP (never cast)
      const race = card.race || (card.race = { distance: 0, speed: 1, acceleration: 0 });
      nums.appendChild(
        field(
          'Life',
          input('number', card.life, v => (card.life = Math.max(0, v)), { min: 0 })
        )
      );
      for (const [k, label] of [
        ['distance', 'Race distance'],
        ['speed', 'Race speed'],
        ['acceleration', 'Race acceleration'],
      ])
        nums.appendChild(
          field(
            label,
            input('number', race[k], v => (race[k] = v))
          )
        );
    } else
      nums.appendChild(
        field(
          'Spell HP',
          input('number', card.spellHp, v => (card.spellHp = Math.max(0, v)), { min: 0 })
        )
      );
    if (C.SUMMON_FRAMES.includes(card.frame))
      nums.appendChild(
        field(
          'Summon HP',
          input('number', card.summonHp, v => (card.summonHp = Math.max(0, v)), { min: 0 })
        )
      );
    if (C.POWER_FRAMES.includes(card.frame))
      nums.appendChild(
        field(
          'Summon power',
          input('number', card.summonPower, v => (card.summonPower = Math.max(0, v)), { min: 0 })
        )
      );
    b.appendChild(nums);
    if (C.TOKEN_FRAMES.includes(card.frame))
      b.appendChild(
        checkbox(
          'Token (Lesser Summon, not deckable)',
          card.token,
          v => (card.token = v),
          'Looked up by summonLesserUnit / summonLesserEnchantment with this id'
        )
      );
    b.appendChild(
      checkbox(
        'Capsule only (not deckable)',
        !!card.capsule,
        v => (v ? (card.capsule = true) : delete card.capsule),
        'Only used by capsule nodes and spellsOf maps (amass, Back in 1 turn): never in a deck'
      )
    );
    // the spells: click one to edit it in section 3
    const items = spellItems();
    const group = (title, list) => {
      const g = el('div', 'cb-spells');
      g.appendChild(el('div', 'cb-spells-h', title));
      items
        .filter(it =>
          list === 'role'
            ? !!it.role
            : !it.role && (it.list || null) === list && (list || !!it.rule === title.startsWith('Summon rule'))
        )
        .forEach(it => g.appendChild(spellItem(it)));
      if (list && list !== 'role')
        g.appendChild(
          btn('+ Add ' + C.LISTS[list] + ' spell', () =>
            change(() => {
              card[list].push(C.newSpell(list, card.frame));
              sel = [list, card[list].length - 1];
              slot = firstSlot();
            })
          )
        );
      b.appendChild(g);
    };
    if (card.frame === 'character') group('Value / Combat / Passing spells (one of each)', 'role');
    else group(C.LOCKED[card.frame] ? 'Default spell (locked to ' + C.LOCKED[card.frame] + ')' : 'Default spell', null);
    if (card.frame === 'extraDeckUnit') group('Summon rule (condition, materials)', null);
    group('Activate spells', 'activate');
    group('Trigger spells', 'trigger');
    group('Passive spells', 'passive');
  }
  function spellItem(it) {
    const s = getAt(card, it.path),
      row = el(
        'div',
        'cb-spell sp-' +
          (it.rule ? 'condition' : s.kind) +
          (samePath(sel, it.path) ? ' on' : '') +
          (errUnder(it.path) ? ' bad' : '')
      );
    row.appendChild(el('span', 'cb-spell-n', it.label));
    const first = it.rule ? s.condition : s.effect[0],
      where = s.in ? ' · in ' + s.in.join('/') : '';
    row.appendChild(
      el(
        'span',
        'cb-spell-s',
        (first
          ? C.byId[first[0]]
            ? C.byId[first[0]].label
            : first[0]
          : it.rule
            ? s.materials.length + ' material(s)'
            : 'empty') + where
      )
    );
    row.onclick = () => {
      sel = samePath(sel, it.path) ? null : it.path;
      slot = sel ? firstSlot() : null;
      render();
    };
    if (it.list && !it.role) {
      const i = it.path[1];
      row.appendChild(
        btn(
          '✕',
          () =>
            change(() => {
              card[it.list].splice(i, 1);
              sel = null;
              slot = null;
            }),
          'cb-x',
          'Delete this spell'
        )
      );
    }
    return row;
  }
  // ---- 3. spell builder: the spell as code, one node per line, read top to bottom
  let line = 0;
  function spellSection(b) {
    const s = spell(),
      k = kindOf(s);
    line = 0;
    const head = el('div', 'cb-shead');
    head.appendChild(el('b', null, k.label));
    if (k.rule) return ruleSection(b, s, head);
    if (k.where)
      head.appendChild(
        input('text', s.name, v => (s.name = v), { placeholder: 'Spell name', className: 'cb-in cb-sname' })
      );
    if (k.speeds)
      head.appendChild(
        field(
          'Speed',
          select(k.speeds, s.speed, v => (s.speed = v))
        )
      );
    if (k.hp)
      head.appendChild(
        field(
          'HP',
          input('number', s.hp, v => (s.hp = Math.max(0, v)), { min: 0 })
        )
      );
    else if (!k.noStack) head.appendChild(el('span', 'cb-dim', 'HP ' + card.spellHp + ' (spell HP)'));
    if (k.once) head.appendChild(checkbox('once per turn', s.oncePerTurn, v => (s.oncePerTurn = v)));
    if (k.may) head.appendChild(checkbox('may (optional)', s.may, v => (s.may = v), 'Off = must'));
    // a default spell cast as a trigger (owner 2026-12-16): a "when" slot; the card is cast only when that event happens
    if (s.kind === 'default')
      head.appendChild(
        checkbox(
          'cast as a trigger',
          C.castsAsTrigger(s),
          v => {
            if (v) s.when = null;
            else {
              delete s.when;
              delete s.oneOrMore;
            }
          },
          'On = the card is cast only when its event happens (optional), never the usual way'
        )
      );
    if (k.when || C.castsAsTrigger(s))
      head.appendChild(
        checkbox(
          'one or more',
          !!s.oneOrMore,
          v => (v ? (s.oneOrMore = true) : delete s.oneOrMore),
          'On = once for all its events until the triggers go on the stack (a mill of 5 sets it off once)'
        )
      );
    b.appendChild(head);
    if (k.where) {
      // where the spell works: in these places (a summoned card is the card itself, owner 2026-12-13: no "on" any more)
      const w = el('div', 'cb-shead');
      w.appendChild(el('span', 'cb-dim', 'in:'));
      for (const z of C.IN)
        w.appendChild(checkbox(z, s.in.includes(z), v => (s.in = C.IN.filter(x => (x === z ? v : s.in.includes(x))))));
      b.appendChild(w);
    }
    const code = el('div', 'cb-code');
    if (k.when || C.castsAsTrigger(s)) part(code, 'when', () => rowsFor(code, s.when, ['when'], 'event', 0));
    if (!k.noStack) {
      // a trigger's condition is its event's "if" (owner 2026-12-14)
      if (!k.when) part(code, 'if', () => rowsFor(code, s.cond, ['cond'], 'num', 0, { opt: true }));
      part(code, 'cost', () => listRows(code, s.cost, ['cost'], 'action', 0));
    }
    if (k.params) part(code, 'params', () => namedRows(code, s.params, 'params', 'value', 'any', 'parameter'));
    const locked = sel[0] === 'defaultSpell' && C.LOCKED[card.frame];
    part(code, k.noStack ? 'passive' : locked ? 'do (starts locked)' : 'do', () =>
      listRows(code, s.effect, ['effect'], k.stmt, 0, locked && s.effect.length && s.effect[0][0] === locked)
    );
    b.appendChild(code);
    descRow(b, s, 'desc', 'Description');
    b.appendChild(
      el(
        'div',
        'cb-hint',
        'Click a "+" slot (or a node to replace it), then a node below. Drag a node onto a slot works too. "if" stays empty = always. Read a parameter with "param".'
      )
    );
  }
  // the written description of the selected spell (optional); greyed in the empty box: the generated text, shown without one
  function descRow(b, s, k, label) {
    const kind = s.kind !== 'rule' ? s.kind : k === 'matDesc' ? 'materials' : 'condition',
      w = el('div', 'cb-desc sp-' + kind),
      t = el('textarea', 'cb-in'),
      old = C.outdated(card).some(p => samePath(p, sel.concat(k)));
    let gen = '';
    try {
      const x = EngineText.spellBoxes(s, card, { pool: EngineCards.all() }).find(y => y.kind === kind);
      gen = x ? x.lines.map(l => l.t).join('\n') : '';
    } catch (e) {
      gen = ''; // a draft the text cannot read yet
    }
    t.value = s[k] ? s[k].text : '';
    t.placeholder = gen || 'What the spell does, in your words';
    t.rows = Math.max(3, (t.value || gen).split('\n').length + 1);
    t.addEventListener('change', () => change(() => C.setDesc(s, k, t.value)));
    w.append(field(label + ' (optional, line breaks are kept)', t));
    if (old) {
      const n = el('div', 'cb-old', 'The nodes changed after this was written. Change the text, or: ');
      n.appendChild(
        btn('Still right', () => change(() => C.setDesc(s, k, s[k].text)), '', 'The text fits the new nodes')
      );
      w.appendChild(n);
      w.appendChild(el('div', 'cb-hint cb-gen', 'Generated now:\n' + gen));
    }
    b.appendChild(w);
  }
  // the summon rule of an extra deck unit: a condition (checked when cast) and one predicate per material slot
  function ruleSection(b, s, head) {
    b.appendChild(head);
    const code = el('div', 'cb-code');
    part(code, 'condition', () => rowsFor(code, s.condition, ['condition'], 'num', 0, { opt: true }));
    part(code, 'materials', () => namedRows(code, s.materials, 'materials', 'where', 'num', 'material slot'));
    b.appendChild(code);
    descRow(b, s, 'desc', 'Condition description');
    descRow(b, s, 'matDesc', 'Materials description');
    b.appendChild(
      el(
        'div',
        'cb-hint',
        'Conditions only read the game. "where" says what the material is: param(a); a slot may read the slots before it. The fusion card says where materials come from and what happens to them.'
      )
    );
  }
  // a list of {name, <field>: node}: the spell's parameters, the rule's material slots
  function namedRows(code, list, at, fieldName, type, what) {
    list.forEach((it, i) => {
      const r = rowEl(0);
      r.appendChild(
        input('text', it.name, v => (it.name = v.trim()), {
          placeholder: what + ' name',
          className: 'cb-in cb-lit' + (errAt(sel.concat(at, i, 'name')) ? ' bad' : ''),
        })
      );
      const tools = el('span', 'cb-tools');
      tools.appendChild(btn('✕', () => change(() => (list.splice(i, 1), (slot = null))), 'cb-tool', 'Delete'));
      r.appendChild(tools);
      code.appendChild(r);
      rowsFor(code, it[fieldName], [at, i, fieldName], type, 1, { label: fieldName });
    });
    const r = rowEl(0);
    r.appendChild(
      btn('+ ' + what, () =>
        change(() => {
          const names = list.map(x => x.name),
            base = at === 'materials' ? 'abcdefghij' : null;
          let n = base ? [...base].find(c => !names.includes(c)) || 'm' + list.length : 'p' + (list.length + 1);
          list.push({ name: n, [fieldName]: null });
          slot = { path: [at, list.length - 1, fieldName], type, append: false };
        })
      )
    );
    code.appendChild(r);
  }
  function part(code, label, fill) {
    code.appendChild(el('div', 'cb-part', label + ':'));
    fill();
  }
  function rowEl(depth) {
    const r = el('div', 'cb-row');
    r.appendChild(el('span', 'cb-ln', String(++line)));
    const ind = el('span', 'cb-ind');
    ind.style.width = depth * 14 + 'px';
    r.appendChild(ind);
    return r;
  }
  // a "+" slot: empty single slot or a list's append row
  function slotRow(code, path, type, depth, label, append, opt) {
    const r = rowEl(depth);
    if (label) r.appendChild(el('span', 'cb-arg', label + ':'));
    const on = slot && samePath(slot.path, path) && !!slot.append === !!append;
    const b = el(
      'span',
      'cb-slot' + (on ? ' on' : '') + (errAt(sel.concat(path)) && !append ? ' bad' : ''),
      (append ? '+ ' : '\u25cb ') + type + (opt ? ' (optional)' : '')
    );
    b.dataset.type = type;
    b.onclick = () => {
      slot = { path, type, append };
      render();
    };
    // drop a node from section 4 here
    b.addEventListener('dragover', e => {
      if (C.accepts(type, (C.byId[dragId] || {}).ret)) e.preventDefault();
    });
    b.addEventListener('drop', e => {
      e.preventDefault();
      slot = { path, type, append };
      insert(dragId);
    });
    r.appendChild(b);
    code.appendChild(r);
  }
  // lockFirst: the first statement is the frame's locked Summon node (no edit, move or delete); more may follow
  function listRows(code, list, path, type, depth, lockFirst) {
    list.forEach((n, i) =>
      rowsFor(code, n, path.concat(i), type, depth, lockFirst && i === 0 ? { locked: true } : { inList: true })
    );
    slotRow(code, path, type, depth, null, true);
  }
  function rowsFor(code, node, path, type, depth, o = {}) {
    if (node == null) return slotRow(code, path, type, depth, o.label, false, o.opt);
    const d = C.byId[node[0]];
    const r = rowEl(depth);
    if (o.label) r.appendChild(el('span', 'cb-arg', o.label + ':'));
    const chip = el(
      'span',
      'cb-node cat-' +
        (d ? d.cat : 'bad') +
        (slot && !slot.append && samePath(slot.path, path) ? ' on' : '') +
        (errAt(sel.concat(path)) ? ' bad' : ''),
      d ? d.label : node[0] + ' ?'
    );
    chip.title = d ? d.doc + (o.locked ? ' (locked by the frame)' : '') : 'unknown node';
    if (!o.locked)
      chip.onclick = () => {
        slot = { path, type, append: false };
        render();
      };
    r.appendChild(chip);
    const sp = spell();
    if (d) {
      // the inline arguments (choices and literals) on the node's own line
      for (let i = 1; i < node.length || i <= d.args.length; i++) {
        const a = C.argAt(d, i);
        if (!a || a.kind === 'slot') continue;
        const at = path.concat(i);
        // callArg: one of the arguments of the function that is mapped around it (owner 2026-12-22)
        const names = node[0] === 'callArg' ? C.argNames(mappedAround(sp, path)) : [],
          opts = a.kind === 'enum' ? a.opts : names.length ? [...new Set(names.concat(node[i] || []))] : null;
        if (opts) {
          const s = select(opts, node[i], v => (getAt(sp, path)[i] = v));
          s.title = a.n;
          r.appendChild(s);
        } else {
          const inp = input(
            a.t === 'num' ? 'number' : 'text',
            node[i] == null ? '' : node[i],
            v => (getAt(sp, path)[i] = v),
            {
              placeholder: a.n,
              className: 'cb-in cb-lit' + (errAt(sel.concat(at)) ? ' bad' : ''),
            }
          );
          inp.title = a.n;
          r.appendChild(inp);
        }
      }
      if (node[0] === 'capsule') {
        const f = folded.has('cap:' + key(sel.concat(path)));
        r.appendChild(
          btn(
            f ? '▸' : '▾',
            () => {
              const k = 'cap:' + key(sel.concat(path));
              folded.has(k) ? folded.delete(k) : folded.add(k);
              render();
            },
            'cb-tool',
            f ? 'Unfold' : 'Fold'
          )
        );
      }
    }
    // the row's tools: move up / down in its list, delete
    const tools = el('span', 'cb-tools'),
      movable = o.inList || o.rest;
    if (movable) {
      tools.appendChild(btn('↑', () => change(() => moveNode(path, -1)), 'cb-tool', 'Move up'));
      tools.appendChild(btn('↓', () => change(() => moveNode(path, 1)), 'cb-tool', 'Move down'));
    }
    if (o.locked) tools.appendChild(el('span', 'cb-dim', '🔒'));
    else tools.appendChild(btn('✕', () => change(() => removeNode(path, movable)), 'cb-tool', 'Delete'));
    r.appendChild(tools);
    code.appendChild(r);
    if (!d || (node[0] === 'capsule' && folded.has('cap:' + key(sel.concat(path))))) return;
    // the child nodes, one level deeper
    for (let i = 1; i <= Math.max(node.length - 1, d.args.length); i++) {
      const a = C.argAt(d, i);
      if (!a || a.kind !== 'slot') continue;
      if (a.rest) {
        for (let j = i; j < node.length; j++)
          rowsFor(code, node[j], path.concat(j), a.t, depth + 1, { label: a.n, rest: true });
        slotRow(code, path, a.t, depth + 1, a.n, true);
        break;
      }
      rowsFor(code, node[i], path.concat(i), a.t, depth + 1, { label: a.n, opt: a.opt });
    }
  }
  function moveNode(path, dir) {
    const sp = spell(),
      list = getAt(sp, path.slice(0, -1)),
      i = path[path.length - 1],
      j = i + dir,
      min =
        Array.isArray(list) && typeof list[0] === 'string'
          ? firstRest(list) // a node's rest part starts after its fixed args
          : path.length === 2 && path[0] === 'effect' && sel[0] === 'defaultSpell' && C.LOCKED[card.frame]
            ? 1 // nothing moves above the locked Summon node
            : 0;
    if (j < min || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    if (slot && samePath(slot.path, path)) slot.path = path.slice(0, -1).concat(j);
  }
  const firstRest = node => C.byId[node[0]].args.findIndex(a => a.rest) + 1;
  function removeNode(path, inList) {
    const sp = spell(),
      parent = getAt(sp, path.slice(0, -1)),
      i = path[path.length - 1];
    if (inList) parent.splice(i, 1);
    else if (path.length === 1) sp[path[0]] = null;
    else parent[i] = null;
    slot = null;
  }
  // put a node from the catalog at the selected slot (append to a list, fill a slot, or replace a node)
  function insert(id) {
    const d = C.byId[id],
      sp = spell();
    if (!d || !slot || !sp || !C.accepts(slot.type, d.ret)) return;
    change(() => {
      const n = C.make(id);
      let at;
      if (slot.append) {
        const list = getAt(sp, slot.path);
        list.push(n);
        at = slot.path.concat(list.length - 1);
      } else {
        if (slot.path.length === 1) sp[slot.path[0]] = n;
        else getAt(sp, slot.path.slice(0, -1))[slot.path[slot.path.length - 1]] = n;
        at = slot.path;
      }
      // next: the new node's first empty slot, else the next empty slot below it, else keep adding to the same list
      slot = emptyIn(n, at) || nextEmpty(sp, at) || (slot.append ? slot : null);
    });
  }
  function emptyIn(node, path) {
    const d = C.byId[node[0]];
    for (let i = 1; i <= d.args.length; i++) {
      const a = d.args[i - 1];
      if (a.kind !== 'slot') continue;
      if (a.rest) return { path, type: a.t, append: true };
      if (a.opt) continue;
      if (node[i] == null) return { path: path.concat(i), type: a.t, append: false };
      const deeper = emptyIn(node[i], path.concat(i));
      if (deeper) return deeper;
    }
    return null;
  }
  // the spell's nodes and empty (required) slots in reading order, top to bottom
  function order(sp) {
    const k = kindOf(sp),
      out = [];
    const visit = (n, path, type, opt) => {
      if (n == null) {
        if (!opt) out.push({ path, type, append: false, empty: true });
        return;
      }
      out.push({ path });
      const d = C.byId[n[0]];
      if (!d) return;
      for (let i = 1; i <= d.args.length; i++) {
        const a = d.args[i - 1];
        if (a.kind !== 'slot') continue;
        if (a.rest) {
          for (let j = i; j < n.length; j++) visit(n[j], path.concat(j), a.t);
          break;
        }
        visit(n[i], path.concat(i), a.t, a.opt);
      }
    };
    if (k.rule) {
      visit(sp.condition, ['condition'], 'num', true);
      sp.materials.forEach((m, i) => visit(m.where, ['materials', i, 'where'], 'num'));
      return out;
    }
    if (k.when || C.castsAsTrigger(sp)) visit(sp.when, ['when'], 'event');
    if (!k.noStack) {
      visit(sp.cond, ['cond'], 'num', true);
      sp.cost.forEach((n, i) => visit(n, ['cost', i], 'action'));
    }
    if (k.params) sp.params.forEach((p, i) => visit(p.value, ['params', i, 'value'], 'any'));
    sp.effect.forEach((n, i) => visit(n, ['effect', i], k.stmt));
    return out;
  }
  function nextEmpty(sp, at) {
    const list = order(sp),
      i = list.findIndex(e => !e.empty && samePath(e.path, at)),
      e = list.slice(i + 1).find(x => x.empty);
    return e ? { path: e.path, type: e.type, append: false } : null;
  }
  function firstSlot() {
    const s = spell();
    if (!s) return null;
    const k = kindOf(s);
    if (k.rule) return s.condition == null ? { path: ['condition'], type: 'num', append: false } : null;
    if ((k.when || C.castsAsTrigger(s)) && s.when == null) return { path: ['when'], type: 'event', append: false };
    return { path: ['effect'], type: k.stmt, append: true };
  }
  // ---- 4. nodes
  let dragId = null;
  function nodeSection(b) {
    const top = el('div', 'cb-ntop');
    const q = el('input', 'cb-in');
    q.type = 'search';
    q.placeholder = 'Search nodes';
    q.value = search;
    q.oninput = () => {
      search = q.value;
      renderNodes(list);
    };
    const fit = el('label', 'cb-check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = fitOnly;
    cb.onchange = () => {
      fitOnly = cb.checked;
      renderNodes(list);
    };
    fit.append(cb, document.createTextNode(' only nodes that fit'));
    top.append(q, fit);
    b.appendChild(top);
    b.appendChild(
      el(
        'div',
        'cb-hint',
        slot ? 'Slot: ' + slot.type + (slot.append ? ' (add a line)' : '') : 'Select a slot in the spell first.'
      )
    );
    const list = el('div');
    b.appendChild(list);
    renderNodes(list);
  }
  function sig(d) {
    return (
      d.id +
      '(' +
      d.args
        .map(
          a =>
            a.n + ': ' + (a.kind === 'enum' ? a.opts.join('|') : a.kind === 'lit' ? a.t : a.t) + (a.rest ? '...' : '')
        )
        .join(', ') +
      ') → ' +
      d.ret +
      '\n' +
      d.doc
    );
  }
  function renderNodes(list) {
    list.textContent = '';
    const q = search.trim().toLowerCase();
    for (const cat of C.CATS) {
      const nodes = C.NODES.filter(
        n =>
          n.cat === cat.id &&
          (!q || (n.label + ' ' + n.id + ' ' + n.doc).toLowerCase().includes(q)) &&
          (!fitOnly || !slot || C.accepts(slot.type, n.ret))
      );
      if (!nodes.length) continue;
      const fk = 'cat:' + cat.id,
        closed = folded.has(fk) && !q;
      const h = el('div', 'cb-cat-h cat-' + cat.id, (closed ? '▸ ' : '▾ ') + cat.label + ' (' + nodes.length + ')');
      h.title = cat.doc;
      h.onclick = () => {
        folded.has(fk) ? folded.delete(fk) : folded.add(fk);
        renderNodes(list);
      };
      list.appendChild(h);
      if (closed) continue;
      const g = el('div', 'cb-cat');
      for (const n of nodes) {
        const ok = !!slot && C.accepts(slot.type, n.ret);
        const b = btn(n.label, () => insert(n.id), 'cb-nbtn cat-' + n.cat, sig(n));
        b.disabled = !ok;
        b.draggable = true;
        b.addEventListener('dragstart', e => {
          dragId = n.id;
          e.dataTransfer.setData('text/plain', n.id);
        });
        g.appendChild(b);
      }
      list.appendChild(g);
    }
  }
  // ---- 5. actions
  function actionSection(b) {
    const row = el('div', 'cb-actions');
    const game = typeof EngineVs !== 'undefined' && EngineVs.isOpen() && EngineVs.manager,
      adds = [0, 1].map(seat => {
        const b = btn(
          'Add to ' + (game ? game.game.names[seat] : 'Player ' + (seat + 1)) + "'s hand",
          () => addToHand(seat),
          'cb-go',
          card.frame === 'extraDeckUnit'
            ? "Put this card in that player's extra deck"
            : "Put this card in that player's hand (a changed card plays under an id of its own)"
        );
        b.disabled = !game || card.token;
        return b;
      });
    // a character: the avatar buttons instead (owner 2026-12-19), greyed until the draft is a complete character
    const ready = card.frame === 'character' && !C.notReady(C.exportCard(card)).length,
      avs = [0, 1].map(seat => {
        const b = btn(
          'Use as P' + (seat + 1) + "'s avatar",
          () => useAsAvatar(seat),
          'cb-go',
          'Start a new game with this character as Player ' + (seat + 1) + "'s avatar"
        );
        b.disabled = !ready;
        return b;
      });
    row.append(
      ...(card.frame === 'character' ? avs : adds),
      btn('Export JSON', exportJson, '', 'Download the draft as JSON (also copied to the clipboard)'),
      btn('Load card', pickCard, '', 'Load an existing card, to change it or as a copy'),
      btn('Save card', saveCard, '', 'Write the card to its file in the cards folder (cards/<id>.json)'),
      btn('Import', importFile, '', 'Open a .json card file'),
      btn('Paste JSON', importPaste, '', 'Paste a card JSON'),
      btn('New card', () =>
        confirmBox('Start a new card? The current one is lost (export it first).', 'New card', 'Cancel').then(
          ok => ok && change(() => ((card = C.emptyCard()), (sel = null), (slot = null), setFrom('')))
        )
      )
    );
    b.appendChild(row);
    if (card.frame === 'character')
      b.appendChild(
        el(
          'div',
          'cb-hint',
          ready
            ? 'A character never goes in a hand: the avatar buttons start a new game with it.'
            : 'The avatar buttons work once the character is complete (see below).'
        )
      );
    else if (card.token) b.appendChild(el('div', 'cb-hint', 'A Lesser Summon (token) card never goes in a hand.'));
    else if (!(typeof EngineVs !== 'undefined' && EngineVs.isOpen()))
      b.appendChild(el('div', 'cb-hint', '"Add to hand" needs the game on the left (it has ended).'));
    // what is still wrong or missing
    const errs = problems.filter(e => e.level === 'error'),
      empty = problems.filter(e => e.level === 'empty'),
      warns = problems.filter(e => e.level === 'warn'); // allowed, but probably a mistake (owner 2026-12-14)
    const v = el('div', 'cb-valid ' + (errs.length ? 'bad' : empty.length || warns.length ? 'warn' : 'ok'));
    v.textContent = errs.length
      ? errs.length + ' error(s)'
      : empty.length || warns.length
        ? 'No error' +
          (empty.length ? ', ' + empty.length + ' empty slot(s)' : '') +
          (warns.length ? ', ' + warns.length + ' warning(s)' : '')
        : 'The card is complete';
    b.appendChild(v);
    const ul = el('ul', 'cb-plist');
    errs
      .concat(empty, warns)
      .slice(0, 12)
      .forEach(e => ul.appendChild(el('li', e.level, key(e.path) + ': ' + e.msg)));
    b.appendChild(ul);
    // its own nodes changed, or a capsule card it reads (live reference, owner 2026-12-15): write the text again to clear it
    C.outdatedWhy(card).forEach(x =>
      b.appendChild(
        el(
          'div',
          'cb-old',
          'Description outdated: ' +
            key(x.path) +
            ' (' +
            [x.nodes ? 'its nodes changed' : '']
              .concat(x.caps.map(id => 'capsule ' + ((EngineCards.get(id) || {}).name || id) + ' changed'))
              .filter(Boolean)
              .join('; ') +
            ')'
        )
      )
    );
  }
  // ---- the card files (cards/<id>.json): load one to change it or as a copy, save the draft over its file or as a new one
  const from = () => Store.get(FROM) || '',
    setFrom = id => Store.set(FROM, id);
  const tell = msg => confirmBox(msg, 'OK', 'Close');
  // nothing is lost by dropping the draft: it is empty, or the same as its card file
  function unchanged() {
    const now = C.cardJson(card),
      file = EngineCards.get(card.id);
    return C.FRAMES.some(f => now === C.cardJson(C.setFrame(C.emptyCard(), f))) || (!!file && now === C.cardJson(file));
  }
  function loadCard(id, copy) {
    const c = EngineCards.get(id);
    if (copy) {
      c.name += ' copy';
      c.id = EngineCards.newId(c.name);
    }
    const go = () =>
      change(() => {
        card = c;
        sel = slot = picked = null;
        setFrom(copy ? '' : id);
      });
    if (unchanged()) return go();
    confirmBox(
      'Replace the draft "' + (card.name || card.id || 'unnamed') + '"? It is not saved (Undo brings it back).',
      'Replace',
      'Cancel'
    ).then(ok => ok && go());
  }
  function pickCard() {
    modal((box, close) => {
      box.classList.add('cb-pick');
      box.appendChild(el('h2', null, 'Load a card'));
      const q = Object.assign(el('input', 'cb-in'), { type: 'search', placeholder: 'Search by name or id' }),
        list = el('div', 'cb-pick-list');
      const draw = () => {
        const t = q.value.trim().toLowerCase(),
          all = EngineCards.all(),
          hit = all.filter(c => (c.name + ' ' + c.id).toLowerCase().includes(t));
        list.replaceChildren(
          ...(hit.length || !t ? hit : rankCards(t, all).slice(0, 3)).map(c => {
            const row = el('div', 'cb-pick-row'),
              txt = el('div', 'cb-pick-n');
            txt.append(
              el('b', null, c.name),
              el('small', null, c.id + ' · ' + (c.token ? 'Token, ' : '') + C.FRAME_LABELS[c.frame])
            );
            const use = copy => () => {
              close();
              loadCard(c.id, copy);
            };
            row.append(
              txt,
              btn('Load', use(false), 'cb-go', 'Change this card: Save writes over its file'),
              btn('Load as copy', use(true), '', 'A new card with its own id; this one stays as it is')
            );
            return row;
          })
        );
      };
      q.oninput = draw;
      draw();
      const r = el('div', 'cb-actions');
      r.appendChild(btn('Cancel', () => close()));
      box.append(q, list, r);
      if (matchMedia('(pointer: fine)').matches) setTimeout(() => q.focus(), 0); // a phone's keyboard would cover the list
    });
  }
  // the draft into a player's hand in the game on the left (an extra deck unit: the extra deck). It must be complete and load
  // with the game's cards; a card changed from one already in the game plays under an id of its own (<id>_v2 ..)
  function addToHand(seat) {
    const m = typeof EngineVs !== 'undefined' && EngineVs.isOpen() && EngineVs.manager;
    if (!m) return tell('No game is running: open the Card Builder again from the main menu.');
    const c = C.exportCard(card),
      missing = C.notReady(c);
    if (missing.length)
      return tell(
        'Not added, the card is not complete: ' +
          missing
            .slice(0, 5)
            .map(e => (e.path.length ? key(e.path) + ': ' : '') + e.msg)
            .join('; ') +
          (missing.length > 5 ? ' …' : '')
      );
    const r = m.dev(seat, c);
    if (r.why) return tell('Not added: ' + r.why);
    if (r.id !== (card.id || r.id))
      tell('Added as ' + r.id + ': the game already has a different card with the id ' + card.id + '.');
  }
  // the draft character as a seat's avatar (owner 2026-12-19): a new builder game (the one on the left ends), the draft joins its
  // cards like Add to hand. It must be a complete character that loads with the game's cards
  function useAsAvatar(seat) {
    const c = C.exportCard(card),
      missing = C.notReady(c);
    if (c.frame !== 'character') return tell('Only a character can be an avatar.');
    if (missing.length)
      return tell(
        'Not used, the character is not complete: ' +
          missing
            .slice(0, 5)
            .map(e => (e.path.length ? key(e.path) + ': ' : '') + e.msg)
            .join('; ')
      );
    const av = { seat, card: c };
    try {
      builderGame(av); // a try first: a card that does not load says why here, before the game on the left ends
    } catch (e) {
      return tell('Not used: ' + e.message);
    }
    startGame(av);
  }
  async function saveCard() {
    const c = Object.assign(C.exportCard(card), { id: card.id || EngineCards.newId(card.name) }),
      missing = C.notReady(c),
      others = EngineCards.all().filter(x => x.id !== c.id);
    // it must load with the rest of the pool (capsules), else it would be missing from every game
    const errs = missing
      .map(e => (e.path.length ? key(e.path) + ': ' : '') + e.msg)
      .concat(missing.length ? [] : EngineLoader.load(others.concat([c])).errors);
    if (errs.length)
      return tell(
        'Not saved, the card is not complete: ' +
          errs.slice(0, 5).join('; ') +
          (errs.length > 5 ? ' …' : '') +
          '. "Export JSON" keeps a draft.'
      );
    const old = EngineCards.get(c.id);
    if (
      old &&
      from() !== c.id &&
      !(await confirmBox(
        'The card "' + old.name + '" already has the id ' + c.id + '. Write over it?',
        'Overwrite',
        'Cancel'
      ))
    )
      return;
    try {
      const how = await CardFiles.save(c);
      if (!how) return;
      let artHow = '';
      if (picked && picked.path === c.art) {
        artHow =
          (await CardFiles.saveArt(c.art, picked.file)) === 'saved'
            ? ' The art is saved to ' + c.art + '.'
            : ' The art file is downloaded: put it in ' + c.art.replace(/[^/]*$/, '') + '.';
        CardArt.forget(c.art);
        picked = null;
      }
      const isNew = !old,
        late = C.outdated(c).length ? ' A description is outdated: its nodes changed after it was written.' : '';
      EngineCards.put(c);
      if (!card.id) change(() => (card.id = c.id));
      setFrom(c.id);
      render();
      tell(
        (how === 'saved'
          ? 'Saved to cards/' + c.id + '.json. The next game uses it.' + late
          : 'Downloaded ' +
            c.id +
            '.json' +
            (isNew ? ' and index.json' : '') +
            ': put ' +
            (isNew ? 'them' : 'it') +
            ' in the cards folder. Until the page is reloaded, games here use it already.' +
            late) + artHow
      );
    } catch (e) {
      tell('Not saved: ' + e.message);
    }
  }
  function exportJson() {
    const text = C.cardJson(card);
    const go = () => {
      CardFiles.download((card.id || EngineCards.newId(card.name)) + '.json', text);
      if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    };
    if (problems.some(e => e.level === 'error'))
      confirmBox('The card has errors. Export it anyway?', 'Export', 'Cancel').then(ok => ok && go());
    else go();
  }
  function useImported(text) {
    try {
      const c = C.importCard(text);
      const errs = C.validateCard(c).filter(e => e.level === 'error');
      change(() => ((card = c), (sel = null), (slot = null), setFrom('')));
      if (errs.length) console.warn('[builder] imported with errors:', errs);
    } catch (e) {
      confirmBox('Not a card: ' + e.message, 'OK', 'Close');
    }
  }
  function importFile() {
    const f = el('input');
    f.type = 'file';
    f.accept = '.json,application/json';
    f.onchange = () => f.files[0] && f.files[0].text().then(useImported);
    f.click();
  }
  function importPaste() {
    modal((box, close) => {
      box.appendChild(el('h2', null, 'Paste a card JSON'));
      const t = el('textarea', 'cb-paste');
      box.appendChild(t);
      const r = el('div', 'cb-actions');
      r.append(
        btn(
          'Import',
          () => {
            close();
            useImported(t.value);
          },
          'cb-go'
        ),
        btn('Cancel', () => close())
      );
      box.appendChild(r);
      setTimeout(() => t.focus(), 0);
    });
  }
  // ---- the panel
  function build() {
    root = el('div');
    root.id = 'cardBuilder';
    const bar = el('div', 'cb-bar');
    bar.append(
      el('b', null, 'Card Builder'),
      el('span', 'cb-dev', 'dev'),
      btn('Load', pickCard, '', 'Load an existing card, to change it or as a copy'),
      btn('Save', saveCard, 'cb-go', 'Write the card to its file in the cards folder'),
      btn(
        'Undo',
        () => {
          const s = undo.pop();
          if (!s) return;
          const o = JSON.parse(s);
          card = o.card;
          sel = o.sel;
          setFrom(o.from);
          slot = null;
          save();
          render();
        },
        '',
        'Undo the last change'
      ),
      btn('Exit', () => close(), 'cb-exit', 'Back to the main menu')
    );
    const tab = btn(
      '◀',
      () => {
        document.documentElement.classList.toggle('cb-away');
        tab.textContent = document.documentElement.classList.contains('cb-away') ? '◀' : '▶';
      },
      'cb-tab',
      'Show / hide the builder'
    );
    tab.textContent = '▶';
    body = el('div', 'cb-body');
    root.append(tab, bar, body);
    document.documentElement.appendChild(root); // outside <body>: the game (body) shrinks to the left of the panel, see card-builder.css
  }
  function render() {
    if (!root) return;
    closeSug();
    problems = C.validateCard(card);
    if (sel && !spell()) sel = null;
    const scroll = body.scrollTop;
    body.textContent = '';
    body.appendChild(section('frame', '1. Card frame', frameSection));
    body.appendChild(section('panel', '2. ' + C.FRAME_LABELS[card.frame] + ' frame', framePanel));
    body.appendChild(
      sel
        ? section('spell', '3. Spell builder', spellSection, { closed: false, cls: 'cb-builder' })
        : section('spell', '3. Spell builder', null, {
            closed: true,
            hint: 'Select a spell on the frame to edit its nodes.',
          })
    );
    body.appendChild(section('nodes', '4. Nodes', nodeSection));
    body.appendChild(section('actions', '5. Actions', actionSection));
    body.scrollTop = scroll;
  }
  function open() {
    if (!root) build();
    TypeVocab.load(); // the type suggestions (config/types/); the builder works without them
    load();
    sel = null;
    slot = null;
    startGame(null);
  }
  // the game on the left: Vs Self, both players the Full Pool deck unshuffled, the dev command on (Add to hand); av = {seat, card}:
  // the draft character as that seat's avatar (Use as avatar)
  function builderGame(av) {
    const fp = EngineDecks.builtins()[0];
    return EngineMatch.create({
      mode: 'self',
      decks: [fp, fp],
      shuffle: false,
      names: ['Player 1', 'Player 2'],
      cfg: { dev: true },
      date: Date.now(),
      avatarCard: av || undefined,
    });
  }
  function startGame(av) {
    EngineVs.open({
      mode: 'self',
      make: () => builderGame(av),
      onClose: detach, // Leave, Watch the replay: the panel goes with the game
    });
    shown = true;
    root.hidden = false;
    document.documentElement.classList.add('cb-on');
    document.documentElement.classList.remove('cb-away');
    render();
    dispatchEvent(new Event('resize')); // the canvas and the cameras follow the smaller game area
  }
  function detach() {
    // the builder panel goes away (Exit, or the game returned to the main menu by itself)
    if (!shown) return;
    shown = false;
    if (root) root.hidden = true;
    document.documentElement.classList.remove('cb-on', 'cb-away');
    dispatchEvent(new Event('resize'));
  }
  function close() {
    closeSug();
    detach();
    if (typeof EngineVs !== 'undefined') EngineVs.close();
    MenuUI.show();
  }
  return {
    enabled,
    open,
    close,
    detach,
    get card() {
      return card;
    },
  };
})();
