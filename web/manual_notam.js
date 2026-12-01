// 수기 NOTAM: xNotam에 없는 구역·제한을 직접 입력하면 NOTAM 형식 글로 만들어, 붙여넣은 NOTAM과 똑같이 지도·판정·주의 안내에 쓴다.
// 번호는 D9xx/yy(실제 번호와 겹치지 않게 9000번대), 내용 앞에 [수기]를 붙여 구분한다.
const KINDS = { prohibited: { q: 'QRPCA', label: '비행금지', word: 'PROHIBITED AREA' }, restricted: { q: 'QRRCA', label: '비행제한', word: 'RESTRICTED AREA' }, info: { q: 'QXXXX', label: '주의 안내', word: 'CAUTION AREA' } };
export const MANUAL_KINDS = Object.entries(KINDS).map(([k, v]) => [k, v.label]);
export const MANUAL_MARK = '[수기]';

const p2 = (n) => String(Math.trunc(n)).padStart(2, '0'), p3 = (n) => String(Math.trunc(n)).padStart(3, '0');
function dms(v, pos, neg, deg3) {
  const h = v >= 0 ? pos : neg; let a = Math.abs(v);
  let d = Math.trunc(a), m = Math.trunc((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60);
  if (s === 60) { s = 0; m += 1; } if (m === 60) { m = 0; d += 1; }
  return { d, m, s, h, str: `${deg3 ? p3(d) : p2(d)}${p2(m)}${p2(s)}${h}` };
}
const utcStr = (d) => `${p2(d.getUTCFullYear() % 100)}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}`;

// 이미 있는 NOTAM 글들에서 다음 수기 번호를 찾는다(D9001/26 → D9002/26 …)
export function nextManualId(texts, now = new Date()) {
  const yy = p2(now.getUTCFullYear() % 100); let max = 0;
  for (const t of texts || []) for (const m of String(t).matchAll(/D9(\d{3})\/(\d{2})/g)) if (m[2] === yy) max = Math.max(max, +m[1]);
  return `D9${p3(max + 1)}/${yy}`;
}

export function buildManualNotam({ id, kind = 'info', center, radiusNm, start, end, text = '', phone = '', permission = false, lower = 'SFC', upper = 'UNL' }) {
  const K = KINDS[kind] || KINDS.info;
  if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lon)) throw new Error('장소(좌표)를 정하세요');
  const r = +radiusNm; if (!Number.isFinite(r) || r <= 0 || r > 99) throw new Error('반경(NM)은 0보다 크고 99 이하로 입력하세요');
  if (!(start instanceof Date) || isNaN(start)) throw new Error('시작 시각을 입력하세요');
  if (!(end instanceof Date) || isNaN(end)) throw new Error('종료 시각을 입력하세요');
  if (end <= start) throw new Error('종료 시각은 시작보다 뒤여야 합니다');
  const la = dms(center.lat, 'N', 'S', false), lo = dms(center.lon, 'E', 'W', true);
  const memo = String(text).replace(/[()\r\n]+/g, ' ').trim() || '수기 입력 구역';
  const rad = Number.isInteger(r) ? String(r) : r.toFixed(1);
  const qlat = `${p2(la.d)}${p2(la.m)}${la.h}`, qlon = `${p3(lo.d)}${p2(lo.m)}${lo.h}`;
  const e = `${MANUAL_MARK} ${memo} / ${K.word} A CIRCLE RADIUS ${rad}NM CENTERED ON ${la.str}${lo.str}`
    + (permission ? ` / PRIOR PERMISSION REQUIRED${phone ? ' ' + String(phone).trim() : ''}` : (phone ? ` / TEL ${String(phone).trim()}` : ''));
  return `(${id} NOTAMN\nQ)RKRR/${K.q}/IV/BO/W/000/999/${qlat}${qlon}${p3(Math.min(999, Math.ceil(r)))}\nA)RKRR B)${utcStr(start)} C)${utcStr(end)}\nE)${e}\nF)${lower} G)${upper})`;
}
