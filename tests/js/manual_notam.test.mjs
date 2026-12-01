import test from 'node:test';
import assert from 'node:assert/strict';
import { buildManualNotam, nextManualId, MANUAL_MARK } from '../../web/manual_notam.js';
import { parseNotam, assessNotamRoute, splitNotams } from '../../web/notam.js';

const S = new Date('2026-12-01T01:00:00Z'), E = new Date('2026-12-02T01:00:00Z');
const base = { id: 'D9001/26', kind: 'prohibited', center: { lat: 37.5, lon: 127.0 }, radiusNm: 2, start: S, end: E, text: '산불 진화 헬기 작전 구역' };

test('수기 NOTAM 글을 기존 해석기가 그대로 읽는다', () => {
  const n = parseNotam(buildManualNotam({ ...base, permission: true, phone: '010-1234-5678' }));
  assert.equal(n.id, 'D9001/26'); assert.equal(n.series, 'D'); assert.equal(n.qcode, 'QRPCA');
  assert.ok(Math.abs(n.center.lat - 37.5) < 1e-4 && Math.abs(n.center.lon - 127.0) < 1e-4); assert.equal(n.radiusNm, 2); assert.equal(n.geomSource, 'E');
  assert.equal(n.start.toISOString(), S.toISOString()); assert.equal(n.end.toISOString(), E.toISOString());
  assert.equal(n.prohibited, true); assert.equal(n.needsPermission, true); assert.deepEqual(n.phones, ['010-1234-5678']);
  assert.ok(n.text.includes(MANUAL_MARK)); assert.equal(n.parseError, null);
});
test('종류별 Q코드·제한 여부, 소수 반경, 남반구·서경 부호', () => {
  assert.equal(parseNotam(buildManualNotam({ ...base, kind: 'restricted' })).qcode, 'QRRCA');
  const i = parseNotam(buildManualNotam({ ...base, kind: 'info', radiusNm: 0.5 }));
  assert.equal(i.qcode, 'QXXXX'); assert.equal(i.prohibited, false); assert.equal(i.radiusNm, 0.5); assert.equal(i.qcodeText, '수기 주의 안내');
  const w = parseNotam(buildManualNotam({ ...base, center: { lat: -33.8688, lon: -70.6693 } }));
  assert.ok(Math.abs(w.center.lat + 33.8688) < 1e-3 && Math.abs(w.center.lon + 70.6693) < 1e-3);
});
test('경로 판정에도 쓰인다(통과 → 주의, 멀면 해당 없음)', () => {
  const n = parseNotam(buildManualNotam(base)), dep = new Date('2026-12-01T03:00:00Z'), arr = new Date('2026-12-01T03:10:00Z');
  const through = assessNotamRoute(n, [{ lat: 37.5, lon: 126.9 }, { lat: 37.5, lon: 127.1 }], dep, arr, 5);
  assert.equal(through.relation, 'CROSS'); assert.equal(through.grade, 'YELLOW'); assert.equal(through.activeDuringFlight, true);
  assert.equal(assessNotamRoute(n, [{ lat: 35, lon: 126 }, { lat: 35, lon: 126.2 }], dep, arr, 5).grade, 'GREEN');
  assert.equal(assessNotamRoute(n, [{ lat: 37.5, lon: 126.9 }, { lat: 37.5, lon: 127.1 }], new Date('2026-12-05T00:00:00Z'), new Date('2026-12-05T00:10:00Z'), 5).grade === 'YELLOW', false);
});
test('번호: 9000번대에서 이어서 매기고, 여러 건을 합쳐도 분리된다', () => {
  assert.equal(nextManualId([], S), 'D9001/26');
  const a = buildManualNotam(base), b = buildManualNotam({ ...base, id: nextManualId([a], S), center: { lat: 36, lon: 128 } });
  assert.equal(nextManualId([a, b, 'D2840/26'], S), 'D9003/26'); assert.equal(nextManualId([a], new Date('2027-01-01T00:00:00Z')), 'D9001/27');
  assert.equal(splitNotams(a + '\n\n' + b).length, 2);
});
test('잘못된 입력은 오류', () => {
  assert.throws(() => buildManualNotam({ ...base, center: null }), /장소/);
  assert.throws(() => buildManualNotam({ ...base, radiusNm: 0 }), /반경/);
  assert.throws(() => buildManualNotam({ ...base, end: S }), /종료/);
  assert.throws(() => buildManualNotam({ ...base, start: new Date('x') }), /시작/);
});
test('내용의 괄호·줄바꿈은 정리', () => { assert.ok(!/\)\s*\n?.*\(/.test(buildManualNotam({ ...base, text: '가(나)\n다' }).split('E)')[1].split('F)')[0].replace(/^[^()]*\(/, ''))); });
