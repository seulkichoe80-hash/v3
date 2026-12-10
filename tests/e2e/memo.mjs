// ③ NOTAM 칸에 일시·메모 덧붙이기: 3번 칸 기본 제공, 원문 뒤에 [수기메모] 줄, 목록·제목 표시, 일시가 비행 시간대와 겹쳐야 발효로 판정
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const PORT = 8033, ROOT = new URL('../../', import.meta.url).pathname;
const srv = spawn('python3', ['run.py', '--mock', '--port', String(PORT), '--no-browser'], { cwd: ROOT, env: { ...process.env, HELIWX_NOTAM_FILE: `/tmp/memo-${Date.now()}.json` } });
const fail = (m) => { console.error('FAIL:', m); srv.kill(); process.exit(1); };
for (let i = 0; i < 40; i++) { try { await fetch(`http://localhost:${PORT}/api/client-config`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
const browser = await pw.chromium.launch(); const page = await browser.newPage();
await page.route(/dapi\.kakao\.com/, (r) => r.abort());
await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector('#map-off:not([hidden])');
await page.click('#sheet-tab-3');
if (!(await page.locator('#notam-3').count())) fail('3번 칸이 기본으로 있어야 함');
await page.click('#notam-3-sum');
if (!(await page.isDisabled('#notam-3-memo-add'))) fail('NOTAM이 없으면 메모 추가 비활성');
await page.fill('#notam-3', '(D2840/26 NOTAMN\nQ)RKRR/QRPCA/IV/BO/W/000/600/3735N12659E003\nA)RKRR B)2609261500 C)2612261459\nE)TEMPO PROHIBITED AREA ACT AS FLW\nA CIRCLE RADIUS 2NM CENTERED ON 373523N1265832E\nF)SFC G)FL600)');
await page.click('#notam-3-save'); await page.waitForFunction(() => /저장됨/.test(document.querySelector('#notam-3-status').textContent), null, { timeout: 5000 }).catch(() => fail('3번 칸 저장 안 됨'));
// 종료만 넣으면 거부
await page.fill('#notam-3-me', '2026-12-03T12:00'); await page.click('#notam-3-memo-add');
if (!/시작 일시/.test(await page.textContent('#notam-3-status'))) fail('시작 없이 종료만 넣으면 안내');
await page.fill('#notam-3-ms', '2026-12-03T09:00'); await page.fill('#notam-3-memo', '현장 크레인 작업 중, 100ft'); await page.click('#notam-3-memo-add');
const t3 = await page.inputValue('#notam-3');
if (!/F\)SFC G\)FL600\)\n\[수기메모\] \[2026-12-03 09:00 ~ 2026-12-03 12:00 KST\] 현장 크레인 작업 중, 100ft$/.test(t3)) fail('메모 줄: ' + t3);
await page.waitForFunction(() => /\[메모\]/.test(document.querySelector('#notam-3-title').textContent), null, { timeout: 5000 }).catch(() => fail('칸 제목에 메모 표시'));
// 판단: 출발 시각이 메모 일시(12/3 09~12시 KST) 밖이면 미발효, 안이면 발효(수기 일시 기준)
await page.click('#sheet-tab-1'); await page.check('#coord-toggle');
await page.fill('#pt-from-coord', '37.5583, 126.7906'); await page.dispatchEvent('#pt-from-coord', 'change');
await page.fill('#pt-to-coord', '37.5547, 126.9707'); await page.dispatchEvent('#pt-to-coord', 'change');
const run = async (dep, re, why) => {
  await page.fill('#depart', dep); await page.click('#run');
  await page.waitForFunction((s) => new RegExp(s).test(document.querySelector('#notam-list').textContent), re.source, { timeout: 15000 }).catch(async () => fail(why + ': ' + await page.textContent('#notam-list')));
};
await run('2026-12-03T15:00', /미발효 \(수기 일시 기준\)/, '메모 일시 밖은 미발효');
await run('2026-12-03T10:00', /비행 시간대 발효 \(수기 일시 기준\)/, '메모 일시 안은 발효');
if (!/12\/3 09:00~12\/3 12:00 KST 현장 크레인 작업 중, 100ft/.test(await page.textContent('#notam-list'))) fail('카드에 일시·메모 표시');
if (await page.locator('#man-box').count()) fail('수기 NOTAM 신규 추가 양식은 없어야 함');
console.log('PASS memo'); await browser.close(); srv.kill();
