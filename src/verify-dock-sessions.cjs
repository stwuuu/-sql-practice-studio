const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const url=require('node:url').pathToFileURL(path.join(__dirname,'../index.html')).href;

async function main(){
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined,headless:true});
  try{
    const desktop={width:1440,height:900};
    const p=await browser.newPage({viewport:desktop,offline:true,serviceWorkers:'block'});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',error=>errors.push(error.message));
    const userLabels=p.locator('#dock .msg-bubble.user .msg-meta');
    const send=async text=>{
      await p.fill('#ai-input',text);
      await p.click('#ai-send-btn');
      await p.waitForSelector('#dock #ai-send-btn:enabled');
      await p.locator('#dock .md-body').last().waitFor();
    };
    const check=async(view,sql,draft,messages)=>{
      assert.equal(await p.getAttribute('body','data-page'),view);
      assert.ok(await p.isHidden('#ai-history-modal'));
      assert.ok(await p.isVisible('#dock #ai-input'));
      assert.equal(await p.inputValue(view==='lab'?'#lab-sql':'#wb-sql'),sql);
      assert.equal(await p.inputValue('#ai-input'),draft);
      assert.deepEqual(await p.locator('#dock .msg-bubble.user > div:last-child').allTextContents(),messages);
    };
    const history=async text=>{
      await p.click('#dock-history');
      await p.fill('#ai-history-search',text);
      assert.equal(await p.locator('#ai-history-list .hist-resume').count(),1);
    };
    const resume=async text=>{
      await history(text);
      await p.click('#ai-history-list .hist-resume');
    };
    await p.goto(url);
    await p.waitForSelector('#new-file',{state:'attached'});
    for(const view of ['lab','workbench']){
      const lab=view==='lab', sql=lab?'SELECT 123;':'SELECT 456;';
      const toggle=lab?'#lab-ask-ai-btn':'#show-dock';
      const first=`${view} first`, second=`${view} second`, follow=`${view} follow-up`;
      if(lab)await p.click('[data-go=lab]');
      else{
        await p.locator('[data-go=home]').first().evaluate(button=>button.click());
        await p.click('.launch');
      }
      await p.fill(lab?'#lab-sql':'#wb-sql',sql);
      await p.click(toggle);
      const exercise=await p.inputValue('#ai-exercise-select');
      assert.equal(Boolean(exercise),!lab);
      await p.selectOption('#ai-guidance','answer');
      await send(first);
      assert.deepEqual(await userLabels.allTextContents(),['我 · 答案解析']);
      await p.fill('#ai-input','draft A');
      await p.click('#dock-new');
      await check(view,sql,'',[]);
      assert.equal(await p.isVisible('#ai-include-lab'),lab);
      assert.equal(await p.inputValue('#ai-exercise-select'),exercise);
      await send(second);
      assert.deepEqual(await userLabels.allTextContents(),[lab?'我 · 自由问答':'我 · 一步步教']);
      await p.fill('#ai-input','draft B');
      await history(first);
      await p.click('#ai-history-list summary');
      assert.equal(await p.locator('.history-message').first().innerText(),first);
      await p.click('#done-ai-history-modal');
      await check(view,sql,'draft B',[second]);
      await resume(first);
      await check(view,sql,'draft A',[first]);
      await p.click(lab?'[data-query="1"]':'#next-q');
      assert.equal(await p.inputValue('#ai-input'),'');
      await p.click(lab?'[data-query="0"]':'#prev-q');
      await check(view,sql,'draft A',[first]);
      await p.click('#close-ai');
      await p.click(toggle);
      await check(view,sql,'draft A',[first]);
      await p.selectOption('#ai-guidance','hint');
      await send(follow);
      await check(view,sql,'',[first,follow]);
      assert.deepEqual(await userLabels.allTextContents(),['我 · 答案解析','我 · 只给提示']);
      await resume(second);
      await check(view,sql,'draft B',[second]);
      await p.setViewportSize({width:390,height:844});
      for(const id of ['dock-new','dock-history','expand-ai','close-ai']){
        const btn=p.locator('#'+id);
        await btn.click({trial:true});
        const rect=await btn.boundingBox();
        assert.ok(rect.x>=0 && rect.x+rect.width<=390,id);
      }
      await p.click('#dock-history');
      await p.click('#ai-history-new-btn');
      await check(view,sql,'',[]);
      assert.equal(await p.isVisible('#ai-include-lab'),lab);
      assert.equal(await p.inputValue('#ai-exercise-select'),exercise);
      await p.setViewportSize(desktop);
    }
    await resume('lab second');
    await check('workbench','SELECT 456;','draft B',['lab second']);
    await send('cross-context follow-up');
    await check('workbench','SELECT 456;','',['lab second','cross-context follow-up']);
    assert.deepEqual(errors,[]);
    console.log('Dock sessions, previews, follow-ups, drafts, editor isolation and mobile controls OK');
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error.stack.slice(0,1200));process.exitCode=1});
