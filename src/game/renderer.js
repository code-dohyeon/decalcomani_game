import { CONFIG } from './constants.js';
import { getMirrorPoint, isPointInPlayerZone } from './gameLogic.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.particles = [];
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = CONFIG.PAPER_W * this.dpr;
    this.canvas.height = CONFIG.PAPER_H * this.dpr;
  }

  triggerShake(intensity = 8, durationMs = 280) {
    this.shakeIntensity = intensity;
    this.shakeTime = durationMs;
  }

  spawnParticles(x, y, color, count = 18) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 5.5;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2 + Math.random() * 4.5,
        color,
        life: 1,
        decay: 0.02 + Math.random() * 0.025,
      });
    }
  }

  updateParticles(dtMs) {
    const dtFactor = dtMs / 16.67;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dtFactor;
      p.y += p.vy * dtFactor;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= p.decay * dtFactor;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dtMs);
    }
  }

  drawPaperBase(ctx, xStart, width) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(xStart, 0, width, CONFIG.PAPER_H);
    ctx.clip();

    // Clean warm unlined paper (no grid)
    ctx.fillStyle = CONFIG.COLORS.PAPER;
    ctx.fillRect(xStart, 0, width, CONFIG.PAPER_H);

    // Subtle zone tint
    if (xStart < CONFIG.CENTER_X) {
      ctx.fillStyle = 'rgba(29, 78, 216, 0.025)';
      ctx.fillRect(0, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);
    }
    if (xStart + width > CONFIG.CENTER_X) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.025)';
      ctx.fillRect(CONFIG.CENTER_X, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);
    }

    ctx.restore();
  }

  drawCreaseLine(ctx) {
    ctx.save();
    const grad = ctx.createLinearGradient(CONFIG.CENTER_X - 16, 0, CONFIG.CENTER_X + 16, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.08)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(CONFIG.CENTER_X - 16, 0, 32, CONFIG.PAPER_H);

    ctx.strokeStyle = CONFIG.COLORS.CREASE;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(CONFIG.CENTER_X, 8);
    ctx.lineTo(CONFIG.CENTER_X, CONFIG.PAPER_H - 8);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = '#6b7280';
    ctx.font = '700 12px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('접는 선', CONFIG.CENTER_X, 22);
    ctx.restore();
  }

  drawZoneLabels(ctx, state) {
    ctx.save();
    ctx.font = '700 14px "Gaegu", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(29, 78, 216, 0.55)';
    ctx.fillText('1P 영역', 18, 26);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(220, 38, 38, 0.55)';
    ctx.fillText(state.mode === 'ai' ? 'AI 영역' : '2P 영역', CONFIG.PAPER_W - 18, 26);
    ctx.restore();
  }

  drawStickman(ctx, s, player, time, isPlacement, isDragged) {
    const color = player === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
    ctx.save();
    ctx.translate(s.x, s.y);

    if (!s.alive) {
      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = CONFIG.COLORS.DEAD;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.rotate(player === 1 ? -0.45 : 0.45);

      ctx.beginPath();
      ctx.arc(-10, 0, 7, 0, Math.PI * 2);
      ctx.stroke();

      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-13, -2); ctx.lineTo(-9, 2);
      ctx.moveTo(-9, -2); ctx.lineTo(-13, 2);
      ctx.stroke();

      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-3, 0); ctx.lineTo(12, 2);
      ctx.moveTo(2, 0); ctx.lineTo(7, -8);
      ctx.moveTo(2, 0); ctx.lineTo(6, 9);
      ctx.moveTo(12, 2); ctx.lineTo(20, -5);
      ctx.moveTo(12, 2); ctx.lineTo(19, 8);
      ctx.stroke();

      ctx.strokeStyle = player === 1 ? CONFIG.COLORS.P2 : CONFIG.COLORS.P1;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, -14); ctx.lineTo(14, 14);
      ctx.moveTo(14, -14); ctx.lineTo(-14, 14);
      ctx.stroke();

      ctx.restore();
      return;
    }

    const bob = Math.sin(time * 0.004 + (s.poseSeed || 0)) * 2;
    const wave = Math.sin(time * 0.005 + (s.poseSeed || 0)) * 3.5;

    // Head-only hitbox ring hint during placement or drag
    if (isPlacement || isDragged) {
      ctx.beginPath();
      ctx.arc(0, CONFIG.HEAD_OFFSET_Y, CONFIG.HEAD_RADIUS + 4, 0, Math.PI * 2);
      ctx.fillStyle = player === 1 ? 'rgba(29, 78, 216, 0.10)' : 'rgba(220, 38, 38, 0.10)';
      ctx.fill();
      ctx.strokeStyle = player === 1 ? 'rgba(29, 78, 216, 0.45)' : 'rgba(220, 38, 38, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (isDragged) {
      ctx.scale(1.12, 1.12);
    }

    ctx.strokeStyle = color;
    ctx.fillStyle = CONFIG.COLORS.PAPER;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Head (hitbox)
    ctx.beginPath();
    ctx.arc(0, CONFIG.HEAD_OFFSET_Y + bob * 0.35, CONFIG.HEAD_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Torso
    ctx.beginPath();
    ctx.moveTo(0, CONFIG.HEAD_OFFSET_Y + CONFIG.HEAD_RADIUS + bob * 0.35);
    ctx.lineTo(0, 8 + bob * 0.2);
    ctx.stroke();

    // Arms
    ctx.beginPath();
    ctx.moveTo(-10, -1 + wave * 0.6);
    ctx.lineTo(0, 0 + bob * 0.25);
    ctx.lineTo(10, -1 - wave * 0.6);
    ctx.stroke();

    // Legs
    ctx.beginPath();
    ctx.moveTo(-8, 19);
    ctx.lineTo(0, 8 + bob * 0.2);
    ctx.lineTo(8, 19);
    ctx.stroke();

    ctx.restore();
  }

  drawInkBlot(ctx, x, y, color, radius, alpha = 0.78, isMiss = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    const blobs = [
      { dx: radius * 0.9, dy: -radius * 0.5, r: radius * 0.28 },
      { dx: -radius * 0.85, dy: radius * 0.6, r: radius * 0.24 },
      { dx: radius * 0.3, dy: radius * 0.95, r: radius * 0.2 },
    ];
    for (const b of blobs) {
      ctx.beginPath();
      ctx.arc(b.dx, b.dy, b.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isMiss) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMarks(ctx, marks, sideFilter = 'all') {
    for (const m of marks) {
      const color = m.attacker === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
      const showOrig =
        sideFilter === 'all' ||
        (sideFilter === 'left' && m.x < CONFIG.CENTER_X) ||
        (sideFilter === 'right' && m.x >= CONFIG.CENTER_X);
      if (showOrig) {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const showMirror =
        sideFilter === 'all' ||
        (sideFilter === 'left' && m.mirrorX < CONFIG.CENTER_X) ||
        (sideFilter === 'right' && m.mirrorX >= CONFIG.CENTER_X);
      if (showMirror) {
        this.drawInkBlot(
          ctx,
          m.mirrorX,
          m.mirrorY,
          m.hit ? color : '#64748b',
          CONFIG.INK_RADIUS,
          m.hit ? 0.55 : 0.45,
          !m.hit
        );
      }
    }
  }

  drawHiddenMask(ctx, side) {
    const x = side === 1 ? 0 : CONFIG.CENTER_X;
    ctx.save();
    ctx.fillStyle = 'rgba(229, 223, 208, 0.94)';
    ctx.fillRect(x, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);

    ctx.strokeStyle = 'rgba(107, 114, 128, 0.14)';
    ctx.lineWidth = 2;
    for (let i = -CONFIG.PAPER_H; i < CONFIG.CENTER_X + CONFIG.PAPER_H; i += 24) {
      ctx.beginPath();
      ctx.moveTo(x + i, 0);
      ctx.lineTo(x + i + CONFIG.PAPER_H, CONFIG.PAPER_H);
      ctx.stroke();
    }

    ctx.fillStyle = '#4b5563';
    ctx.font = '700 22px "Gaegu", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('상대 영역 (비공개)', x + CONFIG.CENTER_X / 2, CONFIG.PAPER_H / 2);
    ctx.restore();
  }

  drawAimPreview(ctx, state, hoverPoint) {
    if (!hoverPoint) return;
    const p = state.currentPlayer;
    const color = p === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
    if (!isPointInPlayerZone(p, hoverPoint.x, hoverPoint.y)) return;

    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(hoverPoint.x, hoverPoint.y, CONFIG.INK_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(hoverPoint.x, hoverPoint.y, CONFIG.INK_RADIUS + 6, 0, Math.PI * 2);
    ctx.stroke();

    if (state.easyMode) {
      const mirror = getMirrorPoint(hoverPoint.x, hoverPoint.y, CONFIG.PAPER_W);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(mirror.x, mirror.y, CONFIG.HIT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(mirror.x, mirror.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  render(state, uiState, time) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (this.shakeTime > 0) {
      const dx = (Math.random() - 0.5) * this.shakeIntensity;
      const dy = (Math.random() - 0.5) * this.shakeIntensity;
      ctx.translate(dx, dy);
    }

    const isPlacement1 = state.phase === CONFIG.PHASES.PLACE_P1;
    const isPlacement2 = state.phase === CONFIG.PHASES.PLACE_P2;
    const isPlacement = isPlacement1 || isPlacement2;

    if (state.phase === CONFIG.PHASES.FOLDING && uiState.foldAnim) {
      this.renderFoldingFrame(ctx, state, uiState.foldAnim, time);
    } else {
      this.drawPaperBase(ctx, 0, CONFIG.PAPER_W);
      this.drawZoneLabels(ctx, state);
      this.drawMarks(ctx, state.marks, 'all');

      if (!isPlacement2) {
        state.stickmen[1].forEach((s, idx) => {
          const dragged = isPlacement1 && uiState.dragIndex === idx;
          this.drawStickman(ctx, s, 1, time, isPlacement1, dragged);
        });
      }
      if (!isPlacement1) {
        state.stickmen[2].forEach((s, idx) => {
          const dragged = isPlacement2 && uiState.dragIndex === idx;
          this.drawStickman(ctx, s, 2, time, isPlacement2, dragged);
        });
      }

      if (isPlacement1) this.drawHiddenMask(ctx, 2);
      if (isPlacement2) this.drawHiddenMask(ctx, 1);

      this.drawCreaseLine(ctx);

      if (state.phase === CONFIG.PHASES.BATTLE && !uiState.isAITurn) {
        this.drawAimPreview(ctx, state, uiState.hoverPoint);
      }
    }

    this.drawParticles(ctx);
    ctx.restore();
  }

  renderFoldingFrame(ctx, state, foldAnim, time) {
    const { attacker, shotX, shotY, progress, stamped } = foldAnim;
    const defender = attacker === 1 ? 2 : 1;

    let angle = 0;
    if (progress < 0.45) {
      const t = progress / 0.45;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      angle = ease * Math.PI;
    } else if (progress <= 0.55) {
      angle = Math.PI;
    } else {
      const t = (progress - 0.55) / 0.45;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      angle = (1 - ease) * Math.PI;
    }

    const cosA = Math.cos(angle);
    const defXStart = defender === 1 ? 0 : CONFIG.CENTER_X;
    const attXStart = attacker === 1 ? 0 : CONFIG.CENTER_X;
    const defSide = defender === 1 ? 'left' : 'right';
    const attSide = attacker === 1 ? 'left' : 'right';

    this.drawPaperBase(ctx, defXStart, CONFIG.CENTER_X);
    this.drawMarks(ctx, state.marks, defSide);
    state.stickmen[defender].forEach((s) => this.drawStickman(ctx, s, defender, time, false, false));

    if (stamped) {
      const mirror = getMirrorPoint(shotX, shotY, CONFIG.PAPER_W);
      const color = attacker === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
      this.drawInkBlot(ctx, mirror.x, mirror.y, color, CONFIG.INK_RADIUS, 0.85, false);
    }

    const shadowAlpha = (1 - Math.abs(cosA)) * 0.18 + (cosA < 0 ? 0.08 : 0);
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha})`;
    ctx.fillRect(defXStart, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);

    if (cosA < 0) {
      ctx.fillStyle = '#d6cebc';
      ctx.fillRect(attXStart, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);
    }

    ctx.save();
    ctx.translate(CONFIG.CENTER_X, 0);
    ctx.scale(cosA, 1);
    ctx.translate(-CONFIG.CENTER_X, 0);

    if (cosA >= 0) {
      this.drawPaperBase(ctx, attXStart, CONFIG.CENTER_X);
      this.drawMarks(ctx, state.marks, attSide);
      state.stickmen[attacker].forEach((s) => this.drawStickman(ctx, s, attacker, time, false, false));
      const color = attacker === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
      this.drawInkBlot(ctx, shotX, shotY, color, CONFIG.INK_RADIUS, 0.9, false);
    } else {
      ctx.fillStyle = CONFIG.COLORS.PAPER_BACK;
      ctx.fillRect(attXStart, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);
      ctx.strokeStyle = 'rgba(55, 65, 81, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(attXStart, 0, CONFIG.CENTER_X, CONFIG.PAPER_H);

      const color = attacker === 1 ? CONFIG.COLORS.P1 : CONFIG.COLORS.P2;
      this.drawInkBlot(ctx, shotX, shotY, color, CONFIG.INK_RADIUS, 0.28, false);
    }
    ctx.restore();

    this.drawZoneLabels(ctx, state);
    this.drawCreaseLine(ctx);
  }
}
