// Local browser only. Run with an installed Playwright:
//   CHROMIUM_PATH=/path/to/chromium node repro.cjs /path/to/monopoly12.html [evidence-dir]
// If Playwright is not on Node's module path, set PLAYWRIGHT_MODULE to its installed directory.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const url = pathToFileURL(resolve(process.argv[2])).href;
  const out = process.argv[3];
  if (out) mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--single-process', '--no-zygote', '--disable-gpu', '--disable-software-rasterizer'] });
  try {
    // Reuse the browser and reload after clearing the first run's local checkpoint.
    const page = await browser.newPage({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const roll = async () => {
      await page.goto(url);
      const launch = page.locator('#launch-normal');
      assert.equal((await launch.textContent()).trim(), '开始普通局');
      await launch.tap();
      await page.getByRole('button', { name: '掷骰', exact: true }).tap();
      await page.getByRole('button', { name: '不买', exact: true }).waitFor();
    };
    await roll();
    const evidence = await page.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), height: +r.height.toFixed(1) };
      };
      const hit = (el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      };
      const find = (q) => document.querySelector(q);
      const cells = [...document.querySelectorAll('#board .cell')];
      const actions = [...document.querySelectorAll('#actions .act')];
      return {
        viewport: [innerWidth, innerHeight], hint: find('#hint').textContent,
        heading: box(find('#pane-head')), board: box(find('#board')), dock: box(find('#actions')),
        cellCentersVisible: cells.filter(hit).length, totalCells: cells.length,
        lots: cells.filter((el) => el.dataset.buy).map((el) => ({ at: [el.dataset.col, el.dataset.row], badge: el.textContent, hit: hit(el) })),
        buttons: actions.map((el) => ({ label: el.textContent, height: box(el).height, hit: hit(el) })),
      };
    });
    console.log(JSON.stringify(evidence, null, 2));
    if (out) await page.screenshot({ path: resolve(out, 'first-turn.png') });
    if (process.env.MEASURE_ONLY) return;
    assert.match(evidence.hint, /3 块地都预计收不到租.*9 次.*4,000.*路格才交租/);
    assert.equal(evidence.cellCentersVisible, evidence.totalCells);
    assert.equal(evidence.lots.length, 3);
    for (const { at, badge, hit } of evidence.lots) {
      assert.ok(hit);
      assert.ok(evidence.buttons.some((b) => b.label === `买 (${at.join(',')}) · ${badge}` && b.hit && b.height >= 44));
    }
    const summary = page.getByText('怎么算的？', { exact: true });
    await summary.tap();
    const details = page.locator('#opening-land-math');
    assert.ok(await details.isVisible());
    assert.match(await details.textContent(), /5 步[\s\S]*每次收租 282[\s\S]*2,360[\s\S]*8,200/);
    await page.waitForFunction(() => {
      const math = document.querySelector('#opening-land-math').getBoundingClientRect();
      return math.top >= document.querySelector('#pane-head').getBoundingClientRect().bottom
        && math.bottom <= document.querySelector('#actions').getBoundingClientRect().top - 4;
    });
    if (out) await page.screenshot({ path: resolve(out, 'details.png') });
    await page.getByRole('button', { name: '不买', exact: true }).tap();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('第 2 天'));
    assert.match(await page.locator('#log').textContent(), /你 没有买地/);
    assert.ok(!(await details.isVisible()));
    // A fresh first turn: tapping the numbered plot itself still buys that plot.
    await page.evaluate(() => localStorage.clear());
    await roll();
    await page.locator('#board [data-buy="1"]').tap();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('第 2 天'));
    assert.match(await page.locator('#log').textContent(), /你 买下 \(6,3\)/);
    assert.deepEqual(errors, []);
    console.log('360×640: 49 cell centers + all three buy plots visible; details, skip, and direct plot purchase passed.');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
