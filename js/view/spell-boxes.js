// spell-boxes.js - a card's text in the inspectors (the engine board, the deck editor): one coloured box per spell (owner 2026-12-11).
// Draws the plain data of EngineText.boxes. One text mode for all cards, remembered (Settings spellText): written (the card's own
// description; a spell without one shows its generated text), generated, nodes (the spell as an indented tree, read-only).
// Colours: theme.css --sp-*; looks: index.css .sbox. The Card Builder uses the same colours.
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
  function line(l) {
    const d = el('div', 'sbl ' + l.k),
      m = /^(Cost:|Effect:|If|When|Whenever|At|\w+:)(?= )/.exec(l.t);
    if (m) d.append(el('b', '', m[0]), l.t.slice(m[0].length));
    else d.textContent = l.t;
    return d;
  }
  function node(l) {
    const d = el('div', 'sbn' + (l.d ? '' : ' part'), l.t);
    d.style.paddingLeft = Math.max(0, l.d - 1) * 10 + 'px';
    return d;
  }
  function box(b) {
    const e = el('div', 'sbox sp-' + b.kind),
      h = el('div', 'sbh'),
      m = mode();
    h.append(el('b', '', b.label + (b.name ? ' · ' + b.name : '')));
    if (b.head.length) h.append(el('span', '', b.head.join(' · ')));
    e.append(h);
    if (m === 'nodes') e.append(...b.nodes.map(node));
    else if (m === 'written' && b.written) e.append(el('div', 'sbw', b.written));
    else e.append(...b.lines.map(line));
    return e;
  }
  const draw = boxes => {
    const d = el('div', 'sboxes');
    d.append(...(boxes || []).map(box));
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
  return { draw, button, mode };
})();
