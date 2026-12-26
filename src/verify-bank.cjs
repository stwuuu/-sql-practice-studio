const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const url = require('node:url').pathToFileURL(path.join(__dirname, '../index.html')).href;

async function main() {
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || undefined});
  try {
    const context = await browser.newContext({offline: true, viewport: {width: 1440, height: 900}});
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', err => errors.push(err.stack?.slice(0, 320) || err.message));
    await p.goto(url);
    await p.waitForSelector('.launch');
    await p.click('#settings');
    assert.equal(await p.isChecked('#cfg-remember'), false);
    await p.selectOption('#cfg-mode', 'api');
    await p.fill('#cfg-endpoint', 'https://tutor.invalid/v1');
    await p.fill('#cfg-key', 'offline-test-only');
    await p.fill('#cfg-model', 'test');
    await p.click('#api-config-form [type=submit]');
    const keySaved = () => p.evaluate(() => Boolean(JSON.parse(localStorage.sql_studio_prelim_ai_config).apiKey));
    assert.equal(await keySaved(), false);
    await p.reload();
    await p.click('#settings');
    assert.equal(await p.inputValue('#cfg-key'), 'offline-test-only');
    await p.check('#cfg-remember');
    await p.click('#api-config-form [type=submit]');
    assert.equal(await keySaved(), true);
    await p.click('#settings');
    await p.uncheck('#cfg-remember');
    await p.click('#api-config-form [type=submit]');
    assert.equal(await keySaved(), false);
    const other = await p.context().newPage();
    await other.goto(url);
    await other.click('#settings');
    assert.equal(await other.inputValue('#cfg-key'), '');
    await other.close();
    console.log('Session-only default, opt-in and opt-out OK');

    const base = await p.evaluate(() => {
      const first = document.querySelector('.launch').dataset.open;
      const ids = ['custom-1', 'custom-2', 'custom-3'];
      const names = ['查询课程的名称', '统计不同学院的学生数', '按学分筛选课程'];
      localStorage.sql_studio_prelim_custom_exercises = JSON.stringify(ids.map((id, i) => ({
        id, title:names[i], tables:['course'], solution:'SELECT cs_name FROM course;', category:'练习'
      })));
      localStorage.sql_studio_prelim_progress = JSON.stringify({
        exercises: {[first]:{lastSql:'SELECT 11'}, 'custom-1':{lastSql:'SELECT 22'}},
        xp:450, notebook:[first,...ids]
      });
      localStorage.prelim_studio_recent = JSON.stringify(ids[0]);
      localStorage.prelim_studio_drafts = JSON.stringify({[first]:'SELECT 11', 'custom-1':'SELECT 22','custom-3':'SELECT 33'});
      localStorage.prelim_studio_dockSelections = JSON.stringify({'exercise:custom-1':'test', 'lab:query':'other'});
      localStorage.sql_studio_prelim_ai_threads = JSON.stringify({
        threads:[{id:'test', exerciseId:ids[0], messages:[{role:'assistant', text:'已保存。', exerciseId:ids[0]}]}]
      });
      return first;
    });
    const read = () => p.evaluate(() => ({
      ids:JSON.parse(localStorage.sql_studio_prelim_custom_exercises).map(ex => ex.id),
      progress:JSON.parse(localStorage.sql_studio_prelim_progress),
      drafts:JSON.parse(localStorage.prelim_studio_drafts),
      recent:JSON.parse(localStorage.prelim_studio_recent),
      dock:JSON.parse(localStorage.prelim_studio_dockSelections)
    }));
    const openBank = async () => {
      await p.reload();
      await p.click('[data-go=bank]');
      await p.click('[data-stage=custom]');
    };
    await openBank();
    const before = await read();
    const remove = p.locator('.delete-custom').first();
    const clear = p.locator('#clear-custom-bank');
    assert.equal(await p.innerText('[data-stage=all]'), '全部 19 题');
    await remove.press('Enter');
    await p.waitForSelector('#confirm-modal');
    await p.keyboard.press('Escape');
    assert.deepEqual(await read(), before);
    await p.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'sql_studio_prelim_progress') throw Error('Simulated storage failure');
        write.call(this, key, value);
      };
    });
    await remove.click();
    await p.click('#confirm-modal-ok');
    await p.getByText(/无法保存更改/).waitFor();
    assert.deepEqual(await read(), before);
    await openBank();
    await remove.click();
    assert.match(await p.innerText('#confirm-modal-msg'), /查询课程的名称/);
    await p.click('#confirm-modal-ok');
    const after = await read();
    assert.deepEqual(after.ids, ['custom-2', 'custom-3']);
    assert.deepEqual(after.progress.notebook, [base, ...after.ids]);
    assert.equal(after.progress.exercises['custom-1'], undefined);
    assert.equal(after.recent, '');
    assert.deepEqual(after.drafts, {[base]:'SELECT 11', 'custom-3':'SELECT 33'});
    assert.deepEqual(after.dock, {'lab:query':'other'});
    await openBank();
    assert.equal(await p.locator('.delete-custom').count(), 2);
    for (const width of [390, 320]) {
      await p.setViewportSize({width, height: 844});
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.ok(await remove.isVisible());
      assert.ok(await clear.isVisible());
    }
    await clear.click();
    assert.match(await p.innerText('#confirm-modal-msg'), /全部 2 道/);
    await p.click('#confirm-modal-cancel');
    assert.deepEqual((await read()).ids, after.ids);
    await clear.click();
    await p.click('#confirm-modal-ok');
    assert.ok(await clear.isHidden());
    await p.setViewportSize({width: 1440, height: 900});
    await openBank();
    assert.match(await p.innerText('#exercise-grid'), /暂无题目/);
    await p.click('[data-stage=all]');
    assert.equal(await p.locator('#exercise-grid .ex-card').count(), 16);
    assert.equal(await p.locator('.delete-custom').count(), 0);
    const end = await read();
    assert.deepEqual(end.progress.notebook, [base]);
    assert.equal(end.progress.xp, 450);
    assert.deepEqual(end.drafts, {[base]:'SELECT 11'});
    assert.ok(await p.evaluate(() => JSON.parse(localStorage.sql_studio_prelim_ai_threads).threads[0].messages[0].text === '已保存。'));
    await p.click('[data-go=assistant]');
    assert.equal(await p.locator('#view-assistant .tutor-actions').getByText('去重练').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Cancel, rollback, individual and bulk deletion, mobile, reload and retained data OK');
  } finally {
    await browser.close();
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
