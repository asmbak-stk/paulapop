const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + require('path').resolve(__dirname, '..', 'index.html'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: (process.env.OUT || '.') + '/01-startup.png' });
  await page.click('#start-ok');
  await page.waitForTimeout(800);
  const state = await page.evaluate(() => ({ audioReady: App.audioReady, hidden: document.getElementById('startup').hidden, focus: document.activeElement.id }));
  console.log('after start:', JSON.stringify(state));
  await page.screenshot({ path: (process.env.OUT || '.') + '/02-main.png' });
  // play
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  console.log('playing:', await page.evaluate(() => ({ playing: App.playing, pos: document.getElementById('pos').textContent, playrow: !!document.querySelector('.playrow') })));
  await page.screenshot({ path: (process.env.OUT || '.') + '/03-playing.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  console.log('stopped:', await page.evaluate(() => ({ playing: App.playing, pos: document.getElementById('pos').textContent })));
  // write note, undo
  await page.click('#grid');
  await page.keyboard.press('Home');
  const before = await page.evaluate(() => document.getElementById('cell-0-0').textContent);
  await page.keyboard.press('q');
  const after = await page.evaluate(() => ({ c: document.getElementById('cell-0-0').textContent, cur: App.cursor.row, undo: App.undoStack.length, act: document.getElementById('grid').getAttribute('aria-activedescendant') }));
  console.log('note:', before, '->', JSON.stringify(after));
  await page.keyboard.press('Control+z');
  console.log('undo:', await page.evaluate(() => document.getElementById('cell-0-0').textContent), 'undoBtn disabled:', await page.evaluate(() => document.getElementById('btn-undo').disabled));
  // tabs via keyboard
  await page.click('#tab-inst');
  await page.keyboard.press('ArrowRight');
  console.log('tab:', await page.evaluate(() => ({ active: document.activeElement.id, toolsHidden: document.getElementById('panel-tools').hidden })));
  // tools: write drums on ch 1
  await page.click('#t-drums');
  await page.waitForTimeout(100);
  console.log('status:', await page.evaluate(() => document.getElementById('status').textContent));
  await page.screenshot({ path: (process.env.OUT || '.') + '/04-tools.png' });
  // notepad
  await page.click('#btn-notepad');
  await page.click('#notepad .key[data-semi="4"]');
  console.log('notepad hidden:', await page.evaluate(() => document.getElementById('notepad').hidden));
  // export MOD + WAV (worker)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tab-file').then(() => page.click('#exp-mod'))]);
  console.log('mod download:', dl.suggestedFilename());
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#exp-wav')]);
  console.log('wav download:', dl2.suggestedFilename(), 'status:', await page.evaluate(() => document.getElementById('status').textContent));
  await page.screenshot({ path: (process.env.OUT || '.') + '/05-file.png' });
  // narrow viewport
  await page.setViewportSize({ width: 800, height: 700 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: (process.env.OUT || '.') + '/06-narrow.png' });
  console.log('body scrollWidth vs clientWidth:', await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]));
  console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
