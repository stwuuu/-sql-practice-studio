const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const url=require('node:url').pathToFileURL(path.join(__dirname,'../index.html')).href;

// Only the model is simulated. The app uses real SQLite workers and browser storage.
function mockProvider(){
  const endpoint='https://tutor.invalid/v1';
  localStorage.setItem('sql_studio_prelim_ai_config',JSON.stringify({
    mode:'api',endpoint,apiKey:'offline-only',model:'test'
  }));
  const localFetch=window.fetch.bind(window);
  window.fetch=async(input,init)=>{
    const target=new URL(input.url||input,location.href);
    if(['blob:','data:','file:'].includes(target.protocol))return localFetch(input,init);
    if(target.href!==endpoint+'/chat/completions')throw new Error('Unexpected network request');
    window.requestBody=JSON.parse(init.body);
    window.requestCount++;
    const {exercise,mode}=window.reply;
    if(mode==='pending')return new Promise((_,reject)=>{
      init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true});
    });
    if(mode==='legacy'){
      if(window.requestBody.tools)return Response.json({error:{message:'tools unsupported'}},{status:400});
      const content='```json-exercise\n'+JSON.stringify(exercise)+'\n```';
      return Response.json({choices:[{message:{content}}]});
    }
    const candidate=mode==='repair'&&window.requestCount===1
      ? {...exercise,solution:'SELECT missing_before_repair FROM orders;'} : exercise;
    const tool={name:mode==='variant'?'create_exercise':'save_to_notebook',arguments:JSON.stringify(candidate)};
    const call={id:'call_test',type:'function',function:tool};
    if(mode==='stream'){
      const event=delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\n\n';
      const split=Math.floor(tool.arguments.length/2);
      return new Response(
        event({tool_calls:[{...call,index:0,function:{...tool,arguments:tool.arguments.slice(0,split)}}]})+
        event({tool_calls:[{index:0,function:{arguments:tool.arguments.slice(split)}}]})+'data: [DONE]\n\n',
        {headers:{'Content-Type':'text/event-stream'}}
      );
    }
    const message=exercise?{content:null,tool_calls:[call]}:{content:'可以先检查排序字段。'};
    return Response.json({choices:[{message}]});
  };
}

