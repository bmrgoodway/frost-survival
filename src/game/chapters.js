// 챕터(시나리오) 진행 — 목표 목록과 클리어 판정
import { chapterDef, CHAPTERS } from './defs.js';

export const nextChapterId = (id) => (id < CHAPTERS.length ? id + 1 : null);

/** 목표 목록을 지금 상태로 계산합니다 */
export function goalList(chapterId, state) {
  const def = chapterDef(chapterId);
  return def.goals.map((g) => {
    const [kind, key] = g.id.split(':');
    let have = 0, need = 1, done = false;
    if (kind === 'b') {
      done = !!state.built?.[key];
      have = done ? 1 : 0;
    } else if (kind === 'storm') {
      need = Number(key) || 1;
      have = Math.min(need, state.stormsSurvived || 0);
      done = have >= need;
    } else if (kind === 'wave') {
      need = Number(key) || 1;
      have = Math.min(need, state.wavesCleared || 0);
      done = have >= need;
    }
    return { id: g.id, label: g.label, done, have, need };
  });
}

export const isCleared = (chapterId, state) => goalList(chapterId, state).every((g) => g.done);

export function goalSummary(chapterId, state) {
  const list = goalList(chapterId, state);
  const done = list.filter((g) => g.done).length;
  return { list, done, total: list.length, cleared: done === list.length };
}
