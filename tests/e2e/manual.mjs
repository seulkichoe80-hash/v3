// ③ 수기 NOTAM 추가: 좌표 입력 → 빈 칸에 NOTAM 글 저장 → 판단 시 경로 통과 NOTAM으로 표시(수기 표시·주의 박스)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const PORT = 8033, ROOT = new URL('../../', import.meta.url).pathname;
const srv = spawn('python3', ['run.py', '--mock', '--port', String(PORT), '--no-browser'], { cwd: ROOT, env: { ...process.env, HELIWX_NOTAM_FILE: `/tmp/man-${Date.now()}.json` } });
const fail = (m) => { console.error('FAIL:', m); srv.kill(); process.exit(1); };
for (let i = 0; i < 40; i++) { try { await fetch(`http://localhost:${PORT}/api/client-config`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
const browser = await pw.chromium.launch(); const page = await browser.newPage();
await page.route(/dapi\.kakao\.com/, (r) => r.abort());
await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector('#map-off:not([hidden])');
await page.click('#sheet-tab-3'); await page.click('#man-box > summary');
await page.selectOption('#man-kind', 'restricted'); await page.fill('#man-r', '2');
await page.fill('#man-q', '37.5565, 126.88'); await page.press('#man-q', 'Enter');
await page.waitForFunction(() => /📍/.test(document.querySelector('#man-pick').textContent), null, { timeout: 3000 }).catch(() => fail('장소 좌표 표시 안 됨'));
await page.fill('#man-t', '산불 진화 헬기 작전 구역'); await page.check('#man-perm'); await page.fill('#man-tel', '02-524-0315');
await page.click('#man-add');
await page.waitForFunction(() => /번 칸에 추가/.test(document.querySelector('#man-msg').textContent), null, { timeout: 5000 }).catch(async () => fail('추가 실패: ' + await page.textContent('#man-msg')));
const v = await page.inputValue('#notam-1');
if (!/^\(D9001\/\d\d NOTAMN/.test(v) || !/\[수기\] 산불 진화 헬기 작전 구역/.test(v) || !/RADIUS 2NM/.test(v) || !/PRIOR PERMISSION REQUIRED 02-524-0315/.test(v)) fail('NOTAM 글: ' + v);
if (!/✍ D9001/.test(await page.textContent('#notam-1-title'))) fail('칸 제목에 수기 표시: ' + await page.textContent('#notam-1-title'));
// 두 번째 추가는 다음 빈 칸 + 번호 이어짐
await page.fill('#man-q', '36.0, 128.0'); await page.press('#man-q', 'Enter'); await page.click('#man-add');
await page.waitForFunction(() => /②번 칸에 추가/.test(document.querySelector('#man-msg').textContent), null, { timeout: 5000 }).catch(async () => fail('두 번째 추가: ' + await page.textContent('#man-msg')));
if (!/D9002\//.test(await page.inputValue('#notam-2'))) fail('번호가 이어지지 않음');
// 새로고침해도 저장돼 있음
await page.reload(); await page.waitForSelector('#map-off:not([hidden])'); await page.click('#sheet-tab-3');
if (!/D9001\//.test(await page.inputValue('#notam-1'))) fail('저장 후 새로고침해도 남아야 함');
// 경로 판단: 김포→서울역이 수기 구역(37.5565, 126.88, 반경 2NM) 통과
await page.click('#sheet-tab-1'); await page.check('#coord-toggle');
await page.fill('#pt-from-coord', '37.5583, 126.7906'); await page.dispatchEvent('#pt-from-coord', 'change');
await page.fill('#pt-to-coord', '37.5547, 126.9707'); await page.dispatchEvent('#pt-to-coord', 'change');
await page.click('#run'); await page.waitForSelector('#notam-list .n', { timeout: 15000 });
if (!/수기/.test(await page.textContent('#notam-list .n'))) fail('NOTAM 목록에 수기 표시 없음');
if (!/D9001/.test(await page.textContent('#rows')) || !/D9001/.test(await page.textContent('#ops-box'))) fail('근거 표·주의 박스에 수기 NOTAM이 없음');
console.log('PASS manual'); await browser.close(); srv.kill();
