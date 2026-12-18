// 카카오 연동 점검: 가짜 SDK로 장소검색(목록 표시·Enter 선택)과 주요지점 검색이 함께 동작하는지
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const PORT = 8016, ROOT = new URL('../../', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'hw-'));
const srv = spawn('python3', ['run.py', '--mock', '--port', String(PORT), '--no-browser'], { cwd: ROOT, env: { ...process.env, HELIWX_NOTAM_FILE: join(dir, 'n.json') } });
const fail = (m) => { console.error('FAIL:', m); srv.kill(); process.exit(1); };
for (let i = 0; i < 40; i++) { try { await fetch(`http://localhost:${PORT}/api/client-config`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
// 카카오 키가 있어야 SDK를 부르므로 client-config 응답에 시험용 키를 넣는다
const browser = await pw.chromium.launch(); const page = await browser.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (/Content Security Policy|violates the following/i.test(m.text())) errors.push('CSP: ' + m.text().slice(0, 160)); });
await page.route('**/api/client-config', async (route) => { const r = await route.fetch(); const j = await r.json(); j.kakaoJsKey = 'TESTKEY'; j.cctv = true; route.fulfill({ json: j }); });
await page.route(/dapi\.kakao\.com\/v2\/maps\/sdk\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync(ROOT + 'tests/e2e/kakao_stub.js', 'utf8') }));
await page.goto(`http://localhost:${PORT}/`);
await page.waitForTimeout(800);
if (await page.isVisible('#map-off')) fail('가짜 SDK인데 지도 실패로 처리됨: ' + await page.textContent('#map-off'));
// 주요지점 하나 등록(좌표 입력) 후 카카오 검색과 함께 나오는지
await page.click('#places-sum');
await page.fill('#place-name', '아주대 헬리패드'); await page.fill('#place-coord', '37.2795, 127.0470'); await page.click('#place-add');
await page.waitForFunction(() => /아주대 헬리패드/.test(document.querySelector('#place-list').textContent), null, { timeout: 5000 }).catch(() => fail('주요지점 추가 안 됨'));
await page.click('#sheet-tab-1');
await page.fill('#pt-from-q', '아주대'); await page.dispatchEvent('#pt-from-q', 'input');
await page.waitForFunction(() => /아주대학교병원/.test(document.querySelector('#pt-from-results').textContent), null, { timeout: 5000 }).catch(() => fail('카카오 장소검색 결과가 목록에 안 나옴'));
if (!/주요지점\s*아주대 헬리패드/.test(await page.textContent('#pt-from-results'))) fail('주요지점이 검색 목록에 같이 안 나옴');
// Enter → 첫 결과(주요지점 ★가 먼저) 선택
await page.press('#pt-from-q', 'Enter');
if (!/아주대 헬리패드/.test(await page.textContent('#pt-from-loc'))) fail('Enter로 첫 결과 선택 안 됨');
// 목적지: 카카오 결과 클릭
await page.fill('#pt-to-q', '정부대전'); await page.dispatchEvent('#pt-to-q', 'input');
await page.waitForFunction(() => /정부대전청사/.test(document.querySelector('#pt-to-results').textContent), null, { timeout: 5000 }).catch(() => fail('목적지 검색 결과 없음'));
await page.click('#pt-to-results li:has-text("정부대전청사")');
if (!/정부대전청사 \(36\.36/.test(await page.textContent('#pt-to-loc'))) fail('검색 결과 클릭 선택 안 됨');
// 결과 없음 안내
await page.fill('#pt-to-q', '없는장소이름'); await page.dispatchEvent('#pt-to-q', 'input');
await page.waitForFunction(() => /검색 결과 없음/.test(document.querySelector('#pt-to-results').textContent), null, { timeout: 5000 }).catch(() => fail('결과 없음 안내 없음'));
// 구급차 칸: 검색 결과를 고르면 목록이 닫혀야 함
await page.fill('#amb-from-q', '아주대'); await page.dispatchEvent('#amb-from-q', 'input');
await page.waitForFunction(() => document.querySelectorAll('#amb-from-results li').length > 0, null, { timeout: 5000 }).catch(() => fail('구급차 칸 검색 결과 없음'));
await page.click('#amb-from-results li:has-text("아주대학교병원")');
if ((await page.locator('#amb-from-results li').count()) !== 0) fail('선택 뒤에도 목록이 남아 있음');
if (!/아주대학교병원/.test(await page.textContent('#amb-loc'))) fail('구급차 출발지 선택이 반영되지 않음');
await page.fill('#amb-to-q', '정부대전'); await page.dispatchEvent('#amb-to-q', 'input');
await page.waitForFunction(() => document.querySelectorAll('#amb-to-results li').length > 0, null, { timeout: 5000 });
await page.click('h2#h-input'); await page.waitForTimeout(100);
if ((await page.locator('#amb-to-results li').count()) !== 0) fail('바깥을 눌러도 목록이 안 닫힘');
// 구급차 칸: 장소명이 아닌 주소로도 검색된다(키워드 검색에 없는 주소)
await page.click('#sheet-tab-1');
await page.fill('#amb-from-q', '경기 평택시 평남로 616'); await page.dispatchEvent('#amb-from-q', 'input');
await page.waitForFunction(() => /경기 평택시 평남로 616/.test(document.querySelector('#amb-from-results').textContent), null, { timeout: 5000 }).catch(() => fail('주소 검색 결과가 안 나옴'));
await page.click('#amb-from-results li:has-text("평남로")');
if (!/평남로 616/.test(await page.textContent('#amb-loc'))) fail('주소로 고른 현장이 반영되지 않음');
await page.fill('#amb-to-q', '존재하지않는곳xyz'); await page.dispatchEvent('#amb-to-q', 'input');
await page.waitForFunction(() => /검색 결과 없음/.test(document.querySelector('#amb-to-results').textContent), null, { timeout: 5000 }).catch(() => fail('결과 없음 안내가 안 나옴'));
// 지도 위 위치·좌표 찾기: 검색 → 이동·핀·좌표 카드 → 복사·지점 지정
if (!(await page.isVisible('#ms-q'))) fail('지도 위 검색창이 안 보임');
await page.fill('#ms-q', '정부대전'); await page.dispatchEvent('#ms-q', 'input');
await page.waitForFunction(() => /정부대전청사/.test(document.querySelector('#ms-results').textContent), null, { timeout: 5000 }).catch(() => fail('지도 위 검색 결과가 안 나옴'));
await page.click('#ms-results li:has-text("정부대전청사")');
if (!(await page.isVisible('#ms-card')) || !/정부대전청사/.test(await page.textContent('#ms-name'))) fail('위치 카드가 안 뜸');
if (!/36\.361200, 127\.384500/.test(await page.textContent('#ms-dec')) || !/^36°21\.672'N 127°23\.070'E$/.test(await page.textContent('#ms-ddm')) || !/^36°21'40\.3"N 127°23'04\.2"E$/.test(await page.textContent('#ms-dms'))) fail('좌표 3가지 표시 이상: ' + await page.textContent('#ms-dec') + ' | ' + await page.textContent('#ms-ddm') + ' | ' + await page.textContent('#ms-dms'));
await page.click('#ms-card .cp[data-cp="ms-ddm"]'); await page.waitForFunction(() => /복사됨/.test(document.querySelector('#ms-card .cp[data-cp="ms-ddm"]').textContent), null, { timeout: 3000 }).catch(() => fail('도·분 복사 표시가 안 바뀜'));
if (!(await page.evaluate(() => (window.__sc || []).some((c) => Math.abs(c[0] - 36.3612) < 1e-6) && window.__sl === 3))) fail('검색한 곳으로 지도가 이동하지 않음');
await page.click('#ms-via'); if (!/정부대전청사/.test(await page.inputValue('#pt-via1-name'))) fail('[경유지로]가 반영되지 않음');
await page.click('#ms-to'); if (!/정부대전청사 \(36\.36/.test(await page.textContent('#pt-to-loc'))) fail('[목적지로]가 반영되지 않음');
await page.click('#ms-save'); if ((await page.inputValue('#place-name')) !== '정부대전청사' || !/36\.36/.test(await page.inputValue('#place-coord'))) fail('[주요지점 저장] 미리 채움 이상');
await page.click('#sheet-tab-1');
await page.click('#ms-close'); if (await page.isVisible('#ms-card')) fail('위치 카드 닫기 안 됨');
// 주소로도 찾기
await page.fill('#ms-q', '경기 평택시 평남로 616'); await page.dispatchEvent('#ms-q', 'input');
await page.waitForFunction(() => /경기 평택시 평남로 616/.test(document.querySelector('#ms-results').textContent), null, { timeout: 5000 }).catch(() => fail('주소 검색이 안 됨'));
await page.click('#ms-results li:has-text("평남로")'); if (!/37\.016000, 127\.077000/.test(await page.textContent('#ms-dec'))) fail('주소 검색 좌표 이상');
// 좌표를 입력하고 Enter
await page.fill('#ms-q', '37.5, 127.0'); await page.press('#ms-q', 'Enter'); if (!/37\.500000, 127\.000000/.test(await page.textContent('#ms-dec'))) fail('좌표 입력 이동 이상');
await page.click('#ms-close');
// 브이월드 키가 없으면 지도 종류 버튼 전체를 숨기고(일반 지도만), 위성(스카이뷰) 버튼은 없다
if (await page.isVisible('#maptype')) fail('키가 없는데 지도 종류 버튼이 보임');
if (await page.locator('#mt-sky').count()) fail('위성 버튼은 삭제되어야 함');
// ④ 임무브리핑: 좌표를 입력하면(좌표칸·검색칸 모두) 주소를 받아와 "주소(좌표)"로
await page.click('#sheet-tab-4'); await page.click('#br-types .chip[data-t="산불"]');
await page.fill('input[data-ck="place"]', '37.27945, 127.04754'); await page.press('input[data-ck="place"]', 'Enter');
await page.waitForFunction(() => /^테스트 주소\(/.test(document.querySelector('input[data-k="place"]').value), null, { timeout: 3000 }).catch(async () => fail('좌표칸 → 주소 조회: ' + await page.inputValue('input[data-k="place"]')));
await page.fill('input[data-k="water"]', '37.3, 127.1'); await page.press('input[data-k="water"]', 'Enter');
await page.waitForFunction(() => /^테스트 주소\(/.test(document.querySelector('input[data-k="water"]').value), null, { timeout: 3000 }).catch(async () => fail('검색칸 좌표 → 주소 조회: ' + await page.inputValue('input[data-k="water"]')));
// 도로 CCTV: 버튼 → 지도 범위가 넓으면 확대 안내, 범위가 좁으면 점 표시, 점을 누르면 영상(https 이미지)·링크(http 스트림)
await page.route('**/api/cctv?*', (route) => {
  const u = new URL(route.request().url()), ex = u.searchParams.get('road') === 'ex';
  route.fulfill({ json: { ok: true, items: ex
    ? [{ name: '경부선 판교', url: 'https://cctv.example/a.jpg', lat: 37.4, lon: 127.1, format: 'JPEG', time: '20261201120000' }, { name: '중부선 하남', url: 'http://cctv.example/b.m3u8', lat: 37.45, lon: 127.2, format: 'HLS', time: '' }]
    : [{ name: '국도 3호선', url: 'https://cctvsec.ktict.co.kr/c.m3u8', lat: 37.35, lon: 127.0, format: 'HLS', time: '' }] } });
});
if (!(await page.isVisible('#cctv-btn'))) fail('CCTV 버튼이 키가 있을 때 보여야 함');
await page.click('#cctv-btn'); await page.waitForFunction(() => /확대 필요/.test(document.querySelector('#cctv-btn').textContent), null, { timeout: 3000 }).catch(() => fail('범위가 넓으면 확대 안내'));
await page.evaluate(() => { window.__bounds = { getSouthWest: () => ({ getLat: () => 37.3, getLng: () => 126.9 }), getNorthEast: () => ({ getLat: () => 37.5, getLng: () => 127.3 }) }; window.__kl.idle(); });
await page.waitForFunction(() => /CCTV 3곳/.test(document.querySelector('#cctv-btn').textContent), null, { timeout: 5000 }).catch(async () => fail('CCTV 점 표시: ' + await page.textContent('#cctv-btn')));
const dots = await page.evaluate(() => window.__kk.filter((x) => x.name === 'CustomOverlay' && x.o.content instanceof HTMLElement && x.o.content.className === 'cctv-dot').length);
if (dots !== 3) fail('CCTV 점 3개여야 함: ' + dots);
const clickDot = (n) => page.evaluate((n) => window.__kk.filter((x) => x.o && x.o.content instanceof HTMLElement && x.o.content.className === 'cctv-dot')[n].o.content.click(), n);
await clickDot(0); if (!(await page.locator('#cctv-pop img[src="https://cctv.example/a.jpg"]').count()) || !/경부선 판교/.test(await page.textContent('#cctv-pop'))) fail('https 이미지는 팝업 안에서 보여야 함');
await clickDot(1); if (await page.locator('#cctv-pop img, #cctv-pop video').count()) fail('http 스트림은 화면 안에 넣지 않고 링크만'); if (!(await page.locator('#cctv-pop a[href^="http://cctv.example/b.m3u8"]').count())) fail('새 창 링크');
await clickDot(2); if ((await page.locator('#cctv-pop video').count()) !== 1 || !(await page.locator('#cctv-pop a[href^="https://cctvsec.ktict.co.kr/c.m3u8"]').count())) fail('https HLS는 video 요소로 재생을 시도하고 링크도 있어야 함');
await page.evaluate(() => { HTMLMediaElement.prototype.canPlayType = () => ''; }); await clickDot(2);      // 직접 재생이 안 되는 브라우저(예전 Chrome·Edge)를 흉내: hls.js를 불러와 재생해야 함
await page.waitForFunction(() => window.Hls !== undefined, null, { timeout: 8000 }).catch(() => fail('HLS를 직접 못 읽는 브라우저에서는 hls.js를 불러와야 함'));
await page.click('#cctv-close'); if (await page.isVisible('#cctv-pop')) fail('팝업 닫기');
await page.click('#cctv-btn'); if ((await page.textContent('#cctv-btn')).trim() !== 'CCTV') fail('끄면 원래 글자');
// 조회 실패·결과 없음일 때는 이유를 화면에 보여 준다
await page.unroute('**/api/cctv?*'); await page.route('**/api/cctv?*', (route) => route.fulfill({ json: { ok: false, items: [], note: '상위 키 [response] / 항목 키 [aaa]' } }));
await page.click('#cctv-btn'); await page.waitForFunction(() => /오류\(안내 보기\)/.test(document.querySelector('#cctv-btn').textContent), null, { timeout: 5000 }).catch(async () => fail('실패 시 안내 글자: ' + await page.textContent('#cctv-btn')));
if (!/상위 키 \[response\]/.test(await page.textContent('#cctv-pop'))) fail('실패 이유가 팝업에 보여야 함');
await page.click('#cctv-close'); await page.click('#cctv-btn');
if (!(await page.isVisible('#cctv-pop')) || !/상위 키/.test(await page.textContent('#cctv-pop'))) fail('오류 상태에서 버튼을 누르면 이유를 다시 보여 줘야 함');
await page.click('#cctv-btn');
// 등록한 CCTV 링크(섬·해상 등): 주요지점에 링크를 넣으면 점으로 보이고, 누르면 새 창 링크만 나온다
await page.click('#places-sum'); await page.fill('#place-name', '가거도 CCTV'); await page.fill('#place-coord', '37.40 127.10'); await page.fill('#place-url', 'javascript:alert(1)');
await page.click('#place-add'); await page.waitForFunction(() => /CCTV 링크/.test(document.querySelector('#place-msg').textContent), null, { timeout: 3000 }).catch(() => fail('https가 아닌 링크는 거부해야 함'));
await page.fill('#place-url', 'https://island.example/cam1'); await page.click('#place-add'); await page.waitForFunction(() => /추가했습니다/.test(document.querySelector('#place-msg').textContent), null, { timeout: 3000 }).catch(() => fail('링크 있는 주요지점 추가'));
await page.click('#cctv-btn');
await page.waitForFunction(() => window.__kk.some((x) => x.name === 'CustomOverlay' && x.o.content instanceof HTMLElement && /cctv-dot reg/.test(x.o.content.className)), null, { timeout: 5000 }).catch(() => fail('등록 링크 점이 지도에 보여야 함'));
await page.evaluate(() => window.__kk.filter((x) => x.o && x.o.content instanceof HTMLElement && /cctv-dot reg/.test(x.o.content.className)).pop().o.content.click());
if (!/가거도 CCTV/.test(await page.textContent('#cctv-pop')) || !(await page.locator('#cctv-pop a[href="https://island.example/cam1"][target="_blank"]').count()) || await page.locator('#cctv-pop video, #cctv-pop img').count()) fail('등록 링크는 이름과 새 창 링크만');
await page.click('#cctv-close'); await page.click('#cctv-btn'); if (await page.isVisible('#cctv-pop')) await page.click('#cctv-btn');
// 지도 우클릭 → 주소·좌표 카드와 핀(좌표 표시). 출발·목적지는 바뀌지 않는다
await page.evaluate(() => window.__kl.rightclick({ latLng: { getLat: () => 37.5, getLng: () => 127.0 } }));
await page.waitForFunction(() => !document.querySelector('#ms-card').hidden && /37\.5/.test(document.querySelector('#ms-dec').textContent), null, { timeout: 3000 }).catch(async () => fail('우클릭 좌표 카드: ' + await page.textContent('#ms-dec')));
if (!/테스트 주소/.test(await page.textContent('#ms-name'))) fail('우클릭 주소 표시');
const pin = await page.evaluate(() => window.__kk.filter((x) => x.name === 'CustomOverlay' && /found-pin/.test(x.o.content || '')).map((x) => x.o.content).pop());
if (!/37\.5/.test(pin || '') || !/127/.test(pin || '')) fail('핀에 좌표가 보여야 함: ' + pin);
// 위치 카드 → 임무브리핑 장소 칸에 넣기
if ((await page.locator('#ms-brsel option').count()) < 1) fail('브리핑에 넣을 칸 목록');
await page.selectOption('#ms-brsel', 'place'); await page.click('#ms-brput');
if (!(await page.isVisible('#sheet-4'))) fail('넣은 뒤 ④가 보여야 함');
const put = await page.inputValue('input[data-k="place"]'); if (!/테스트 주소\(37\.5/.test(put)) fail('브리핑 장소 칸: ' + put);
if (!/브리핑|전송문|화재 장소/.test(await page.inputValue('#br-out')) || !/화재 장소\(좌표\) : 테스트 주소/.test(await page.inputValue('#br-out'))) fail('전송문 반영: ' + await page.inputValue('#br-out'));
if (!/화재 장소\(좌표\)에 넣었습니다/.test(await page.textContent('#br-act-msg'))) fail('넣었다는 안내');
// 구조·구급·기타 양식에서도 카드의 칸 목록이 바로 바뀌고(마우스를 올리지 않아도) 넣을 수 있어야 함
for (const [cat, kind, key, label] of [[1, '산악구조', 'place', '구조 장소'], [2, '환자이송', 'take', '환자 인수'], [3, '장비이송', 'board', '탑승 장소'], [3, '훈련비행', 'place', '훈련장소']]) {
  await page.click('#sheet-tab-4'); await page.click(`#br-cats .chip[data-c="${cat}"]`); await page.click(`#br-types .chip[data-t="${kind}"]`);
  const opts = await page.$$eval('#ms-brsel option', (o) => o.map((x) => x.value + '|' + x.textContent));
  if (!opts.some((o) => o.startsWith(key + '|') && o.includes(kind) && o.includes(label))) fail(`${kind} 칸 목록: ` + opts.join(' / '));
  if (await page.isDisabled('#ms-brput')) fail(`${kind}에서 [④ 브리핑에 넣기]가 비활성`);
  await page.selectOption('#ms-brsel', key); await page.click('#ms-brput');
  const v = await page.inputValue(`input[data-k="${key}"]`); if (!/테스트 주소\(37\.5/.test(v)) fail(`${kind} 장소 칸: ` + v);
}
if (errors.length) fail('페이지 오류: ' + errors.join(' / '));
console.log('PASS kakao');
await browser.close(); srv.kill();
