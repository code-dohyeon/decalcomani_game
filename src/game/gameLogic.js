import { CONFIG } from './constants.js';

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function getMirrorPoint(x, y, paperW = CONFIG.PAPER_W) {
  return { x: paperW - x, y };
}

export function getStickmanHeadCenter(stickman, cfg = CONFIG) {
  return {
    x: stickman.x,
    y: stickman.y + cfg.HEAD_OFFSET_Y,
  };
}

export function getPlayerBounds(player, cfg = CONFIG) {
  const minY = cfg.EDGE_MARGIN + Math.abs(cfg.HEAD_OFFSET_Y);
  const maxY = cfg.PAPER_H - cfg.EDGE_MARGIN;
  if (player === 1) {
    return {
      minX: cfg.EDGE_MARGIN,
      maxX: cfg.CENTER_X - cfg.CENTER_MARGIN,
      minY,
      maxY,
    };
  }
  return {
    minX: cfg.CENTER_X + cfg.CENTER_MARGIN,
    maxX: cfg.PAPER_W - cfg.EDGE_MARGIN,
    minY,
    maxY,
  };
}

export function clampToPlayerZone(player, x, y, cfg = CONFIG) {
  const b = getPlayerBounds(player, cfg);
  return {
    x: Math.max(b.minX, Math.min(b.maxX, x)),
    y: Math.max(b.minY, Math.min(b.maxY, y)),
  };
}

export function isPointInPlayerZone(player, x, y, cfg = CONFIG) {
  const b = getPlayerBounds(player, cfg);
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

export function isValidStickmanPosition(player, x, y, stickmen, ignoreIndex = -1, cfg = CONFIG) {
  if (!isPointInPlayerZone(player, x, y, cfg)) return false;
  for (let i = 0; i < stickmen.length; i++) {
    if (i === ignoreIndex) continue;
    if (distance({ x, y }, stickmen[i]) < cfg.MIN_STICKMAN_SPACING) {
      return false;
    }
  }
  return true;
}

export function generateRandomStickmen(player, count = CONFIG.DEFAULT_STICKMEN_COUNT, cfg = CONFIG) {
  const b = getPlayerBounds(player, cfg);
  const list = [];
  let attempts = 0;
  while (list.length < count && attempts < 2000) {
    attempts++;
    const x = b.minX + Math.random() * (b.maxX - b.minX);
    const y = b.minY + Math.random() * (b.maxY - b.minY);
    if (isValidStickmanPosition(player, x, y, list, -1, cfg)) {
      list.push({
        id: `p${player}-s${list.length + 1}`,
        x: Math.round(x),
        y: Math.round(y),
        alive: true,
        poseSeed: Math.random() * Math.PI * 2,
        hitAtTurn: null,
      });
    }
  }
  return list;
}

export function getCircleIntersectionArea(r1, r2, d) {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) {
    const rMin = Math.min(r1, r2);
    return Math.PI * rMin * rMin;
  }
  const d2 = d * d;
  const r1Sq = r1 * r1;
  const r2Sq = r2 * r2;
  const cos1 = Math.max(-1, Math.min(1, (d2 + r1Sq - r2Sq) / (2 * d * r1)));
  const cos2 = Math.max(-1, Math.min(1, (d2 + r2Sq - r1Sq) / (2 * d * r2)));
  const part1 = r1Sq * Math.acos(cos1);
  const part2 = r2Sq * Math.acos(cos2);
  const part3 =
    0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
  return part1 + part2 - part3;
}

export function getHeadCoverageRatio(headCenter, inkCenter, cfg = CONFIG) {
  const d = distance(headCenter, inkCenter);
  const overlapArea = getCircleIntersectionArea(cfg.HEAD_RADIUS, cfg.INK_RADIUS, d);
  const headArea = Math.PI * cfg.HEAD_RADIUS * cfg.HEAD_RADIUS;
  return overlapArea / headArea;
}

export function evaluateShot(x, y, defenderStickmen, cfg = CONFIG) {
  const mirror = getMirrorPoint(x, y, cfg.PAPER_W);
  const requiredOverlap = cfg.REQUIRED_HEAD_OVERLAP ?? 0.5;
  const hitIndices = [];
  for (let i = 0; i < defenderStickmen.length; i++) {
    const s = defenderStickmen[i];
    if (!s.alive) continue;
    const headCenter = getStickmanHeadCenter(s, cfg);
    if (getHeadCoverageRatio(headCenter, mirror, cfg) >= requiredOverlap) {
      hitIndices.push(i);
    }
  }
  return {
    shot: { x, y },
    mirror,
    hit: hitIndices.length > 0,
    hitIndices,
  };
}

