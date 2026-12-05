export const CONFIG = {
  PAPER_W: 1000,
  PAPER_H: 600,
  CENTER_X: 500,

  DEFAULT_STICKMEN_COUNT: 5,
  MIN_STICKMEN_COUNT: 1,
  MAX_STICKMEN_COUNT: 10,

  STICKMAN_BODY_RADIUS: 18,
  HEAD_OFFSET_Y: -12,
  HEAD_RADIUS: 8,
  INK_RADIUS: 10,
  REQUIRED_HEAD_OVERLAP: 0.5, // At least 50% of head area must be covered
  HIT_RADIUS: 8.9, // Effective center-to-center distance for 50% head overlap (used for preview ring)

  EDGE_MARGIN: 38,
  CENTER_MARGIN: 34,
  MIN_STICKMAN_SPACING: 48,

  TURN_TIME_SECONDS: 20,
  FOLD_DURATION_MS: 1250,

  COLORS: {
    P1: '#1d4ed8',
    P2: '#dc2626',
    PAPER: '#fffdf7',
    PAPER_BACK: '#f3ede0',
    CREASE: '#6b7280',
    DEAD: '#9ca3af',
  },

  PHASES: {
    TITLE: 'TITLE',
    CURTAIN_P1: 'CURTAIN_P1',
    PLACE_P1: 'PLACE_P1',
    CURTAIN_P2: 'CURTAIN_P2',
    PLACE_P2: 'PLACE_P2',
    COIN_TOSS: 'COIN_TOSS',
    BATTLE: 'BATTLE',
    FOLDING: 'FOLDING',
    RESULT: 'RESULT',
  },
};