async function main(){
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined,headless:true});
  try{
    const p=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width:1440,height:900}});
    await p.route(/^https?:/,route=>route.abort());
    await p.addInitScript(mockProvider);
    p.setDefaultTimeout(8000);
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    const click=sel=>p.locator(sel).first().click();
    const ask=async(text,exercise,mode)=>{
      await p.evaluate(reply=>{window.reply=reply;window.requestBody=null;window.requestCount=0;},{exercise,mode});
      await p.fill('#dock #ai-input',text);
      await click('#ai-send-btn');
      if(mode==='pending'){
        await p.waitForFunction(()=>window.requestBody);
        await click('#ai-stop-btn');
      }
      await p.waitForSelector('#ai-send-btn:enabled');
      return p.evaluate(()=>window.requestBody);
    };
    const checkSaved=async titles=>{
      const {bank,ids}=await p.evaluate(()=>({
        bank:JSON.parse(localStorage.sql_studio_prelim_custom_exercises||'[]'),
        ids:JSON.parse(localStorage.sql_studio_prelim_progress||'{}').notebook||[]
      }));
      assert.deepEqual(bank.map(ex=>ex.title).sort(),[...titles].sort());
      assert.deepEqual(ids.sort(),bank.map(ex=>ex.id).sort());
      return bank;
    };
    const retry=async ex=>{
      await p.reload();
      await click('[data-go=bank]');
      await click('#stage-filters [data-stage=mistakes]');
      await p.locator('#exercise-grid .ex-card h3',{hasText:ex.title}).click();
      assert.equal(await p.getAttribute('#wb-toggle-mistake-btn','aria-pressed'),'true');
      if (ex.setupSql) {
        await p.waitForSelector('#wb-fixture-table tbody td');
        assert.equal(await p.textContent('#wb-table-tabs button'),'orders');
        assert.equal(await p.textContent('#wb-fixture-table tbody td'),'1');
        await click('[data-schema=fields]');
        assert.equal(await p.locator('#related [data-field]').count(),2);
        assert.ok(await p.isHidden('[data-schema=links]'));
      }
      const run=async sql=>{
        if(sql!==undefined)await p.fill('#wb-sql',sql);
        await click('#wb-run-btn');
        await p.waitForSelector('#wb-run-btn:enabled');
        return p.textContent('#wb-status-pill');
      };
      assert.equal(await run(ex.solution.replace(/;$/,'')+' LIMIT 0'),'结果有差异');
      assert.equal(await run(ex.solution),'验收通过');
      await p.keyboard.press('Escape');
      await click('#wb-help-btn');
      for(let i=1;i<ex.hints.length;i++)await click('#wb-next-hint-btn');
      await click('#wb-show-solution-btn');
      const answer=await p.textContent('#wb-answer-code');
      assert.match(answer,/\n[ \t]*FROM\b/i);
      assert.match(answer,/\n[ \t]*ORDER BY\b/i);
      await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
        value:{writeText:async text=>{window.copiedSql=text;}}
      }));
      await click('#wb-copy-answer-btn');
      assert.equal(await p.evaluate(()=>window.copiedSql),answer);
      await click('#wb-apply-answer-btn');
      assert.equal(await p.inputValue('#wb-sql'),answer);
      assert.equal(await run(),'验收通过');
      const stored=await p.evaluate(title=>JSON.parse(localStorage.sql_studio_prelim_custom_exercises)
        .find(item=>item.title===title).solution,ex.title);
      assert.equal(stored,ex.solution);
    };
    await p.goto(url);
    await click('[data-go=lab]');
    await p.waitForSelector('#lab-table-list .lab-table-item');
    const campus={
      title:'按学号列出姓名',requirement:'查询所有学生的姓名，按学号升序排列。',
      category:'排序',hints:['找出学号字段','使用 ORDER BY 指定学号'],
      tables:['student'],setupSql:'',solution:'SELECT stu_name FROM student ORDER BY stu_id;'
    };
    const save='把这道题加到错题本';
    const sql='SELECT stu_name FROM student;';
    await p.fill('#lab-sql',sql);
    await click('#lab-ask-ai-btn');
    assert.equal(await ask(save,campus),null,'No homework in this chat yet');
    await checkSaved([]);
    const first=await ask(campus.requirement+'这题我该怎么写？');
    assert.ok(!first.tools?.some(t=>t.function.name==='save_to_notebook'));
    await p.getByText('可以先检查排序字段。',{exact:true}).waitFor();
    for(const text of ['如果我说，加入错题本，会怎样？','/*\n加入错题本\n*/']){
      const reply=await ask(text,campus);
      assert.ok(!reply?.tools?.length,'A quoted or hypothetical command must not enable tools');
      await checkSaved([]);
    }
    const variant={...campus,title:'按学号倒序查询姓名',requirement:'查询所有学生的姓名，按学号降序排列。',
      solution:'SELECT stu_name FROM student ORDER BY stu_id DESC;'};
    const generated=await ask('再出一道类似题',variant,'variant');
    assert.deepEqual(generated?.tools?.map(t=>t.function.name),['create_exercise']);
    await p.getByRole('button',{name:'保存并练习'}).waitFor();
    await checkSaved([]);
    const call=await ask('把原题加入错题本',campus,'stream');
    assert.deepEqual(call?.tools?.map(t=>t.function.name),['save_to_notebook']);
    // The subject of this turn must be the homework even if both exercises occur in history.
    const context=call.messages.at(-1).content;
    assert.ok(context.includes(campus.requirement)&&context.includes(sql));
    assert.ok(!context.includes(variant.requirement));
    assert.match(context,/CREATE TABLE\s+["`]?student\b/i);
    await checkSaved([campus.title]);
    await ask(save,campus);
    await checkSaved([campus.title]);
    assert.equal(await p.inputValue('#lab-sql'),sql);
    await retry(campus);
    console.log('Consent boundaries, variant preview, original homework selection, idempotent save and offline retry OK');

    await p.reload();
    await click('[data-go=lab]');
    await p.setInputFiles('#lab-file-input',{name:'school.sql',mimeType:'text/plain',
      buffer:Buffer.from("CREATE TABLE orders(id INTEGER, total INTEGER);INSERT INTO orders VALUES(95273,65003);")});
    await p.waitForFunction(()=>document.querySelector('#lab-status-pill').textContent.includes('导入成功'));
    const orders={
      title:'按金额排序',requirement:'查询订单编号，按订单金额升序排列。',
      category:'排序',hints:['按 total 排序'],tables:[],
      setupSql:'CREATE TABLE orders(id INTEGER, total INTEGER);INSERT INTO orders VALUES(1,20),(2,10);',
      solution:'SELECT id FROM orders ORDER BY total;'
    };
    await p.fill('#lab-sql','SELECT id FROM orders;');
    await click('#lab-ask-ai-btn');
    const question=await ask(orders.requirement+'帮我梳理思路。');
    assert.match(question.messages.map(m=>m.content).join('\n'),/CREATE TABLE\s+["`]?orders\b/i);
    assert.doesNotMatch(JSON.stringify(question.messages),/95273|65003/);
    const denied=await ask('先不要加入错题本，帮我看看题目。',orders);
    assert.ok(!denied?.tools?.some(t=>t.function.name==='save_to_notebook'));
    await checkSaved([campus.title]);
    await ask(save,orders,'pending');
    await checkSaved([campus.title]);
    const invalid=await ask(save,{...orders,solution:'SELECT missing FROM orders;'});
    assert.ok(invalid.tools?.some(t=>t.function.name==='save_to_notebook'));
    assert.equal(await p.evaluate(()=>window.requestCount),2,'Expected one repair attempt');
    assert.match(JSON.stringify(invalid.messages),/missing/);
    await checkSaved([campus.title]);
    await ask(save,{...orders,setupSql:orders.setupSql.replaceAll('orders','invented'),
      solution:orders.solution.replace('orders','invented')});
    await checkSaved([campus.title]);
    const fallback=await ask(save,orders,'legacy');
    assert.ok(!fallback.tools);
    assert.equal(await p.evaluate(()=>window.requestCount),2);
    await checkSaved([campus.title,orders.title]);
    await click('#lab-run-btn');
    assert.equal(await p.textContent('#lab-output-box td'),'95273');
    const corrected={...orders,title:'按编号列出金额',requirement:'查询所有订单的金额，按编号升序排列。',
      hints:['按 id 排序'],solution:'SELECT total FROM orders ORDER BY id;'};
    await ask(corrected.requirement+'帮我梳理思路。');
    const repair=await ask(save,corrected,'repair');
    assert.equal(await p.evaluate(()=>window.requestCount),2);
    assert.match(JSON.stringify(repair.messages),/missing_before_repair/);
    const saved=await checkSaved([campus.title,orders.title,corrected.title]);
    assert.equal(saved.find(ex=>ex.title===corrected.title).solution,corrected.solution);
    await retry(orders);
    await retry(corrected);
    await click('#show-dock');
    const linked=await ask('请帮我保存这道题到错题本');
    assert.equal(linked,null,'Linked exercises can be saved locally');
    await checkSaved([campus.title,orders.title,corrected.title]);
    await ask('请再出一道类似题',variant,'variant');
    await p.getByRole('button',{name:'保存并练习'}).waitFor();
    assert.equal(await ask(save),null,'A generated draft should be reused locally');
    assert.equal(await p.getByRole('button',{name:'保存并练习'}).count(),0);
    await checkSaved([campus.title,orders.title,corrected.title,variant.title]);
    await ask(save);
    await checkSaved([campus.title,orders.title,corrected.title,variant.title]);
    assert.deepEqual(errors,[]);
    console.log('Cancellation, rejected and repaired solutions, tools fallback, private data isolation and custom-schema retry OK');
  }finally{
    await browser.close();
  }
}
main().catch(err=>{console.error(err.stack.slice(0,1100));process.exitCode=1;});
