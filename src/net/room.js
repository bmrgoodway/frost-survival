// 친구 협동 방 — Supabase Realtime(Broadcast + Presence)만 씁니다. 표(DB)가 필요 없습니다.
// 방장(host)이 세계 상태를 보내고, 참가자(guest)는 자기 위치·행동만 보냅니다.
import { supabase } from '../supabase.js';
import { session as sess } from '../store.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 0/O, 1/I 처럼 헷갈리는 글자는 뺐습니다
export const ROOM_PREFIX = 'frost-survival:room:';

export function newRoomCode(n = 6) {
  let out = '';
  const buf = new Uint8Array(n);
  crypto.getRandomValues(buf);
  for (let i = 0; i < n; i++) out += ALPHABET[buf[i] % ALPHABET.length];
  return out;
}

export function normalizeCode(raw) {
  const v = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return v.slice(0, 6);
}

export function myPeerId() {
  let id = sess.get('peer', '');
  if (!id || typeof id !== 'string') {
    const buf = new Uint8Array(6);
    crypto.getRandomValues(buf);
    id = [...buf].map((b) => b.toString(36)).join('').slice(0, 8);
    sess.set('peer', id);
  }
  return id;
}

export const roomLink = (code) => `${location.origin}${import.meta.env.BASE_URL}?room=${code}`;

/**
 * 방 하나에 접속합니다.
 * role: 'host' | 'guest'
 * 콜백: onState(host state) · onInput(peer,msg) · onAct(peer,msg) · onPlayers(list) · onStatus(s) · onHostLeft()
 */
export class Room {
  constructor({ code, nick, role, chapterId }) {
    this.code = normalizeCode(code);
    this.nick = (nick || '친구').slice(0, 12);
    this.role = role;
    this.chapterId = chapterId || 1;
    this.id = myPeerId();
    this.channel = null;
    this.status = 'idle';
    this.players = [];
    this._cb = {};
    this._lastState = 0;
    this._lastInput = 0;
    this.hostSeen = false;
    this.left = false;
    this.stats = { sentState: 0, sentInput: 0, sentAct: 0, recvState: 0, recvInput: 0, recvAct: 0 };
  }

  on(evt, fn) { this._cb[evt] = fn; return this; }
  onState(fn) { return this.on('state', fn); }
  onInput(fn) { return this.on('input', fn); }
  onAct(fn) { return this.on('act', fn); }
  _emit(evt, ...args) { this._cb[evt]?.(...args); }

  join() {
    return new Promise((resolve, reject) => {
      const ch = supabase.channel(`${ROOM_PREFIX}${this.code}`, {
        config: {
          broadcast: { self: false, ack: false },
          presence: { key: this.id },
        },
      });
      this.channel = ch;

      ch.on('broadcast', { event: 'state' }, ({ payload }) => {
        if (this.role !== 'guest') return;
        this.hostSeen = true;
        this.stats.recvState += 1;
        this._emit('state', payload);
      });
      ch.on('broadcast', { event: 'input' }, ({ payload }) => {
        if (this.role !== 'host') return;
        this.stats.recvInput += 1;
        this._emit('input', payload.id, payload.m);
      });
      ch.on('broadcast', { event: 'act' }, ({ payload }) => {
        if (this.role !== 'host') return;
        this.stats.recvAct += 1;
        this._emit('act', payload.id, payload.a);
      });
      ch.on('broadcast', { event: 'hello' }, ({ payload }) => {
        if (this.role !== 'host') return;
        // 새로 들어온 친구에게 지금 상태를 바로 보내 줍니다
        this._emit('hello', payload.id);
      });
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState();
        const list = [];
        for (const [key, arr] of Object.entries(state)) {
          for (const p of arr) {
            list.push({ id: key, nick: p.nick || '친구', role: p.role || 'guest', since: p.since || 0 });
          }
        }
        list.sort((a, b) => (a.role === b.role ? a.since - b.since : a.role === 'host' ? -1 : 1));
        this.players = list;
        const host = list.find((p) => p.role === 'host');
        if (host) this.hostSeen = true;
        this._emit('players', list);
        if (this.role === 'guest') {
          if (!host && this.hostSeen) this._emit('hostLeft');
          if (!host && !this.hostSeen) this._emit('noHost', list.length);
        }
      });

      ch.subscribe((status) => {
        this.status = status;
        this._emit('status', status);
        if (status === 'SUBSCRIBED') {
          ch.track({ nick: this.nick, role: this.role, since: Date.now() })
            .then(() => resolve(this))
            .catch((e) => reject(e));
          if (this.role === 'guest') {
            setTimeout(() => { if (!this.hostSeen) this._emit('noHost', this.players.length); }, 3800);
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this._emit('error', status);
        }
      });
    });
  }

  /** 방장 → 모두: 세계 상태 (초당 10회 이하) */
  sendState(state) {
    const now = performance.now();
    if (now - this._lastState < 90) return;
    this._lastState = now;
    this.stats.sentState += 1;
    this.channel?.send({ type: 'broadcast', event: 'state', payload: state });
  }

  /** 참가자 → 방장: 내 위치 */
  sendInput(m) {
    const now = performance.now();
    if (now - this._lastInput < 90) return;
    this._lastInput = now;
    this.stats.sentInput += 1;
    this.channel?.send({ type: 'broadcast', event: 'input', payload: { id: this.id, m } });
  }

  /** 참가자 → 방장: 채집·건설·강화 같은 행동 */
  sendAct(a) {
    this.stats.sentAct += 1;
    this.channel?.send({ type: 'broadcast', event: 'act', payload: { id: this.id, a } });
  }

  hello() {
    this.channel?.send({ type: 'broadcast', event: 'hello', payload: { id: this.id, nick: this.nick } });
  }

  async leave() {
    if (this.left) return;
    this.left = true;
    try { await this.channel?.untrack(); } catch { /* 이미 끊겼으면 무시 */ }
    try { await supabase.removeChannel(this.channel); } catch { /* 무시 */ }
    this.channel = null;
  }
}
