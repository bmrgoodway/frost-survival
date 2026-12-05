// 클라우드 저장 — 로그인(구글)한 사람은 표(frost_survival.saves)에, 로그인 없이도 6자리 코드로 저장/불러오기.
// 표와 함수(SQL)는 supabase/migrations/ 의 마이그레이션으로 만듭니다.
import { supabase } from '../supabase.js';

const TABLE = 'saves';
export const MAX_SAVE_BYTES = 48 * 1024;

export const codeOf = (n = 6) => {
  const buf = new Uint8Array(n);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < n; i++) out += String(buf[i] % 10);
  return out;
};

const fail = (e, fallback) => {
  const code = e?.code || e?.status || '';
  const msg = String(e?.message || e || '');
  if (code === '42P01' || code === 'PGRST205' || /does not exist|schema cache/i.test(msg)) {
    return { ok: false, error: '준비 중', why: 'cloud_unavailable' };
  }
  return { ok: false, error: fallback || msg || '저장에 실패했습니다', why: 'error' };
};

export async function currentUser() {
  const { data } = await supabase.auth.getUser();
  return data?.user || null;
}

export function payload(p) {
  return {
    v: 2,
    chapter: p.chapter || 1,
    playTime: Math.round(p.playTime || 0),
    at: new Date().toISOString(),
    data: p,
  };
}

const tooBig = (obj) => new TextEncoder().encode(JSON.stringify(obj)).length > MAX_SAVE_BYTES;

/** 내 클라우드 저장 목록 */
export async function listCloud() {
  const { data, error } = await supabase
    .from(TABLE)
    .select('slot, chapter, play_time, updated_at')
    .is('code', null)
    .order('updated_at', { ascending: false });
  if (error) return fail(error, '클라우드 목록을 불러오지 못했습니다');
  return { ok: true, saves: data || [] };
}

/** 클라우드에 저장 (슬롯 이름으로 덮어쓰기) */
export async function saveCloud(slot, p) {
  const user = await currentUser();
  if (!user) return { ok: false, error: '로그인이 필요합니다', why: 'login' };
  const body = payload(p);
  if (tooBig(body)) return { ok: false, error: '저장 내용이 너무 큽니다', why: 'big' };
  const { error } = await supabase
    .from(TABLE)
    .upsert({
      owner: user.id,
      slot: String(slot).slice(0, 24),
      chapter: Number(p.chapter) || 1,
      play_time: Math.round(p.playTime || 0),
      data: body,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'owner,slot' });
  if (error) return fail(error, '클라우드 저장에 실패했습니다');
  return { ok: true };
}

/** 클라우드에서 불러오기 */
export async function loadCloud(slot) {
  const { data, error } = await supabase
    .from(TABLE)
    .select('slot, chapter, data, updated_at')
    .eq('slot', String(slot))
    .is('code', null)
    .maybeSingle();
  if (error) return fail(error, '클라우드에서 불러오지 못했습니다');
  if (!data) return { ok: false, error: '저장된 기록이 없습니다', why: 'empty' };
  return { ok: true, save: data.data?.data || data.data, updatedAt: data.updated_at };
}

export async function deleteCloud(slot) {
  const { error } = await supabase.from(TABLE).delete().eq('slot', String(slot)).is('code', null);
  if (error) return fail(error, '삭제에 실패했습니다');
  return { ok: true };
}

/** 로그인 없이 6자리 코드로 저장 */
export async function saveCode(code, p, nick = '') {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) return { ok: false, error: '6자리 숫자 코드가 필요합니다', why: 'code' };
  const body = payload(p);
  if (tooBig(body)) return { ok: false, error: '저장 내용이 너무 큽니다', why: 'big' };
  const { data, error } = await supabase.rpc('save_code_put', {
    p_code: c,
    p_chapter: Number(p.chapter) || 1,
    p_play_time: Math.round(p.playTime || 0),
    p_data: body,
    p_nick: String(nick || '').slice(0, 12),
  });
  if (error) return fail(error, '코드 저장에 실패했습니다');
  return { ok: true, code: data?.code || c };
}

/** 6자리 코드로 불러오기 */
export async function loadCode(code) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) return { ok: false, error: '6자리 숫자 코드가 필요합니다', why: 'code' };
  const { data, error } = await supabase.rpc('save_code_get', { p_code: c });
  if (error) return fail(error, '코드로 불러오지 못했습니다');
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.data) return { ok: false, error: '그 코드의 저장 기록이 없습니다', why: 'empty' };
  return { ok: true, save: row.data.data || row.data, chapter: row.chapter, updatedAt: row.updated_at };
}
