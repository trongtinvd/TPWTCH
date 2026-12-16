// theme.js - reads the design variables of css/theme.css, so the 3D scene follows the stylesheet (loaded before everything else)
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const cssStr = (n, d) => cssVar(n) || d;
const cssNum = (n, d) => {
  const v = parseFloat(cssVar(n));
  return isNaN(v) ? d : v;
};
const cssHex = (n, d) => {
  const v = cssVar(n);
  try {
    return v ? new THREE.Color(v).getHex() : d;
  } catch (e) {
    return d;
  }
};
const cssPair = (n, d) => {
  const v = cssVar(n).split(/\s+/).filter(Boolean);
  return v.length === 2 ? v : d;
};
const BOARD_RISE = cssNum('--board-rise', 0.45),
  ATTACK_RAISE = cssNum('--attack-raise', 0.2),
  ZONE_FX = {
    valid: cssHex('--zone-valid', 0x1f6b2f),
    current: cssHex('--zone-current', 0x7a5c14),
    hover: cssHex('--zone-hover', 0x44aa55),
    hoverCurrent: cssHex('--zone-hover-current', 0xc99a2a),
    plain: cssHex('--zone-hover-plain', 0x333333),
    action: cssHex('--zone-action', 0x9a7a1c),
  };
// card type colours (deck editor, board; css/theme.css, owner 2026-12-16): units orange, enchantments green, Quick / Fast spells magenta,
// Slow spells violet, abilities cyan, extra deck units white (none close to the player colours blue / red)
const TYPES = {
  creature: { label: 'Creature', color: cssStr('--type-creature', '#f0821e') },
  enchantment: { label: 'Enchantment', color: cssStr('--type-enchantment', '#3cb34a') },
  spell: { label: 'Spell', color: cssStr('--type-spell', '#e04fc8') },
  ability: { label: 'Ability', color: cssStr('--type-ability', '#45d4e8') },
};
const SLOW_COLOR = cssStr('--type-slow', '#9a5cf0'),
  EXTRA_COLOR = cssStr('--type-extra', '#ececec');
const cardColor = def =>
  def.extra ? EXTRA_COLOR : def.type === 'spell' && def.timing === 'Slow' ? SLOW_COLOR : TYPES[def.type].color;
