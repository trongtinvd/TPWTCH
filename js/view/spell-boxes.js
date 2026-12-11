// spell-boxes.js - a card's text in the inspectors (the engine board, the deck editor): one coloured box per spell (owner 2026-12-11).
// Draws the plain data of EngineText.boxes. One text mode for all cards, remembered (Settings spellText): written (the card's own
// description; a spell without one shows its generated text), generated, nodes (the spell as an indented tree, read-only).
// Colours: theme.css --sp-*; looks: index.css .sbox. The Card Builder uses the same colours.
// Tracking (owner 2026-12-11): marks = the engine's obj.track, one per box ({if: {ok, nums}, cost} or null; EngineView). The client
// only shows them: generated text = a mark on the If / Cost line; written text and nodes = a small row under the text.
// ✓ met / payable, ✗ not, ? something hidden decides.
const SpellBoxes = (function () {
  const MODES = ['written', 'generated', 'nodes'],
    LABEL = { written: 'Written', generated: 'Generated', nodes: 'Nodes' };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const mode = () => (MODES.includes(Settings.get('spellText')) ? Settings.get('spellText') : 'written');
  // the first word of a generated line (When, If, Cost:, Effect:) stands out
  // ---- the marks
  const SIGN = { true: '\u2713', false: '\u2717', '?': '?' },
    STATE = { true: 'met', false: 'unmet', '?': 'unk' };
  const markEl = ok => el('span', 'sbm ' + STATE[ok], SIGN[ok]);
  const WHO = { me: 'You ', foe: 'Foe ', '': '' };
  const num = x => WHO[x.who] + x.a + (x.op === '<=' ? ' (at most ' + x.need + ')' : '/' + x.need);
  const nums = j => (j && j.nums && j.nums.length ? el('small', 'sbnum', j.nums.map(num).join(' \u00b7 ')) : null);
  // the mark of a line (If: the condition, Cost: every cost), or null
  const lineMark = (l, mk) =>
    !mk ? null : l.k === 'if' ? mk.if || null : l.k === 'cost' && mk.cost != null ? { ok: mk.cost } : null;
  function line(l, mk) {
    const d = el('div', 'sbl ' + l.k),
      m = /^(Cost:|Effect:|If|When|Whenever|At|\w+:)(?= )/.exec(l.t),
      j = lineMark(l, mk);
    if (j) d.append(markEl(j.ok));
    if (m) d.append(el('b', '', m[0]), l.t.slice(m[0].length));
    else d.append(l.t);
    const n = nums(j);
    if (n) d.append(' ', n);
    return d;
  }
  // written text / nodes: one small row with the same marks
  function row(mk) {
    if (!mk || (!mk.if && mk.cost == null)) return null;
    const d = el('div', 'sbrow');
    if (mk.if) {
      d.append(markEl(mk.if.ok), 'If');
      const n = nums(mk.if);
      if (n) d.append(' ', n);
    }
    if (mk.cost != null) {
      if (mk.if) d.append(el('span', 'sbsep', '\u00b7'));
      d.append(markEl(mk.cost), 'Cost');
    }
    return d;
  }
  function node(l) {
    const d = el('div', 'sbn' + (l.d ? '' : ' part'), l.t);
    d.style.paddingLeft = Math.max(0, l.d - 1) * 10 + 'px';
    return d;
  }
  function box(b, mk) {
    const e = el('div', 'sbox sp-' + b.kind),
      h = el('div', 'sbh'),
      m = mode();
    h.append(el('b', '', b.label + (b.name ? ' · ' + b.name : '')));
    if (b.head.length) h.append(el('span', '', b.head.join(' · ')));
    e.append(h);
    if (m === 'generated' || (m === 'written' && !b.written)) e.append(...b.lines.map(l => line(l, mk)));
    else {
      e.append(...(m === 'nodes' ? b.nodes.map(node) : [el('div', 'sbw', b.written)]));
      const r = row(mk);
      if (r) e.append(r);
    }
    return e;
  }
  // marks (optional): the engine's track of the object, one per box
  const draw = (boxes, marks) => {
    const d = el('div', 'sboxes');
    d.append(...(boxes || []).map((b, i) => box(b, (marks || [])[i] || null)));
    return d;
  };
  // the button that goes to the next mode; then() redraws what is on screen
  function button(then) {
    const b = el('button', 'sbmode', 'Text: ' + LABEL[mode()]);
    b.type = 'button';
    b.title = 'Card text: written, generated from the nodes, or the nodes';
    b.onclick = e => {
      e.stopPropagation();
      Settings.set('spellText', MODES[(MODES.indexOf(mode()) + 1) % MODES.length]);
      then();
    };
    return b;
  }
  return { draw, button, mode, nums };
})();
