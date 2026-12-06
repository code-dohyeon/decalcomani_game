const runtimeConfig = typeof window !== 'undefined' ? window.__APP_CONFIG__ : null;
const API_BASE = (
  runtimeConfig?.API_BASE_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  '/api'
).replace(/\/+$/, '');
const SUPABASE_ANON_KEY =
  runtimeConfig?.SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export function isOnlineConfigured() {
  return Boolean(API_BASE);
}

async function request(path, { method = 'GET', body, playerToken } = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (SUPABASE_ANON_KEY) {
    headers.apikey = SUPABASE_ANON_KEY;
    headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
  }
  if (playerToken) {
    headers['x-player-token'] = playerToken;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `서버 요청 실패 (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const onlineApi = {
  /** POST /rooms - 방 만들기 & 6자리 친구 코드 발급 */
  createRoom(settings) {
    return request('/rooms', { method: 'POST', body: settings });
  },

  /** POST /rooms/:code/join - 친구 코드로 방 입장 */
  joinRoom(code) {
    const cleanCode = String(code || '').trim().toUpperCase();
    return request(`/rooms/${encodeURIComponent(cleanCode)}/join`, { method: 'POST' });
  },

  /** GET /rooms/:code - 방 상태 조회 */
  getRoomState(code, playerToken) {
    const cleanCode = String(code || '').trim().toUpperCase();
    return request(`/rooms/${encodeURIComponent(cleanCode)}`, { playerToken });
  },

  /** POST /rooms/:code/placement - 스틱맨 배치 제출 */
  submitPlacement(code, playerToken, stickmen) {
    const cleanCode = String(code || '').trim().toUpperCase();
    return request(`/rooms/${encodeURIComponent(cleanCode)}/placement`, {
      method: 'POST',
      playerToken,
      body: { stickmen },
    });
  },

  /** POST /rooms/:code/shot - 공격 잉크 점 전송 */
  submitShot(code, playerToken, { x, y }) {
    const cleanCode = String(code || '').trim().toUpperCase();
    return request(`/rooms/${encodeURIComponent(cleanCode)}/shot`, {
      method: 'POST',
      playerToken,
      body: { x, y },
    });
  },

  /** POST /rooms/:code/rematch - 재대결 요청 */
  requestRematch(code, playerToken) {
    const cleanCode = String(code || '').trim().toUpperCase();
    return request(`/rooms/${encodeURIComponent(cleanCode)}/rematch`, {
      method: 'POST',
      playerToken,
    });
  },

  /** POST /rooms/:code/leave - 방 나가기 (방 폭파) */
  leaveRoom(code, playerToken) {
    const cleanCode = String(code || '').trim().toUpperCase();
    return request(`/rooms/${encodeURIComponent(cleanCode)}/leave`, {
      method: 'POST',
      playerToken,
    });
  },

  /** 탭/창 닫기 시 keepalive로 방 폭파 요청 */
  leaveRoomKeepalive(code, playerToken) {
    if (!code || !playerToken) return;
    const cleanCode = String(code).trim().toUpperCase();
    const headers = {
      'Content-Type': 'application/json',
      'x-player-token': playerToken,
    };
    if (SUPABASE_ANON_KEY) {
      headers.apikey = SUPABASE_ANON_KEY;
      headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
    }
    fetch(`${API_BASE}/rooms/${encodeURIComponent(cleanCode)}/leave`, {
      method: 'POST',
      headers,
      keepalive: true,
    }).catch(() => {});
  },
};
