// 공공 AI 서비스 UI/UX 가이드라인 적용 점검: 접근성 자동 점검(axe) + 고지·키보드·의견 신고·저장 정보 지우기·취소 등
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const PORT = 8034, ROOT = new URL('../../', import.meta.url).pathname;
const AXE = readFileSync(ROOT + 'tests/e2e/vendor/axe.min.js', 'utf8');
const srv = spawn('python3', ['run.py', '--mock', '--port', String(PORT), '--no-browser'], { cwd: ROOT, env: { ...process.env, HELIWX_NOTAM_FILE: `/tmp/gl-${Date.now()}.json` } });
const fail = (m) => { console.error('FAIL:', m); srv.kill(); process.exit(1); };
for (let i = 0; i < 40; i++) { try { await fetch(`http://localhost:${PORT}/api/client-config`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
const browser = await pw.chromium.launch(); const ctx = await browser.newContext(); await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.route(/dapi\.kakao\.com/, (r) => r.abort());
await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector('#map-off:not([hidden])');
const axe = async (name) => {
  await page.evaluate(AXE);
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })).violations.map((x) => `${x.id}(${x.nodes.length}): ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`));
  if (v.length) fail(`접근성 위반 [${name}] ${v.join(' ; ')}`);
};
// 첫 방문: 사용법 자동 펼침, AI 아님 고지, 입력 근처 고지
if (await page.isVisible('#help-panel')) fail('사용법은 접혀 있어야 함(버튼으로 펼침)');
if (!/생성형 AI가 아니라/.test(await page.textContent('header'))) fail('AI 아님 고지');
if (!/자료 오류·지연/.test(await page.textContent('.runbar'))) fail('실행 버튼 근처 고지');
if (!/필수/.test(await page.textContent('#points')) || !/선택/.test(await page.textContent('#amb-box'))) fail('필수·선택 글자 표시');
await axe('① 초기');
await page.check('#coord-toggle'); await page.fill('#pt-from-coord', '37.5583, 126.7906'); await page.dispatchEvent('#pt-from-coord', 'change');
await page.fill('#pt-to-coord', '37.5547, 126.9707'); await page.dispatchEvent('#pt-to-coord', 'change');
await page.click('#run'); await page.waitForFunction(() => /판단 완료/.test(document.querySelector('#run-msg').textContent), null, { timeout: 15000 });
if (!/판단 완료\. 기상 기준 판정/.test(await page.textContent('#result-live'))) fail('판단 완료 낭독 통지');
if (!/지도 요약/.test(await page.textContent('#map-summary'))) fail('지도 요약 글');
if (!(await page.locator('#rows abbr[title]').count())) fail('약어 풀이(abbr)');
if (!(await page.locator('#rows a[href^="https://amo.kma.go.kr"]').count())) fail('근거 원문 링크');
if (!/조회 \d/.test(await page.textContent('#rows-time'))) fail('근거 조회 시각');
await axe('① 판단 결과');
await page.click('#run'); await page.waitForFunction(() => !document.querySelector('#prev-wrap').hidden, null, { timeout: 15000 }).catch(() => fail('이전 판단 결과 보존'));
// 탭 방향키 이동
await page.focus('#sheet-tab-1'); await page.keyboard.press('ArrowRight');
if (!(await page.isVisible('#sheet-2')) || (await page.evaluate(() => document.activeElement.id)) !== 'places-sum') fail('탭 방향키 이동');
await axe('② 주요지점'); await page.click('#sheet-tab-3'); await axe('③ 항공고시보');
await page.click('#sheet-tab-4'); await axe('④ 임무브리핑');
// ④ 좌표 오류는 글로 안내, 개인정보 의심 시 복사 전 확인
await page.fill('input[data-ck="place"]', 'abc'); await page.press('input[data-ck="place"]', 'Enter');
if (!/좌표를 읽지 못했습니다/.test(await page.textContent('small[data-ek="place"]')) || (await page.getAttribute('input[data-ck="place"]', 'aria-invalid')) !== 'true') fail('브리핑 좌표 오류 글 안내');
await page.fill('#br-out', '- 환자정보 : 900101-1234567'); await page.dispatchEvent('#br-out', 'input');
let asked = ''; page.once('dialog', (d) => { asked = d.message(); d.dismiss(); }); await page.click('#br-copy');
if (!/주민등록번호/.test(asked)) fail('개인정보 의심 시 복사 전 확인');
if (!/복사하지 않았습니다/.test(await page.textContent('#br-msg'))) fail('취소하면 복사하지 않음');
await page.waitForTimeout(4500); if (!/복사하지 않았습니다/.test(await page.textContent('#br-msg'))) fail('안내 문구가 자동으로 사라지면 안 됨');
// 의견·오류 신고: 접수 → 번호 → 처리 상태 확인(운영자가 상태 변경)
await page.click('#fb-wrap > summary'); await page.selectOption('#fb-kind', '자료가 틀렸어요'); await page.fill('#fb-text', '시정 값이 다릅니다'); await page.click('#fb-send');
await page.waitForFunction(() => /접수 번호 F/.test(document.querySelector('#fb-msg').textContent), null, { timeout: 5000 }).catch(() => fail('의견 접수'));
const fid = (await page.textContent('#fb-msg')).match(/F[\d-]+[0-9a-f]+/)[0];
await fetch(`http://localhost:${PORT}/api/feedback/${fid}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${PORT}` }, body: JSON.stringify({ status: '처리완료', reply: '확인했습니다' }) });
await page.click('#fb-refresh'); await page.waitForFunction(() => /처리완료/.test(document.querySelector('#fb-mine').textContent), null, { timeout: 5000 }).catch(() => fail('처리 상태 확인'));
const csv = await (await fetch(`http://localhost:${PORT}/api/feedback?format=csv`)).text(); if (!csv.includes('시정 값이 다릅니다')) fail('접수 CSV');
// 기록 안내와 저장 정보 지우기
await page.click('#privacy > summary'); if (!/AI 학습에 쓰지 않습니다/.test(await page.textContent('#privacy'))) fail('기록 안내');
if (!(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('heliwx.'))))) fail('저장된 값이 있어야 함');
page.once('dialog', (d) => d.accept()); await page.click('#clear-local'); await page.waitForSelector('#map-off:not([hidden])');
if (await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'heliwx.helpSeen').length)) fail('저장 정보가 지워져야 함: ' + await page.evaluate(() => Object.keys(localStorage).join()));
// 판단 중 취소
await page.route('**/api/raw/*', (r) => r.abort()); await page.route(/\/api\/(metar|taf|asos|aws|warn|lightning|sigwx)/, async (r) => { await new Promise((res) => setTimeout(res, 1500)); r.continue(); });
await page.check('#coord-toggle'); await page.fill('#pt-from-coord', '37.5583, 126.7906'); await page.dispatchEvent('#pt-from-coord', 'change'); await page.fill('#pt-to-coord', '37.5547, 126.9707'); await page.dispatchEvent('#pt-to-coord', 'change');
await page.click('#run'); await page.waitForSelector('#run-cancel:not([hidden])'); await page.click('#run-cancel');
if (!/취소했습니다/.test(await page.textContent('#run-msg')) || (await page.isDisabled('#run'))) fail('판단 취소');
if (errors.length) fail('페이지 오류: ' + errors.join(' / '));
console.log('PASS guideline'); await browser.close(); srv.kill();
