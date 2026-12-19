// icons.js - small SVG icons of the 3D board (24 x 24, drawn with stroke="currentColor"): the stop buttons (MTG Arena style) and
// the emblems of the turn order strip
const ICONS = {
  // one per stop
  stop: {
    turnStart: '<circle cx="12" cy="14" r="4"/><path d="M12 4v3M4.5 7.5l2 2M19.5 7.5l-2 2M2 14h3M19 14h3M2 20h20"/>',
    draw: '<rect x="6" y="3" width="12" height="16" rx="2"/><path d="M12 8v7M9 12l3 3 3-3"/>',
    mainStart: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5.5 3.5-5.5 3.5z"/>',
    mainEnd: '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
    combatStart: '<path d="M4 4l11 11M20 4L9 15M13 17l4 4M11 17l-4 4M15 13l3 3M9 13l-3 3"/>',
    combatEnd: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
    stack: '<path d="M12 4l9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4M3 16l9 4 9-4"/>',
    enter: '<rect x="4" y="12" width="16" height="9" rx="1.5"/><path d="M12 2v9M8.5 7.5L12 11l3.5-3.5"/>',
    end: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>',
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
