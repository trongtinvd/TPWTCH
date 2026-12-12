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
// card type colours (deck editor, board): units blue, enchantments green, spells red, abilities gold, Slow spells and extra deck units purple
const TYPES = {
  creature: { label: 'Creature', color: cssStr('--type-creature', '#3f7fd8') },
  enchantment: { label: 'Enchantment', color: cssStr('--type-enchantment', '#3fa66a') },
  spell: { label: 'Spell', color: cssStr('--type-spell', '#d4524f') },
  ability: { label: 'Ability', color: cssStr('--type-ability', '#b8892b') },
};
const SLOW_COLOR = cssStr('--type-slow', '#8e5bd0'),
  EXTRA_COLOR = cssStr('--type-extra', '#a63fd0');
const cardColor = def =>
  def.extra ? EXTRA_COLOR : def.type === 'spell' && def.timing === 'Slow' ? SLOW_COLOR : TYPES[def.type].color;
