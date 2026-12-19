// icons.js - small SVG icons of the 3D board (24 x 24, drawn with stroke="currentColor"): the stop buttons (MTG Arena style) and
// the emblems of the turn order strip
const ICONS = {
  // one per stop (the stack emptied and the Value / Combat / Passing spells)
  stop: {
    stack: '<path d="M12 4l9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4M3 16l9 4 9-4"/>',
    // the avatar turn (owner 2026-12-18): the Value spell (a star, like action points), the Combat spell (crossed swords), the
    // Passing spell (an open door)
    value: '<path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/>',
    combat:
      '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M14.5 6.5L18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/>',
    passing:
      '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.6v16.1a.5.5 0 0 1-.65.48l-4.7-1.57A1 1 0 0 1 7 18.66V5.44a1 1 0 0 1 .65-.94l4.7-1.57A.5.5 0 0 1 13 4.6z"/>',
  },
  // the turn strip: a shield (your turns) / crossed blades (the opponent's)
  turn: {
    mine: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M12 7v9M8.5 11h7"/>',
    foe: '<path d="M5 4l10 10M19 4L9 14M14 16l3 3M10 16l-3 3M15 12l2.5 2.5M9 12l-2.5 2.5"/>',
  },
};