export function computeAIShot(aiPlayer, opponentStickmen, difficulty = 'normal', cfg = CONFIG) {
  const aliveTargets = opponentStickmen.filter((s) => s.alive);
  if (aliveTargets.length === 0) {
    const b = getPlayerBounds(aiPlayer, cfg);
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }

  const target = aliveTargets[Math.floor(Math.random() * aliveTargets.length)];
  const headCenter = getStickmanHeadCenter(target, cfg);
  const ideal = getMirrorPoint(headCenter.x, headCenter.y, cfg.PAPER_W);

  let spread = 24;
  if (difficulty === 'easy') spread = 55;
  else if (difficulty === 'hard') spread = 9;

  const angle = Math.random() * Math.PI * 2;
  const radius = Math.random() * spread;
  const rawX = ideal.x + Math.cos(angle) * radius;
  const rawY = ideal.y + Math.sin(angle) * radius;

  return clampToPlayerZone(aiPlayer, rawX, rawY, cfg);
}

export function createGameState(options = {}) {
  const stickmenCount = Math.max(
    CONFIG.MIN_STICKMEN_COUNT,
    Math.min(CONFIG.MAX_STICKMEN_COUNT, Number(options.stickmenCount) || CONFIG.DEFAULT_STICKMEN_COUNT)
  );

  return {
    mode: options.mode || 'local',
    aiDifficulty: options.aiDifficulty || 'normal',
    easyMode: Boolean(options.easyMode),
    useTimer: Boolean(options.useTimer),
    lastChanceRule: options.lastChanceRule !== undefined ? Boolean(options.lastChanceRule) : true,
    stickmenCount,

    phase: CONFIG.PHASES.TITLE,
    firstPlayer: 1,
    currentPlayer: 1,
    turnNumber: 1,
    lastChancePendingFor: null,

    stickmen: {
      1: generateRandomStickmen(1, stickmenCount),
      2: generateRandomStickmen(2, stickmenCount),
    },

    marks: [],
    stats: {
      1: { shots: 0, hits: 0 },
      2: { shots: 0, hits: 0 },
    },
    winner: null,
  };
}

export function getAliveCount(state, player) {
  return state.stickmen[player].filter((s) => s.alive).length;
}

export function applyShotResult(state, attacker, x, y, cfg = CONFIG) {
  const defender = attacker === 1 ? 2 : 1;
  const evalRes = evaluateShot(x, y, state.stickmen[defender], cfg);

  state.stats[attacker].shots += 1;
  if (evalRes.hit) {
    state.stats[attacker].hits += 1;
    for (const idx of evalRes.hitIndices) {
      state.stickmen[defender][idx].alive = false;
      state.stickmen[defender][idx].hitAtTurn = state.turnNumber;
    }
  }

  state.marks.push({
    x: evalRes.shot.x,
    y: evalRes.shot.y,
    mirrorX: evalRes.mirror.x,
    mirrorY: evalRes.mirror.y,
    attacker,
    hit: evalRes.hit,
    turn: state.turnNumber,
  });

  const p1Alive = getAliveCount(state, 1);
  const p2Alive = getAliveCount(state, 2);

  if (state.lastChancePendingFor === attacker) {
    if (p1Alive === 0 && p2Alive === 0) {
      state.winner = 'draw';
    } else if (p2Alive === 0) {
      state.winner = 1;
    } else if (p1Alive === 0) {
      state.winner = 2;
    }
    state.lastChancePendingFor = null;
    return { ...evalRes, gameOver: true, winner: state.winner };
  }

  if (p1Alive === 0 || p2Alive === 0) {
    const loser = p1Alive === 0 ? 1 : 2;
    if (
      state.lastChanceRule &&
      attacker === state.firstPlayer &&
      loser !== state.firstPlayer
    ) {
      state.lastChancePendingFor = loser;
      state.currentPlayer = loser;
      state.turnNumber += 1;
      return { ...evalRes, gameOver: false, lastChanceTriggered: true };
    }

    state.winner = attacker;
    return { ...evalRes, gameOver: true, winner: state.winner };
  }

  state.currentPlayer = defender;
  state.turnNumber += 1;
  return { ...evalRes, gameOver: false, lastChanceTriggered: false };
}
