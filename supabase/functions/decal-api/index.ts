// Supabase Edge Function: decal-api
// 배포: supabase functions deploy decal-api
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-player-token',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

const PAPER_W = 1000;
const PAPER_H = 600;
const CENTER_X = 500;
const HEAD_OFFSET_Y = -12;
const HEAD_RADIUS = 8;
const INK_RADIUS = 10;
const REQUIRED_HEAD_OVERLAP = 0.5;
const EDGE_MARGIN = 38;
const CENTER_MARGIN = 34;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function getCircleIntersectionArea(r1: number, r2: number, d: number): number {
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

function isHeadHit(headX: number, headY: number, inkX: number, inkY: number): boolean {
  const d = Math.hypot(headX - inkX, headY - inkY);
  const area = getCircleIntersectionArea(HEAD_RADIUS, INK_RADIUS, d);
  const headArea = Math.PI * HEAD_RADIUS * HEAD_RADIUS;
  return area / headArea >= REQUIRED_HEAD_OVERLAP;
}

function isInPlayerZone(player: number, x: number, y: number): boolean {
  const minY = EDGE_MARGIN + Math.abs(HEAD_OFFSET_Y);
  const maxY = PAPER_H - EDGE_MARGIN;
  if (player === 1) {
    return x >= EDGE_MARGIN && x <= CENTER_X - CENTER_MARGIN && y >= minY && y <= maxY;
  }
  return x >= CENTER_X + CENTER_MARGIN && x <= PAPER_W - EDGE_MARGIN && y >= minY && y <= maxY;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  );

  const url = new URL(req.url);
  // Strip function prefix (/functions/v1/decal-api or /decal-api)
  const path = url.pathname.replace(/^.*\/decal-api/, '') || '/';
  const playerToken = req.headers.get('x-player-token') ?? '';

  try {
    // 1. POST /rooms - 방 생성
    if (req.method === 'POST' && path === '/rooms') {
      const body = await req.json().catch(() => ({}));
      const settings = {
        stickmenCount: Math.max(1, Math.min(10, Number(body.stickmenCount) || 5)),
        easyMode: Boolean(body.easyMode),
        useTimer: Boolean(body.useTimer),
        lastChanceRule: body.lastChanceRule !== undefined ? Boolean(body.lastChanceRule) : true,
      };

      const code = generateRoomCode();
      const { data: room, error } = await supabase
        .from('rooms')
        .insert({ code, status: 'WAITING', settings })
        .select('*')
        .single();

      if (error || !room) return json({ error: error?.message || '방 생성 실패' }, 500);

      return json({
        roomId: room.id,
        roomCode: room.code,
        playerNumber: 1,
        playerToken: room.p1_token,
        settings: room.settings,
      });
    }

    // Parse /rooms/:code...
    const match = path.match(/^\/rooms\/([A-Z0-9]{4,8})(\/.*)?$/i);
    if (!match) return json({ error: 'Not Found' }, 404);

    const code = match[1].toUpperCase();
    const subPath = match[2] || '';

    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('code', code)
      .single();

    if (roomErr || !room) return json({ error: '방을 찾을 수 없습니다.' }, 404);

    // 2. POST /rooms/:code/join - 친구 코드로 참가
    if (req.method === 'POST' && subPath === '/join') {
      if (room.p2_token) {
        return json({ error: '이미 정원이 가득 찬 방입니다.' }, 409);
      }
      const p2Token = crypto.randomUUID();
      const { data: updated, error } = await supabase
        .from('rooms')
        .update({ p2_token: p2Token, status: 'PLACING' })
        .eq('id', room.id)
        .select('*')
        .single();

      if (error || !updated) return json({ error: '방 참가 실패' }, 500);

      return json({
        roomId: updated.id,
        roomCode: updated.code,
        playerNumber: 2,
        playerToken: updated.p2_token,
        settings: updated.settings,
      });
    }

    // Authenticate player for remaining endpoints
    const myPlayer =
      playerToken && playerToken === room.p1_token
        ? 1
        : playerToken && playerToken === room.p2_token
        ? 2
        : 0;
    if (!myPlayer) return json({ error: '유효하지 않은 플레이어 토큰입니다.' }, 401);

    // 3. GET /rooms/:code - 방 상태 조회 (배치 중 상대 정보 차단)
    if (req.method === 'GET' && subPath === '') {
      const revealBoth = room.status === 'BATTLE' || room.status === 'RESULT';
      return json({
        roomCode: room.code,
        status: room.status,
        settings: room.settings,
        myPlayer,
        p1Ready: room.p1_ready,
        p2Ready: room.p2_ready,
        firstPlayer: room.first_player,
        currentPlayer: room.current_player,
        turnNumber: room.turn_number,
        lastChancePendingFor: room.last_chance_pending_for,
        winner: room.winner === '1' ? 1 : room.winner === '2' ? 2 : room.winner,
        marks: room.marks,
        stats: room.stats,
        stickmen: {
          1: revealBoth || myPlayer === 1 ? room.p1_stickmen : [],
          2: revealBoth || myPlayer === 2 ? room.p2_stickmen : [],
        },
      });
    }

    // 4. POST /rooms/:code/placement - 스틱맨 배치 제출
    if (req.method === 'POST' && subPath === '/placement') {
      if (room.status !== 'PLACING') {
        return json({ error: '현재 배치 단계가 아닙니다.' }, 400);
      }
      const { stickmen } = await req.json();
      const expectedCount = room.settings?.stickmenCount ?? 5;
      if (!Array.isArray(stickmen) || stickmen.length !== expectedCount) {
        return json({ error: `스틱맨 ${expectedCount}명을 배치해야 합니다.` }, 400);
      }
      for (const s of stickmen) {
        if (!isInPlayerZone(myPlayer, s.x, s.y)) {
          return json({ error: '자기 영역 밖에는 배치할 수 없습니다.' }, 400);
        }
      }

      const patch: Record<string, unknown> =
        myPlayer === 1
          ? { p1_stickmen: stickmen, p1_ready: true }
          : { p2_stickmen: stickmen, p2_ready: true };

      const bothReady =
        (myPlayer === 1 && room.p2_ready) || (myPlayer === 2 && room.p1_ready);

      if (bothReady) {
        const first = Math.random() < 0.5 ? 1 : 2;
        patch.status = 'BATTLE';
        patch.first_player = first;
        patch.current_player = first;
      }

      const { data: updated, error } = await supabase
        .from('rooms')
        .update(patch)
        .eq('id', room.id)
        .select('*')
        .single();

      if (error || !updated) return json({ error: '배치 저장 실패' }, 500);
      return json({ ok: true, status: updated.status, firstPlayer: updated.first_player });
    }

    // 5. POST /rooms/:code/shot - 공격 턴 (잉크 점 찍기)
    if (req.method === 'POST' && subPath === '/shot') {
      if (room.status !== 'BATTLE') return json({ error: '전투 중이 아닙니다.' }, 400);
      if (room.current_player !== myPlayer) return json({ error: '내 턴이 아닙니다.' }, 403);

      const { x, y } = await req.json();
      if (!isInPlayerZone(myPlayer, x, y)) {
        return json({ error: '자기 영역에만 잉크 점을 찍을 수 있습니다.' }, 400);
      }

      const defender = myPlayer === 1 ? 2 : 1;
      const mirrorX = PAPER_W - x;
      const mirrorY = y;

      const defStickmen = [...(defender === 1 ? room.p1_stickmen : room.p2_stickmen)];
      let hit = false;
      for (let i = 0; i < defStickmen.length; i++) {
        if (!defStickmen[i].alive) continue;
        if (isHeadHit(defStickmen[i].x, defStickmen[i].y + HEAD_OFFSET_Y, mirrorX, mirrorY)) {
          defStickmen[i] = { ...defStickmen[i], alive: false, hitAtTurn: room.turn_number };
          hit = true;
        }
      }

      const stats = structuredClone(room.stats);
      stats[String(myPlayer)].shots += 1;
      if (hit) stats[String(myPlayer)].hits += 1;

      const marks = [
        ...room.marks,
        { x, y, mirrorX, mirrorY, attacker: myPlayer, hit, turn: room.turn_number },
      ];

      const p1List = defender === 1 ? defStickmen : room.p1_stickmen;
      const p2List = defender === 2 ? defStickmen : room.p2_stickmen;
      const p1Alive = p1List.filter((s: { alive: boolean }) => s.alive).length;
      const p2Alive = p2List.filter((s: { alive: boolean }) => s.alive).length;

      let status = room.status;
      let currentPlayer = defender;
      let turnNumber = room.turn_number + 1;
      let lastChancePendingFor = room.last_chance_pending_for;
      let winner: string | null = room.winner;

      if (lastChancePendingFor === myPlayer) {
        status = 'RESULT';
        if (p1Alive === 0 && p2Alive === 0) winner = 'draw';
        else if (p2Alive === 0) winner = '1';
        else if (p1Alive === 0) winner = '2';
        lastChancePendingFor = null;
      } else if (p1Alive === 0 || p2Alive === 0) {
        const loser = p1Alive === 0 ? 1 : 2;
        if (
          room.settings?.lastChanceRule &&
          myPlayer === room.first_player &&
          loser !== room.first_player
        ) {
          lastChancePendingFor = loser;
          currentPlayer = loser;
        } else {
          status = 'RESULT';
          winner = String(myPlayer);
        }
      }

      const patch: Record<string, unknown> = {
        status,
        current_player: currentPlayer,
        turn_number: turnNumber,
        last_chance_pending_for: lastChancePendingFor,
        winner,
        marks,
        stats,
      };
      if (defender === 1) patch.p1_stickmen = defStickmen;
      else patch.p2_stickmen = defStickmen;

      const { error } = await supabase.from('rooms').update(patch).eq('id', room.id);
      if (error) return json({ error: '공격 처리 실패' }, 500);

      return json({
        ok: true,
        hit,
        mirror: { x: mirrorX, y: mirrorY },
        status,
        winner,
      });
    }

    // 6. POST /rooms/:code/rematch - 재대결
    if (req.method === 'POST' && subPath === '/rematch') {
      const { error } = await supabase
        .from('rooms')
        .update({
          status: 'PLACING',
          p1_ready: false,
          p2_ready: false,
          p1_stickmen: [],
          p2_stickmen: [],
          first_player: null,
          current_player: 1,
          turn_number: 1,
          last_chance_pending_for: null,
          winner: null,
          marks: [],
          stats: { '1': { shots: 0, hits: 0 }, '2': { shots: 0, hits: 0 } },
        })
        .eq('id', room.id);

      if (error) return json({ error: '재대결 초기화 실패' }, 500);
      return json({ ok: true });
    }

    // 7. POST /rooms/:code/leave 또는 DELETE /rooms/:code - 방 나가기 (방 폭파)
    if (
      (req.method === 'POST' && subPath === '/leave') ||
      (req.method === 'DELETE' && subPath === '')
    ) {
      const { error } = await supabase.from('rooms').delete().eq('id', room.id);
      if (error) return json({ error: '방 삭제 실패' }, 500);
      return json({ ok: true, destroyed: true });
    }

    return json({ error: 'Method Not Allowed' }, 405);
  } catch (err) {
    return json({ error: (err as Error).message || 'Internal Error' }, 500);
  }
});
