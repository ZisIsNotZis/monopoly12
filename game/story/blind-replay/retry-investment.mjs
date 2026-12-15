// 真实离线页，操作只走可见控件。对照重选前后的盘面、骰子流、账本和独立新局。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { findChrome } from '../chrome-path.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: findChrome() });
const errors = [];
async function open(width) {
  const page = await browser.newPage({ viewport: { width, height: width === 360 ? 640 : 900 }, hasTouch: true });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => {
    if (r.request().url().startsWith('file:')) return r.continue();
    errors.push(r.request().url());
    return r.abort();
  });
  page.setDefaultTimeout(8000);
  await page.goto(pathToFileURL('game/dist/monopoly12.html').href);
  const tap = name => page.getByRole('button', { name, exact: typeof name === 'string' }).tap();
  const state = () => page.evaluate(() => window.__monopoly12.g);
  const direction = dir => page.locator('#board .candidate[data-dir="' + dir + '"]').tap();
  await page.locator('#launch-normal').tap();
  await tap('掷骰'); await tap('不买');
  await tap('掷骰'); await tap('结束并掷骰');
  await direction('北'); await tap(/^买 \(1,2\)/);
  await tap('掷骰'); await direction('南');
  await page.getByRole('button', { name: /^买 \(0,5\)/ }).waitFor();
  async function finish(choice) {
    await tap(choice);
    await tap('掷骰'); await tap('结束并掷骰');
    await tap(/^快进到第 60 天结算/);
    await page.getByRole('button', { name: /重开一局/ }).waitFor();
    console.log(width, await page.locator('#status').innerText());
    return state();
  }
  return { page, tap, state, finish };
}
try {
  const { page, tap, state, finish } = await open(360);
  const before = await state();
  const buy = /^买 \(0,5\)/;
  const won = await finish(buy);
  for (const choice of [buy, '不买']) {
    await tap(/^回到第 4 天/);
    assert.deepEqual(await state(), before);
    assert.match(await page.locator('#hint').innerText(), /上次你选了「买 \(0,5\)」/);
    const after = await finish(choice);
    const hint = await page.locator('#hint').innerText();
    if (choice === buy) {
      assert.deepEqual(after, won);
      assert.match(hint, /资产不变/);
    } else {
      assert.match(hint, /这块地最终归了对手/);
      if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
      const control = await open(1280);
      assert.deepEqual(await control.state(), before);
      assert.deepEqual(after, await control.finish('不买'));
      assert.match(hint, /资产少了 13,834/);
      await tap(/^回到第 4 天/);
      assert.deepEqual(await state(), before);
      assert.match(await page.locator('#hint').innerText(), /上次你选了「不买」/);
      assert.deepEqual(await finish(buy), won);
      assert.match(await page.locator('#hint').innerText(), /资产多了 13,834/);
    }
  }
  // 回到买地屏后刷新只续普通进度，不应凭空延续上局比较。
  await tap(/^回到第 4 天/);
  await page.reload();
  assert.equal(await page.locator('#launch-normal').textContent(), '继续普通局');
  await page.locator('#launch-normal').tap();
  await page.getByRole('button', { name: buy }).waitFor();
  const restored = await state();
  assert.equal(restored.day, 4);
  assert.deepEqual(restored.rng, before.rng);
  assert.deepEqual(restored.players, before.players);
  assert.deepEqual(restored.pendingBuy, before.pendingBuy);
  assert.equal(await page.locator('.retry-summary').count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
