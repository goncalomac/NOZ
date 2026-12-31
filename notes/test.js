// node notes/test.js [folder for screenshots]   (needs playwright)
const assert = require('assert'), path = require('path');
const { chromium } = require('playwright');
const { parseNotes, decodeFile } = require('./parse.js');
const shots = process.argv[2];

const got = parseNotes('loose line\nsecond line\r\n\r\nMy website:\r\n- fix menu\r\n[x] buy domain\r\nideia: tema escuro\r\n\r\nNotas:\r\numa nota\r\n\r\nROBOT\r\n1. wheels');
assert.deepEqual(got.map(p => [p.name, p.items.map(i => [i.kind, i.text, i.done])]), [
  ['From my notes file', [['note', 'loose line\nsecond line', false]]],
  ['My website', [['todo', 'fix menu', false], ['todo', 'buy domain', true], ['idea', 'tema escuro', false], ['note', 'uma nota', false]]],
  ['ROBOT', [['todo', 'wheels', false]]]]);
assert.equal(decodeFile(new Uint8Array([0x61, 0xE7, 0xE3, 0x6F])), 'ação');
assert.equal(decodeFile(new Uint8Array([0xFF, 0xFE, 0xE7, 0])), 'ç');

(async () => {
  const browser = await chromium.launch();
  const errors = [], url = 'file://' + path.join(__dirname, 'index.html');
  const start = async o => { const p = await (await browser.newContext(o)).newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(url); return p; };
  const fits = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the screen');
  const shot = async (p, n) => { await fits(p); if (shots) await p.screenshot({ path: path.join(shots, n + '.png') }); };

  const p = await start({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await shot(p, 'desktop');
  await p.fill('#add-text', '<b>new & odd</b>'); await p.press('#add-text', 'Enter');
  await p.reload();
  assert.equal(await p.locator('.todo .text', { hasText: '<b>new & odd</b>' }).count(), 1, 'kept after reload');
  await p.click('[aria-label="<b>new & odd</b>"]'); assert.match(await p.textContent('#done summary'), /2/);
  await p.click('.idea .text >> nth=0'); await p.fill('#edit-text', 'Changed idea'); await p.click('[data-stop]');
  assert.equal(await p.locator('.idea', { hasText: 'Changed idea' }).count(), 1);
  await p.click('.idea .text >> nth=0'); await p.fill('#edit-text', ''); await p.press('#edit-text', 'Escape');
  assert.equal(await p.locator('.idea').count(), 1);
  await p.click('#toast button'); assert.equal(await p.locator('.idea', { hasText: 'Changed idea' }).count(), 1, 'undo');
  await p.click('.note .text >> nth=0'); await p.selectOption('#edit-project', { label: 'Oak bookshelf' });
  assert.equal(await p.locator('.note').count(), 1, 'moved');
  await p.fill('#search', 'rain'); assert.ok(await p.locator('.hit').count() >= 3);
  await p.click('.hit >> nth=1'); assert.equal(await p.inputValue('#p-name'), 'Weather station');
  await p.click('.opts summary'); await p.click('[data-remove]'); await p.click('#toast button'); assert.equal(await p.inputValue('#p-name'), 'Weather station');
  await p.click('[data-view=""]'); await shot(p, 'all');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#backup')]);
  const backup = require('fs').readFileSync(await dl.path(), 'utf8');
  await p.click('[data-clear]'); await shot(p, 'empty');
  await p.click('#open-import');
  await p.setInputFiles('#import-file', { name: 'n.txt', mimeType: 'text/plain', buffer: Buffer.from('Loja online:\n- tratar da navega\xE7\xE3o\nidea: gift cards', 'latin1') });
  await p.waitForFunction(() => document.getElementById('import-text').value);
  await p.click('#import-read'); await shot(p, 'import'); await p.click('#import-add');
  assert.match(await p.textContent('.card'), /Loja online.*navegação/);
  await p.click('#open-import'); await p.fill('#import-text', backup); await p.click('#import-read');
  assert.equal(await p.locator('.card').count(), 3, 'restored');
  await p.click('nav [data-new]'); await p.fill('#new-name', 'Fresh'); await p.press('#new-name', 'Enter');
  assert.equal(await p.inputValue('#p-name'), 'Fresh');

  await shot(await start({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), 'phone');
  await shot(await start({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }), 'dark');
  await fits(await start({ viewport: { width: 720, height: 800 } }));
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
