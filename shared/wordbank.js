// Shared word-bank loading for document/grade3-7.json.
// Consolidated from the per-game loadDocumentBank() copies that used to be
// duplicated in hex-ocean-sandbox / spell-survival-3d / word-defense-tower.
//
// Normalized item shape (superset, both naming styles kept for compatibility):
//   { word, chinese, zh, phonetic, pos, sentence, hint:'', gradeName, week }

export const GRADES = [3, 4, 5, 6, 7];

const LETTERS_ONLY = /^[a-z]{2,14}$/;

export function flattenGrade(data, g, { lettersOnly = false } = {}) {
  const list = [];
  const seen = new Set();
  const weeks = data && Array.isArray(data.weeks) ? data.weeks : [];
  for (const wk of weeks) {
    for (const it of wk.content || []) {
      const w = String(it.word || '').trim().toLowerCase();
      if (lettersOnly) {
        if (!LETTERS_ONLY.test(w)) continue; // 只收純字母單字（測驗題/編號自動排除）
      } else if (!w) {
        continue;
      }
      const zh = String(it.chinese || '').trim() || w;
      if (!lettersOnly && !String(it.chinese || '').trim()) continue;
      const key = w + '|' + zh;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        word: w,
        chinese: zh,
        zh,
        hint: '',
        pos: String(it.pos || ''),
        phonetic: String(it.phonetic || ''),
        sentence: String(it.sentence || ''),
        gradeName: String((data && data.gradeName) || (g + '年級')),
        week: wk.week,
      });
    }
  }
  return list;
}

// Load all grades in parallel. Failed grades resolve to [] (games fall back
// to their built-in word lists). No `cache: 'no-store'` — server.js serves
// short cache headers instead, so repeat visits don't refetch 600KB of JSON.
export async function loadDocumentBank({ grades = GRADES, lettersOnly = false, base = './document', onError } = {}) {
  const out = {};
  await Promise.all(grades.map(async (g) => {
    try {
      const res = await fetch(`${base}/grade${g}.json`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      out[g] = flattenGrade(await res.json(), g, { lettersOnly });
    } catch (e) {
      if (onError) onError(g, e);
      out[g] = [];
    }
  }));
  return out;
}

// Merge grades ('all' or a single grade) with word|zh dedup.
export function docWordsFor(bank, sel) {
  const grades = sel === 'all' ? GRADES : [parseInt(sel, 10)];
  const merged = [];
  for (const g of grades) {
    if (bank && bank[g]) merged.push(...bank[g]);
  }
  const seen = new Set();
  return merged.filter((w) => {
    const k = w.word + '|' + (w.zh || w.chinese);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Sorted unique week numbers available for a grade selection.
export function weeksOf(bank, sel) {
  return [...new Set(docWordsFor(bank, sel).map((w) => w.week)
    .filter((w) => w !== undefined && w !== null && w !== ''))]
    .sort((a, b) => Number(a) - Number(b));
}
