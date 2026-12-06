import React, { useEffect, useRef, useState, useCallback } from 'react';
import { CONFIG } from './game/constants.js';
import { AUDIO } from './game/audio.js';
import {
  applyShotResult,
  clampToPlayerZone,
  computeAIShot,
  createGameState,
  distance,
  generateRandomStickmen,
  getAliveCount,
  getPlayerBounds,
  isPointInPlayerZone,
  isValidStickmanPosition,
} from './game/gameLogic.js';
import { GameRenderer } from './game/renderer.js';
import { onlineApi } from './api/onlineApi.js';

export default function App() {
  const [options, setOptions] = useState({
    stickmenCount: CONFIG.DEFAULT_STICKMEN_COUNT,
    easyMode: false,
    useTimer: false,
    lastChanceRule: true,
    aiDifficulty: 'normal',
  });

  const [screen, setScreen] = useState('title'); // 'title' | 'game'
  const [muted, setMuted] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showOnlineModal, setShowOnlineModal] = useState(false);
  const [onlineLobby, setOnlineLobby] = useState({
    roomCode: '',
    joinCode: '',
    playerNumber: 0,
    playerToken: '',
    waitingForOpponent: false,
    loading: false,
    error: '',
    copied: false,
  });
  const [waitingOpponentPlacement, setWaitingOpponentPlacement] = useState(false);
  const [roomNotice, setRoomNotice] = useState('');

  const [hud, setHud] = useState({
    phase: CONFIG.PHASES.TITLE,
    mode: 'local',
    currentPlayer: 1,
    turnNumber: 1,
    lastChancePendingFor: null,
    p1Alive: CONFIG.DEFAULT_STICKMEN_COUNT,
    p2Alive: CONFIG.DEFAULT_STICKMEN_COUNT,
    stickmenCount: CONFIG.DEFAULT_STICKMEN_COUNT,
    winner: null,
    stats: { 1: { shots: 0, hits: 0 }, 2: { shots: 0, hits: 0 } },
  });

  const [timeLeft, setTimeLeft] = useState(CONFIG.TURN_TIME_SECONDS);
  const [timerActive, setTimerActive] = useState(false);
  const [coinState, setCoinState] = useState({
    visible: false,
    transform: 'rotateY(0deg)',
    transition: 'none',
    text: '동전을 던지는 중...',
  });
  const [banner, setBanner] = useState(null);

  const canvasRef = useRef(null);
  const rendererRef = useRef(null);
  const gameStateRef = useRef(createGameState());
  const uiStateRef = useRef({
    dragIndex: -1,
    hoverPoint: null,
    foldAnim: null,
    isAITurn: false,
  });

  const timerIntervalRef = useRef(null);
  const aiTimeoutRef = useRef(null);
  const timeoutsRef = useRef([]);
  const onlineRef = useRef({ code: '', token: '', myPlayer: 0 });

  const addTimeout = useCallback((fn, ms) => {
    const id = setTimeout(fn, ms);
    timeoutsRef.current.push(id);
    return id;
  }, []);

  const clearAllTimers = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (aiTimeoutRef.current) {
      clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    timeoutsRef.current.forEach((id) => clearTimeout(id));
    timeoutsRef.current = [];
    setTimerActive(false);
  }, []);

  const syncHud = useCallback(() => {
    const s = gameStateRef.current;
    setHud({
      phase: s.phase,
      mode: s.mode,
      currentPlayer: s.currentPlayer,
      turnNumber: s.turnNumber,
      lastChancePendingFor: s.lastChancePendingFor,
      p1Alive: getAliveCount(s, 1),
      p2Alive: getAliveCount(s, 2),
      stickmenCount: s.stickmenCount,
      winner: s.winner,
      stats: {
        1: { ...s.stats[1] },
        2: { ...s.stats[2] },
      },
    });
  }, []);

  const exitToHomeOnRoomDestroyed = useCallback(() => {
    clearAllTimers();
    uiStateRef.current.foldAnim = null;
    uiStateRef.current.dragIndex = -1;
    onlineRef.current = { code: '', token: '', myPlayer: 0 };
    setWaitingOpponentPlacement(false);
    setBanner(null);
    gameStateRef.current.phase = CONFIG.PHASES.TITLE;
    setScreen('title');
    setRoomNotice('상대방이 나가서 게임이 종료되고 홈 화면으로 돌아왔습니다.');
    syncHud();
  }, [clearAllTimers, syncHud]);

  const triggerShot = useCallback(
    async (x, y) => {
      const s = gameStateRef.current;
      if (s.phase !== CONFIG.PHASES.BATTLE) return;
      clearAllTimers();

      const attacker = s.currentPlayer;
      const clamped = clampToPlayerZone(attacker, x, y);

      if (s.mode === 'online') {
        try {
          await onlineApi.submitShot(onlineRef.current.code, onlineRef.current.token, clamped);
        } catch (err) {
          if (err?.status === 404) {
            exitToHomeOnRoomDestroyed();
            return;
          }
          setBanner({ text: err.message, type: 'miss' });
          addTimeout(() => setBanner(null), 1800);
          return;
        }
      }

      s.phase = CONFIG.PHASES.FOLDING;
      AUDIO.playPaperFold();

      uiStateRef.current.foldAnim = {
        attacker,
        shotX: clamped.x,
        shotY: clamped.y,
        startTime: performance.now(),
        duration: CONFIG.FOLD_DURATION_MS,
        progress: 0,
        stamped: false,
      };
      syncHud();
    },
    [addTimeout, clearAllTimers, exitToHomeOnRoomDestroyed, syncHud]
  );

  const enterBattleTurn = useCallback(() => {
    const s = gameStateRef.current;
    s.phase = CONFIG.PHASES.BATTLE;
    const isAI = s.mode === 'ai' && s.currentPlayer === 2;
    const isWaitOnline = s.mode === 'online' && s.currentPlayer !== onlineRef.current.myPlayer;
    uiStateRef.current.isAITurn = isAI || isWaitOnline;
    syncHud();

    if (isAI) {
      aiTimeoutRef.current = setTimeout(() => {
        const shot = computeAIShot(2, s.stickmen[1], s.aiDifficulty);
        triggerShot(shot.x, shot.y);
      }, 850);
    } else if (s.useTimer && !isWaitOnline) {
      let remaining = CONFIG.TURN_TIME_SECONDS;
      setTimeLeft(remaining);
      setTimerActive(true);
      timerIntervalRef.current = setInterval(() => {
        remaining -= 1;
        setTimeLeft(remaining);
        if (remaining <= 0) {
          clearAllTimers();
          const b = getPlayerBounds(s.currentPlayer);
          const rx = b.minX + Math.random() * (b.maxX - b.minX);
          const ry = b.minY + Math.random() * (b.maxY - b.minY);
          triggerShot(rx, ry);
        }
      }, 1000);
    }
  }, [clearAllTimers, syncHud, triggerShot]);

  const finishFoldAnimation = useCallback(
    (foldAnim) => {
      const s = gameStateRef.current;
      const { attacker, shotX, shotY } = foldAnim;
      const result = applyShotResult(s, attacker, shotX, shotY);
      uiStateRef.current.foldAnim = null;

      const color = attacker === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
      if (result.hit) {
        AUDIO.playHit();
        rendererRef.current?.triggerShake(10, 320);
        rendererRef.current?.spawnParticles(result.mirror.x, result.mirror.y, color, 28);
        setBanner({ text: '명중! 🎯', type: 'hit' });
      } else {
        AUDIO.playMiss();
        rendererRef.current?.spawnParticles(result.mirror.x, result.mirror.y, '#64748b', 10);
        setBanner({ text: '빗나감! 💧', type: 'miss' });
      }

      addTimeout(() => setBanner(null), 1100);
      syncHud();

      if (result.gameOver) {
        addTimeout(() => {
          s.phase = CONFIG.PHASES.RESULT;
          clearAllTimers();
          AUDIO.playVictory();
          syncHud();
        }, 900);
      } else {
        addTimeout(() => enterBattleTurn(), 650);
      }
    },
    [addTimeout, clearAllTimers, enterBattleTurn, syncHud]
  );

  const startCoinToss = useCallback(() => {
    const s = gameStateRef.current;
    s.phase = CONFIG.PHASES.COIN_TOSS;
    const first = Math.random() < 0.5 ? 1 : 2;
    s.firstPlayer = first;
    s.currentPlayer = first;
    syncHud();

    setCoinState({
      visible: true,
      transform: 'rotateY(0deg)',
      transition: 'none',
      text: '동전을 던지는 중...',
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        AUDIO.playCoinFlip();
        const targetDeg = 5 * 360 + (first === 1 ? 0 : 180);
        setCoinState({
          visible: true,
          transform: `rotateY(${targetDeg}deg)`,
          transition: 'transform 1.35s cubic-bezier(0.22, 1, 0.36, 1)',
          text: '동전을 던지는 중...',
        });
      });
    });

    addTimeout(() => {
      const name = first === 1 ? '1P (파랑)' : s.mode === 'ai' ? 'AI (빨강)' : '2P (빨강)';
      setCoinState((prev) => ({ ...prev, text: `${name} 선공!` }));
      addTimeout(() => {
        setCoinState((prev) => ({ ...prev, visible: false }));
        enterBattleTurn();
      }, 900);
    }, 1400);
  }, [addTimeout, enterBattleTurn, syncHud]);

  const startNewGame = useCallback(
    (mode) => {
      AUDIO.playClick();
      clearAllTimers();
      setBanner(null);
      setCoinState((prev) => ({ ...prev, visible: false }));

      const nextState = createGameState({
        mode,
        aiDifficulty: options.aiDifficulty,
        easyMode: options.easyMode,
        useTimer: options.useTimer,
        lastChanceRule: options.lastChanceRule,
        stickmenCount: options.stickmenCount,
      });

      nextState.phase =
        mode === 'local' ? CONFIG.PHASES.CURTAIN_P1 : CONFIG.PHASES.PLACE_P1;

      gameStateRef.current = nextState;
      uiStateRef.current = {
        dragIndex: -1,
        hoverPoint: null,
        foldAnim: null,
        isAITurn: false,
      };
      setScreen('game');
      syncHud();
    },
    [clearAllTimers, options, syncHud]
  );

  // Canvas & Animation Loop
  useEffect(() => {
    if (screen !== 'game' || !canvasRef.current) return;

    const renderer = new GameRenderer(canvasRef.current);
    rendererRef.current = renderer;
    let rafId = null;
    let lastTime = performance.now();

    const loop = (now) => {
      const dt = Math.min(50, now - lastTime);
      lastTime = now;

      const s = gameStateRef.current;
      const ui = uiStateRef.current;

      if (s.phase === CONFIG.PHASES.FOLDING && ui.foldAnim) {
        const elapsed = now - ui.foldAnim.startTime;
        ui.foldAnim.progress = Math.min(1, elapsed / ui.foldAnim.duration);

        if (ui.foldAnim.progress >= 0.48 && !ui.foldAnim.stamped) {
          ui.foldAnim.stamped = true;
          AUDIO.playInkStamp();
        }
        if (ui.foldAnim.progress >= 1) {
          finishFoldAnimation(ui.foldAnim);
        }
      }

      renderer.updateParticles(dt);
      renderer.render(s, ui, now);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [screen, finishFoldAnimation]);

  useEffect(() => () => clearAllTimers(), [clearAllTimers]);

  // 화면/단계 전환 시 스크롤 최상단 고정
  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [screen, hud.phase, showOnlineModal, showRules]);

  // Pointer Handlers
  const getCanvasCoords = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * CONFIG.PAPER_W) / rect.width,
      y: ((e.clientY - rect.top) * CONFIG.PAPER_H) / rect.height,
    };
  };

  const handlePointerDown = (e) => {
    const s = gameStateRef.current;
    const pt = getCanvasCoords(e);
    const isTouch = e.pointerType === 'touch';

    if (s.phase === CONFIG.PHASES.PLACE_P1 || s.phase === CONFIG.PHASES.PLACE_P2) {
      const player = s.phase === CONFIG.PHASES.PLACE_P1 ? 1 : 2;
      const list = s.stickmen[player];
      const grabExtra = isTouch ? 22 : 12;
      for (let i = 0; i < list.length; i++) {
        if (distance(pt, list[i]) <= CONFIG.STICKMAN_BODY_RADIUS + grabExtra) {
          uiStateRef.current.dragIndex = i;
          canvasRef.current.setPointerCapture(e.pointerId);
          AUDIO.playClick();
          break;
        }
      }
      return;
    }

    if (s.phase === CONFIG.PHASES.BATTLE && !uiStateRef.current.isAITurn) {
      if (isTouch) {
        uiStateRef.current.touchAiming = true;
        uiStateRef.current.hoverPoint = pt;
        canvasRef.current.setPointerCapture(e.pointerId);
      } else if (isPointInPlayerZone(s.currentPlayer, pt.x, pt.y)) {
        triggerShot(pt.x, pt.y);
      }
    }
  };

  const handlePointerMove = (e) => {
    const s = gameStateRef.current;
    const pt = getCanvasCoords(e);
    uiStateRef.current.hoverPoint = pt;

    const dragIdx = uiStateRef.current.dragIndex;
    if (dragIdx !== -1) {
      const player = s.phase === CONFIG.PHASES.PLACE_P1 ? 1 : 2;
      const clamped = clampToPlayerZone(player, pt.x, pt.y);
      if (isValidStickmanPosition(player, clamped.x, clamped.y, s.stickmen[player], dragIdx)) {
        s.stickmen[player][dragIdx].x = Math.round(clamped.x);
        s.stickmen[player][dragIdx].y = Math.round(clamped.y);
      }
    }
  };

  const handlePointerUp = (e) => {
    if (uiStateRef.current.dragIndex !== -1) {
      uiStateRef.current.dragIndex = -1;
      if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
        canvasRef.current.releasePointerCapture(e.pointerId);
      }
      return;
    }

    if (uiStateRef.current.touchAiming) {
      uiStateRef.current.touchAiming = false;
      const s = gameStateRef.current;
      const pt = getCanvasCoords(e);
      uiStateRef.current.hoverPoint = null;
      if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
        canvasRef.current.releasePointerCapture(e.pointerId);
      }
      if (
        s.phase === CONFIG.PHASES.BATTLE &&
        !uiStateRef.current.isAITurn &&
        isPointInPlayerZone(s.currentPlayer, pt.x, pt.y)
      ) {
        triggerShot(pt.x, pt.y);
      }
    }
  };

  const startOnlinePlacement = useCallback(
    (playerNumber, settings) => {
      clearAllTimers();
      setBanner(null);
      setShowOnlineModal(false);
      setWaitingOpponentPlacement(false);

      const nextState = createGameState({
        mode: 'online',
        easyMode: settings.easyMode,
        useTimer: settings.useTimer,
        lastChanceRule: settings.lastChanceRule,
        stickmenCount: settings.stickmenCount,
      });
      nextState.phase = playerNumber === 1 ? CONFIG.PHASES.PLACE_P1 : CONFIG.PHASES.PLACE_P2;
      gameStateRef.current = nextState;
      uiStateRef.current = {
        dragIndex: -1,
        hoverPoint: null,
        foldAnim: null,
        isAITurn: false,
      };
      setScreen('game');
      syncHud();
    },
    [clearAllTimers, syncHud]
  );

  // Online Lobby Waiting Poll (1P waiting for 2P to join)
  useEffect(() => {
    if (!onlineLobby.waitingForOpponent || !onlineLobby.roomCode) return;
    const id = setInterval(async () => {
      try {
        const data = await onlineApi.getRoomState(onlineLobby.roomCode, onlineLobby.playerToken);
        if (data.status === 'PLACING') {
          setOnlineLobby((prev) => ({ ...prev, waitingForOpponent: false }));
          startOnlinePlacement(1, data.settings);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500);
    return () => clearInterval(id);
  }, [onlineLobby.waitingForOpponent, onlineLobby.roomCode, onlineLobby.playerToken, startOnlinePlacement]);

  // Online Game State Sync Poll (Placement, Battle, Result & Opponent Leave Detection)
  useEffect(() => {
    if (screen !== 'game' || hud.mode !== 'online') return;
    const needPlacementPoll = waitingOpponentPlacement;
    const needTurnPoll =
      hud.phase === CONFIG.PHASES.BATTLE && hud.currentPlayer !== onlineRef.current.myPlayer;
    const needRematchPoll = hud.phase === CONFIG.PHASES.RESULT;

    const id = setInterval(async () => {
      if (!onlineRef.current.code || !onlineRef.current.token) return;
      try {
        const data = await onlineApi.getRoomState(onlineRef.current.code, onlineRef.current.token);
        const s = gameStateRef.current;

        if (needPlacementPoll && data.status === 'BATTLE') {
          s.stickmen = data.stickmen;
          s.firstPlayer = data.firstPlayer;
          s.currentPlayer = data.currentPlayer;
          setWaitingOpponentPlacement(false);
          enterBattleTurn();
          return;
        }

        if (needTurnPoll && data.marks && data.marks.length > s.marks.length) {
          const latestMark = data.marks[data.marks.length - 1];
          s.phase = CONFIG.PHASES.FOLDING;
          AUDIO.playPaperFold();
          uiStateRef.current.foldAnim = {
            attacker: latestMark.attacker,
            shotX: latestMark.x,
            shotY: latestMark.y,
            startTime: performance.now(),
            duration: CONFIG.FOLD_DURATION_MS,
            progress: 0,
            stamped: false,
          };
          syncHud();
          return;
        }

        if (needRematchPoll && data.status === 'PLACING') {
          startOnlinePlacement(onlineRef.current.myPlayer, data.settings);
        }
      } catch (err) {
        if (err?.status === 404) {
          exitToHomeOnRoomDestroyed();
        }
      }
    }, 1200);

    return () => clearInterval(id);
  }, [
    screen,
    hud.mode,
    hud.phase,
    hud.currentPlayer,
    waitingOpponentPlacement,
    enterBattleTurn,
    exitToHomeOnRoomDestroyed,
    startOnlinePlacement,
    syncHud,
  ]);

  const handleConfirmPlacement = async () => {
    AUDIO.playClick();
    const s = gameStateRef.current;

    if (s.mode === 'online') {
      const myP = onlineRef.current.myPlayer;
      try {
        const res = await onlineApi.submitPlacement(
          onlineRef.current.code,
          onlineRef.current.token,
          s.stickmen[myP]
        );
        if (res.status === 'BATTLE') {
          const data = await onlineApi.getRoomState(
            onlineRef.current.code,
            onlineRef.current.token
          );
          s.stickmen = data.stickmen;
          s.firstPlayer = data.firstPlayer;
          s.currentPlayer = data.currentPlayer;
          enterBattleTurn();
        } else {
          setWaitingOpponentPlacement(true);
        }
      } catch (err) {
        if (err?.status === 404) {
          exitToHomeOnRoomDestroyed();
          return;
        }
        setBanner({ text: err.message, type: 'miss' });
        addTimeout(() => setBanner(null), 1800);
      }
      return;
    }

    if (s.phase === CONFIG.PHASES.PLACE_P1) {
      if (s.mode === 'local') {
        s.phase = CONFIG.PHASES.CURTAIN_P2;
        syncHud();
      } else {
        startCoinToss();
      }
    } else if (s.phase === CONFIG.PHASES.PLACE_P2) {
      startCoinToss();
    }
  };

  const handleRandomize = () => {
    AUDIO.playClick();
    const s = gameStateRef.current;
    const player = s.phase === CONFIG.PHASES.PLACE_P1 ? 1 : 2;
    s.stickmen[player] = generateRandomStickmen(player, s.stickmenCount);
  };

  const handleCurtainReady = () => {
    AUDIO.playClick();
    const s = gameStateRef.current;
    if (s.phase === CONFIG.PHASES.CURTAIN_P1) s.phase = CONFIG.PHASES.PLACE_P1;
    else if (s.phase === CONFIG.PHASES.CURTAIN_P2) s.phase = CONFIG.PHASES.PLACE_P2;
    syncHud();
  };

  const leaveCurrentOnlineRoom = useCallback(() => {
    const { code, token } = onlineRef.current;
    if (code && token) {
      onlineApi.leaveRoom(code, token).catch(() => {});
    }
    onlineRef.current = { code: '', token: '', myPlayer: 0 };
  }, []);

  // 브라우저 탭/창 닫기 시 방 폭파
  useEffect(() => {
    const handlePageExit = () => {
      const { code, token } = onlineRef.current;
      if (code && token) {
        onlineApi.leaveRoomKeepalive(code, token);
      }
    };
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);
    return () => {
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
    };
  }, []);

  const goHome = () => {
    AUDIO.playClick();
    clearAllTimers();
    leaveCurrentOnlineRoom();
    setWaitingOpponentPlacement(false);
    gameStateRef.current.phase = CONFIG.PHASES.TITLE;
    setScreen('title');
    syncHud();
  };

  const handleCreateOnlineRoom = async () => {
    AUDIO.playClick();
    setOnlineLobby((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const res = await onlineApi.createRoom({
        stickmenCount: options.stickmenCount,
        easyMode: options.easyMode,
        useTimer: options.useTimer,
        lastChanceRule: options.lastChanceRule,
      });
      onlineRef.current = {
        code: res.roomCode,
        token: res.playerToken,
        myPlayer: 1,
      };
      setOnlineLobby((prev) => ({
        ...prev,
        roomCode: res.roomCode,
        playerNumber: 1,
        playerToken: res.playerToken,
        waitingForOpponent: true,
        loading: false,
      }));
    } catch (err) {
      setOnlineLobby((prev) => ({ ...prev, loading: false, error: err.message }));
    }
  };

  const handleJoinOnlineRoom = async () => {
    AUDIO.playClick();
    if (!onlineLobby.joinCode.trim()) {
      setOnlineLobby((prev) => ({ ...prev, error: '친구 코드를 입력해주세요.' }));
      return;
    }
    setOnlineLobby((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const res = await onlineApi.joinRoom(onlineLobby.joinCode);
      onlineRef.current = {
        code: res.roomCode,
        token: res.playerToken,
        myPlayer: 2,
      };
      setOnlineLobby((prev) => ({
        ...prev,
        roomCode: res.roomCode,
        playerNumber: 2,
        playerToken: res.playerToken,
        waitingForOpponent: false,
        loading: false,
      }));
      startOnlinePlacement(2, res.settings);
    } catch (err) {
      setOnlineLobby((prev) => ({ ...prev, loading: false, error: err.message }));
    }
  };

  const handleRematch = async () => {
    if (hud.mode !== 'online') {
      startNewGame(hud.mode);
      return;
    }
    try {
      await onlineApi.requestRematch(onlineRef.current.code, onlineRef.current.token);
      startOnlinePlacement(onlineRef.current.myPlayer, gameStateRef.current);
    } catch (err) {
      if (err?.status === 404) {
        exitToHomeOnRoomDestroyed();
        return;
      }
      setBanner({ text: err.message, type: 'miss' });
      addTimeout(() => setBanner(null), 1800);
    }
  };

  const toggleSound = () => {
    const next = !muted;
    setMuted(next);
    AUDIO.setMuted(next);
    if (!next) AUDIO.playClick();
  };

  const isPlacement =
    hud.phase === CONFIG.PHASES.PLACE_P1 || hud.phase === CONFIG.PHASES.PLACE_P2;
  const isBattle =
    hud.phase === CONFIG.PHASES.BATTLE || hud.phase === CONFIG.PHASES.FOLDING;
  const isCurtain =
    hud.phase === CONFIG.PHASES.CURTAIN_P1 || hud.phase === CONFIG.PHASES.CURTAIN_P2;
  const curtainPlayer = hud.phase === CONFIG.PHASES.CURTAIN_P1 ? 1 : 2;

  const getTurnLabel = () => {
    if (hud.phase === CONFIG.PHASES.PLACE_P1 || hud.phase === CONFIG.PHASES.CURTAIN_P1)
      return '1P 스틱맨 배치';
    if (hud.phase === CONFIG.PHASES.PLACE_P2 || hud.phase === CONFIG.PHASES.CURTAIN_P2)
      return '2P 스틱맨 배치';
    if (hud.phase === CONFIG.PHASES.COIN_TOSS) return '선공 결정 중';
    if (isBattle) {
      const name = hud.currentPlayer === 1 ? '1P' : hud.mode === 'ai' ? 'AI' : '2P';
      if (hud.lastChancePendingFor === hud.currentPlayer) return `${name} 마지막 동점 기회!`;
      return `${name} 공격 턴 (T${hud.turnNumber})`;
    }
    return '';
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">📄</span>
          <h1>
            접어서 맞혀라! <small>스틱맨 데칼코마니 대전</small>
          </h1>
        </div>
        <div className="header-actions">
          <button
            className="icon-btn"
            onClick={() => {
              AUDIO.playClick();
              setShowRules(true);
            }}
          >
            ❓ 규칙
          </button>
          <button className="icon-btn" onClick={toggleSound}>
            {muted ? '🔇 음소거' : '🔊 소리'}
          </button>
          {screen === 'game' && (
            <button className="icon-btn" onClick={goHome}>
              🏠 홈
            </button>
          )}
        </div>
      </header>

      <main className="stage">
        {screen === 'title' && (
          <section className="paper-card title-card">
            <div className="title-badge">2인 턴제 추리 · 심리전</div>
            <h2 className="game-logo">접어서 맞혀라!</h2>
            {roomNotice && <div className="online-error" style={{ marginBottom: 14 }}>{roomNotice}</div>}
            <p className="subtitle">
              종이 한 장을 반으로 접어, 대칭 위치에 잉크 도장을 찍어
              <br />
              상대 스틱맨의 <strong>머리</strong>를 맞혀 모두 쓰러뜨리세요!
            </p>

            <div className="mode-grid">
              <button className="mode-btn p1-accent" onClick={() => startNewGame('local')}>
                <span className="mode-emoji">👥</span>
                <strong>로컬 2인 대전</strong>
                <span>한 화면에서 1P vs 2P 번갈아 플레이</span>
              </button>
              <button className="mode-btn p2-accent" onClick={() => startNewGame('ai')}>
                <span className="mode-emoji">🤖</span>
                <strong>싱글 플레이 (vs AI)</strong>
                <span>컴퓨터 상대와 데칼코마니 심리전</span>
              </button>
              <button
                className="mode-btn online-accent"
                onClick={() => {
                  AUDIO.playClick();
                  setRoomNotice('');
                  setOnlineLobby({
                    roomCode: '',
                    joinCode: '',
                    playerNumber: 0,
                    playerToken: '',
                    waitingForOpponent: false,
                    loading: false,
                    error: '',
                    copied: false,
                  });
                  setShowOnlineModal(true);
                }}
              >
                <span className="mode-emoji">🌐</span>
                <strong>온라인 대전 (친구 코드)</strong>
                <span>방 코드로 친구와 원격 대결</span>
              </button>
            </div>

            <div className="options-panel">
              <h3>게임 설정</h3>
              <div className="options-list">
                <div className="option-item option-row-between">
                  <span className="option-text">
                    <strong>스틱맨 개수</strong>
                    <small>플레이어당 배치할 스틱맨 수 (1~10명)</small>
                  </span>
                  <div className="stepper">
                    <button
                      type="button"
                      className="stepper-btn"
                      disabled={options.stickmenCount <= CONFIG.MIN_STICKMEN_COUNT}
                      onClick={() =>
                        setOptions((o) => ({
                          ...o,
                          stickmenCount: Math.max(CONFIG.MIN_STICKMEN_COUNT, o.stickmenCount - 1),
                        }))
                      }
                    >
                      −
                    </button>
                    <span className="stepper-val">{options.stickmenCount}명</span>
                    <button
                      type="button"
                      className="stepper-btn"
                      disabled={options.stickmenCount >= CONFIG.MAX_STICKMEN_COUNT}
                      onClick={() =>
                        setOptions((o) => ({
                          ...o,
                          stickmenCount: Math.min(CONFIG.MAX_STICKMEN_COUNT, o.stickmenCount + 1),
                        }))
                      }
                    >
                      +
                    </button>
                  </div>
                </div>

                <label className="option-item">
                  <input
                    type="checkbox"
                    checked={options.easyMode}
                    onChange={(e) => setOptions((o) => ({ ...o, easyMode: e.target.checked }))}
                  />
                  <span className="option-text">
                    <strong>쉬운 모드 (대칭 미리보기)</strong>
                    <small>조준할 때 반대편 대칭 위치를 어렴풋이 표시합니다</small>
                  </span>
                </label>

                <label className="option-item">
                  <input
                    type="checkbox"
                    checked={options.useTimer}
                    onChange={(e) => setOptions((o) => ({ ...o, useTimer: e.target.checked }))}
                  />
                  <span className="option-text">
                    <strong>턴 타이머 (20초)</strong>
                    <small>제한 시간 안에 잉크 점을 찍어야 합니다</small>
                  </span>
                </label>

                <label className="option-item">
                  <input
                    type="checkbox"
                    checked={options.lastChanceRule}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, lastChanceRule: e.target.checked }))
                    }
                  />
                  <span className="option-text">
                    <strong>후공 마지막 기회 (밸런스 보정)</strong>
                    <small>선공이 먼저 전원 처치해도 후공에게 동점 기회를 1회 부여합니다</small>
                  </span>
                </label>

                <div className="option-item option-row-between">
                  <span className="option-text">
                    <strong>AI 난이도</strong>
                    <small>싱글 플레이 시 AI의 대칭 조준 정확도</small>
                  </span>
                  <select
                    className="sketch-select"
                    value={options.aiDifficulty}
                    onChange={(e) => setOptions((o) => ({ ...o, aiDifficulty: e.target.value }))}
                  >
                    <option value="easy">쉬움 (실수 많음)</option>
                    <option value="normal">보통 (균형)</option>
                    <option value="hard">어려움 (정밀 저격)</option>
                  </select>
                </div>
              </div>
            </div>
          </section>
        )}

        {screen === 'game' && (
          <section className="game-container">
            <div className="hud-bar">
              <div
                className={`player-hud p1-hud ${
                  isBattle && hud.currentPlayer === 1 ? 'active-turn' : ''
                }`}
              >
                <div className="player-tag">
                  <span className="ink-dot p1-dot" />
                  <span>1P (파랑)</span>
                </div>
                <div className="stickman-pips" aria-label="1P 남은 스틱맨">
                  {Array.from({ length: hud.stickmenCount }).map((_, i) => (
                    <span key={i} className={`pip ${i >= hud.p1Alive ? 'dead' : ''}`} />
                  ))}
                </div>
              </div>

              <div className="turn-banner">
                <span>{getTurnLabel()}</span>
                {timerActive && (
                  <span className={`timer-badge ${timeLeft <= 5 ? 'urgent' : ''}`}>
                    {timeLeft}s
                  </span>
                )}
              </div>

              <div
                className={`player-hud p2-hud ${
                  isBattle && hud.currentPlayer === 2 ? 'active-turn' : ''
                }`}
              >
                <div className="stickman-pips" aria-label="2P 남은 스틱맨">
                  {Array.from({ length: hud.stickmenCount }).map((_, i) => (
                    <span key={i} className={`pip ${i >= hud.p2Alive ? 'dead' : ''}`} />
                  ))}
                </div>
                <div className="player-tag">
                  <span>{hud.mode === 'ai' ? 'AI (빨강)' : '2P (빨강)'}</span>
                  <span className="ink-dot p2-dot" />
                </div>
              </div>
            </div>

            <div className="canvas-wrapper">
              <canvas
                ref={canvasRef}
                className="game-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={() => {
                  uiStateRef.current.hoverPoint = null;
                }}
              />

              {isCurtain && (
                <div className="overlay-card">
                  <div className="curtain-box">
                    <div className="curtain-icon">🙈</div>
                    <h3>{curtainPlayer}P 배치 차례입니다</h3>
                    <p>
                      {curtainPlayer === 1 ? '2P' : '1P'}는 화면을 보지 마세요! 준비가 되면 아래
                      버튼을 눌러주세요.
                    </p>
                    <button className="primary-btn" onClick={handleCurtainReady}>
                      배치 시작하기
                    </button>
                  </div>
                </div>
              )}

              {coinState.visible && (
                <div className="overlay-card">
                  <div className="coin-box">
                    <h3>선공 결정 코인 토스!</h3>
                    <div
                      className="coin"
                      style={{
                        transform: coinState.transform,
                        transition: coinState.transition,
                      }}
                    >
                      <div className="coin-face coin-front">1P</div>
                      <div className="coin-face coin-back">2P</div>
                    </div>
                    <p className="coin-result-text">{coinState.text}</p>
                  </div>
                </div>
              )}

              {waitingOpponentPlacement && (
                <div className="overlay-card">
                  <div className="curtain-box">
                    <div className="curtain-icon">⏳</div>
                    <h3>상대방 배치 대기 중...</h3>
                    <p>
                      방 코드: <strong>{onlineRef.current.code}</strong>
                      <br />
                      상대방이 스틱맨 배치를 완료하면 자동으로 전투가 시작됩니다.
                    </p>
                  </div>
                </div>
              )}

              {banner && <div className={`action-banner ${banner.type}`}>{banner.text}</div>}
            </div>

            <div className="bottom-bar">
              {isPlacement && (
                <div className="controls-row">
                  <div className="hint-text">
                    자기 영역에 스틱맨 {hud.stickmenCount}명을 드래그해서 배치하세요. (점선 원 = 머리 히트박스)
                  </div>
                  <div className="btn-group">
                    <button className="secondary-btn" onClick={handleRandomize}>
                      🎲 랜덤 배치
                    </button>
                    <button className="primary-btn" onClick={handleConfirmPlacement}>
                      ✅ 배치 완료
                    </button>
                  </div>
                </div>
              )}

              {isBattle && (
                <div className="controls-row">
                  <div className="hint-text">
                    {hud.mode === 'ai' && hud.currentPlayer === 2
                      ? 'AI가 종이를 접을 위치를 계산하고 있습니다...'
                      : hud.mode === 'online' && hud.currentPlayer !== onlineRef.current.myPlayer
                      ? `상대방(${hud.currentPlayer}P)이 종이를 접을 위치를 조준하고 있습니다...`
                      : `${hud.currentPlayer === 1 ? '1P' : '2P'} 차례: 내 영역을 클릭해 상대 스틱맨의 머리를 노리세요!`}
                  </div>
                  <div className="battle-legend">
                    <span className="legend-item">
                      <i className="dot-alive" /> 생존
                    </span>
                    <span className="legend-item">
                      <i className="dot-miss" /> 빗나간 자국
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {screen === 'game' && hud.phase === CONFIG.PHASES.RESULT && (
          <div className="modal-backdrop">
            <div className="paper-card result-card">
              <div className="result-trophy">{hud.winner === 'draw' ? '🤝' : '🏆'}</div>
              <h2>
                {hud.winner === 'draw'
                  ? '무승부!'
                  : `${
                      hud.winner === 1
                        ? '1P (파랑)'
                        : hud.mode === 'ai'
                        ? 'AI (빨강)'
                        : '2P (빨강)'
                    } 승리!`}
              </h2>
              <p>
                {hud.winner === 'draw'
                  ? '후공 마지막 기회에서 극적인 동점을 기록했습니다!'
                  : `상대 스틱맨 ${hud.stickmenCount}명을 모두 쓰러뜨렸습니다!`}
              </p>

              <div className="stats-grid">
                <div className="stat-box">
                  <span className="stat-label">총 턴 수</span>
                  <strong>{hud.turnNumber}턴</strong>
                </div>
                <div className="stat-box">
                  <span className="stat-label">1P 명중 / 시도</span>
                  <strong>
                    {hud.stats[1].hits} / {hud.stats[1].shots}
                  </strong>
                </div>
                <div className="stat-box">
                  <span className="stat-label">{hud.mode === 'ai' ? 'AI' : '2P'} 명중 / 시도</span>
                  <strong>
                    {hud.stats[2].hits} / {hud.stats[2].shots}
                  </strong>
                </div>
              </div>

              <div className="result-actions">
                <button className="primary-btn" onClick={handleRematch}>
                  🔄 다시 대결
                </button>
                <button className="secondary-btn" onClick={goHome}>
                  🏠 타이틀로
                </button>
              </div>
            </div>
          </div>
        )}

        {showOnlineModal && (
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                leaveCurrentOnlineRoom();
                setOnlineLobby((prev) => ({ ...prev, waitingForOpponent: false }));
                setShowOnlineModal(false);
              }
            }}
          >
            <div className="paper-card online-card">
              <button
                className="close-x"
                aria-label="닫기"
                onClick={() => {
                  leaveCurrentOnlineRoom();
                  setOnlineLobby((prev) => ({ ...prev, waitingForOpponent: false }));
                  setShowOnlineModal(false);
                }}
              >
                ✕
              </button>
              <h2>🌐 온라인 대전</h2>
              <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>
                친구에게 방 코드를 공유하거나, 받은 코드로 입장하세요.
              </p>

              <div className="online-section">
                <h3>방 만들기 (1P)</h3>
                {!onlineLobby.roomCode ? (
                  <button
                    className="primary-btn"
                    disabled={onlineLobby.loading}
                    onClick={handleCreateOnlineRoom}
                  >
                    {onlineLobby.loading ? '생성 중...' : '✨ 새 방 코드 만들기'}
                  </button>
                ) : (
                  <div>
                    <div className="code-display">{onlineLobby.roomCode}</div>
                    <button
                      className="secondary-btn"
                      onClick={() => {
                        navigator.clipboard?.writeText(onlineLobby.roomCode);
                        setOnlineLobby((prev) => ({ ...prev, copied: true }));
                      }}
                    >
                      {onlineLobby.copied ? '✅ 복사됨!' : '📋 코드 복사'}
                    </button>
                    <div className="online-status-pill">친구 입장을 기다리는 중...</div>
                  </div>
                )}
              </div>

              <div className="online-section">
                <h3>친구 코드로 참가 (2P)</h3>
                <div className="code-input-row">
                  <input
                    className="code-input"
                    maxLength={6}
                    placeholder="A3K9P2"
                    value={onlineLobby.joinCode}
                    onChange={(e) =>
                      setOnlineLobby((prev) => ({
                        ...prev,
                        joinCode: e.target.value.toUpperCase(),
                      }))
                    }
                  />
                  <button
                    className="primary-btn"
                    disabled={onlineLobby.loading}
                    onClick={handleJoinOnlineRoom}
                  >
                    입장하기
                  </button>
                </div>
              </div>

              {onlineLobby.error && <div className="online-error">{onlineLobby.error}</div>}
            </div>
          </div>
        )}

        {showRules && (
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowRules(false);
            }}
          >
            <div className="paper-card rules-card">
              <button
                className="close-x"
                aria-label="닫기"
                onClick={() => setShowRules(false)}
              >
                ✕
              </button>
              <h2>📖 게임 방법</h2>
              <ol className="rules-list">
                <li>
                  <strong>배치 단계:</strong> 각자 자기 영역(1P 왼쪽 파랑, 2P 오른쪽 빨강)에
                  설정한 개수만큼 스틱맨을 배치합니다.
                </li>
                <li>
                  <strong>공개 & 선공 결정:</strong> 배치가 끝나면 양쪽 스틱맨이 공개되고 코인 토스로
                  선공을 정합니다.
                </li>
                <li>
                  <strong>데칼코마니 저격:</strong> 내 영역에 잉크 점을 찍으면 종이가 중앙선 기준으로
                  접히면서 <strong>좌우 대칭 위치 (W - x, y)</strong>에 찍힙니다.
                </li>
                <li>
                  <strong>머리 히트박스 (50% 이상):</strong> 찍힌 잉크가 상대 스틱맨{' '}
                  <strong>머리 면적의 50% 이상</strong>을 덮어야 명중으로 판정됩니다! (스치기만 하면 빗나감)
                </li>
                <li>
                  <strong>턴 교대 & 승리:</strong> 명중하든 빗나가든 턴은 교대되며, 상대 스틱맨을
                  모두 쓰러뜨리면 승리합니다.
                </li>
              </ol>
              <div className="rules-tip">
                💡 <strong>심리전 팁:</strong> 몸통이나 다리에 맞아도 빗나가므로, 상대 스틱맨의{' '}
                <strong>머리 높이(y)</strong>와 <strong>대칭 거리</strong>를 정확히 계산하세요!
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
