import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNotam, assessNotamRoute, memoLine } from '../../web/notam.js';

test('기존 NOTAM 칸에 덧붙인 [수기메모] 줄: 원문은 그대로, 메모만 따로 읽고 판정 안내에 붙는다', async () => {
  const { readFileSync } = await import('node:fs');
  const { evaluate } = await import('../../web/judge.js');
  const fx = readFileSync(new URL('../fixtures/notam_d2840.txt', import.meta.url), 'utf8');
  const plain = parseNotam(fx), withMemo = parseNotam(fx.trimEnd() + '\n[수기메모] 현장 크레인 작업 중, 100ft\n[수기메모] 담당자 확인 완료');
  assert.deepEqual(plain.memos, []); assert.deepEqual(withMemo.memos, ['현장 크레인 작업 중, 100ft', '담당자 확인 완료']);
  const timed = parseNotam(fx.trimEnd() + '\n' + memoLine('2026-12-03 09:00', '2026-12-03 12:00', '훈련 구역 운용') + '\n' + memoLine('2026-12-04 10:30', '', ''));
  assert.deepEqual(timed.memos, ['12/3 09:00~12/3 12:00 KST 훈련 구역 운용', '12/4 10:30 KST']);
  assert.equal(timed.memoItems[0].from.toISOString(), '2026-12-03T00:00:00.000Z'); assert.equal(timed.memoItems[0].to.toISOString(), '2026-12-03T03:00:00.000Z'); assert.equal(timed.memoItems[1].to, null);
  assert.equal(memoLine('', '', '내용만'), '[수기메모] 내용만');
  for (const k of ['id', 'qcode', 'radiusNm', 'lower', 'upper', 'prohibited', 'needsPermission']) assert.deepEqual(withMemo[k], plain[k], k);
  assert.deepEqual(withMemo.center, plain.center); assert.equal(withMemo.end.toISOString(), plain.end.toISOString());
  const cfg = JSON.parse(readFileSync(new URL('../../config.json', import.meta.url)));
  const NOW = new Date('2026-11-08T05:30:00Z');
  const r = evaluate({ from: { name: '김포', lat: 37.5583, lon: 126.7906 }, to: { name: '서울역', lat: 37.5547, lon: 126.9707 }, departUtc: NOW, cruiseKt: 110, isNight: false, isSea: false, now: NOW, config: cfg,
    data: { metar: [], taf: [], asos: [], aws: [], warn: [], lightning: [] }, dataStatus: {}, notams: [withMemo], notamsProvided: true, routeRegions: [] });
  const row = r.rows.find((x) => x.item === 'NOTAM' && /D2840/.test(x.value));
  if (row) assert.match(row.note, /수기 메모: 현장 크레인 작업 중, 100ft \/ 담당자 확인 완료/);
});

test('수기 일시가 있으면 그 기간이 비행 시간대와 겹칠 때만 발효로 본다(원문 기간 안에서)', async () => {
  const { readFileSync } = await import('node:fs');
  const fx = readFileSync(new URL('../fixtures/notam_d2840.txt', import.meta.url), 'utf8').trimEnd();
  const route = [{ lat: 37.5897, lon: 126.9 }, { lat: 37.5897, lon: 127.05 }];
  const win = memoLine('2026-12-03 09:00', '2026-12-03 12:00', '훈련');          // KST → 00:00~03:00Z
  const n = parseNotam(fx + '\n' + win);
  const at = (h) => [new Date(`2026-12-03T${h}:00:00Z`), new Date(`2026-12-03T${h}:10:00Z`)];
  const inWin = assessNotamRoute(n, route, ...at('01'), 5), out = assessNotamRoute(n, route, ...at('08'), 5);
  assert.equal(inWin.activeDuringFlight, true); assert.equal(inWin.activeBy, 'memo'); assert.equal(inWin.grade, 'YELLOW');
  assert.equal(out.activeDuringFlight, false); assert.notEqual(out.grade, 'YELLOW');
  const plain = assessNotamRoute(parseNotam(fx), route, ...at('08'), 5);          // 메모 없으면 원문 기간(9/26~12/26)으로 발효
  assert.equal(plain.activeDuringFlight, true); assert.equal(plain.activeBy, undefined);
  const openEnd = assessNotamRoute(parseNotam(fx + '\n' + memoLine('2026-12-03 09:00', '', '')), route, ...at('08'), 5);
  assert.equal(openEnd.activeDuringFlight, true);                                   // 종료 없는 일시는 원문 종료까지
  const before = assessNotamRoute(parseNotam(fx + '\n' + memoLine('2026-12-03 09:00', '', '')), route, new Date('2026-12-03T-01:00:00Z'.replace('-01', '00')), new Date('2026-12-03T00:05:00Z'), 5);
  assert.equal(before.activeDuringFlight, true);
  const expiredOrig = parseNotam(fx.replace('C)2612261459', 'C)2611301000') + '\n' + win);
  assert.equal(assessNotamRoute(expiredOrig, route, ...at('01'), 5).activeDuringFlight, false);   // 원문 기간이 끝났으면 메모가 있어도 미발효
});
