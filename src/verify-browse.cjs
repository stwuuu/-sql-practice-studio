const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const url=require('node:url').pathToFileURL(path.join(__dirname,'../index.html')).href;

const fields=['stu_id','stu_name','stu_sex','stu_age','stu_major','stu_college'];
const students=Array.from({length:28},(_,i)=>[
  String(202305010001+i),`周同${String(i+1).padStart(2,'0')}`,i%2?'女':'男',
  i%5?String(18+i%4):'NULL',i%2?'物联网':'软工',i%2?'信息学院':'信工学院'
]);
const sql=`CREATE TABLE student(stu_id TEXT PRIMARY KEY,stu_name TEXT,stu_sex TEXT,stu_age INTEGER,stu_major TEXT,stu_college TEXT);
  INSERT INTO student VALUES ${students.map(row=>'('+row.map(v=>v==='NULL'?v:`'${v}'`).join(',')+')').join(',')};
  CREATE TABLE report(id INTEGER PRIMARY KEY, score INTEGER);
  INSERT INTO report VALUES ${Array.from({length:60},(_,i)=>`(${i+1},${i+40})`).join(',')};
  CREATE TABLE article AS SELECT id, printf('%0120d',id) AS description FROM report;`;

async function main(){
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined,headless:true});
  try{
    const desktop={width:1920,height:1000};
    const p=await browser.newPage({viewport:desktop,offline:true,serviceWorkers:'block'});
    await p.route(/^https?:/,route=>route.abort());
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',error=>errors.push(error.message));
    const box=p.locator('#lab-browse-box');
    const tables=box.locator('table');
    const rows=()=>box.locator('tbody tr').evaluateAll(rs=>rs.map(r=>Array.from(r.cells,c=>c.textContent.trim())));
    const open=async name=>{
      await p.locator('.lab-table-head').filter({has:p.getByText(name,{exact:true})}).dblclick();
      await p.waitForFunction(t=>document.querySelector('#lab-pane-browse.active') &&
        document.querySelector('#lab-browse-name').textContent===t,name);
    };
    const measure=()=>box.evaluate(el=>{
      const bounds=el.getBoundingClientRect();
      const bottom=Math.min(innerHeight,bounds.bottom,el.closest('.lab-main').getBoundingClientRect().bottom);
      const header=el.querySelector('thead th').getBoundingClientRect();
      const fullRows=[...el.querySelectorAll('tbody tr')].filter(r=>{
        const rect=r.getBoundingClientRect();
        return rect.top>=header.bottom-1 && rect.bottom<=bottom+1;
      }).length;
      return {height:Math.round(bottom-bounds.top),fullRows};
    });
    const split=async()=>{
      await p.waitForFunction(()=>document.querySelectorAll('#lab-browse-box table').length>=2);
      const groups=await tables.evaluateAll(ts=>ts.map(t=>{
        const {top,left,right}=t.getBoundingClientRect();
        return {top,left,right,count:t.tBodies[0].rows.length,labels:Array.from(t.tHead.rows[0].cells,c=>c.textContent.trim())};
      }));
      for(const [i,g] of groups.entries()){
        assert.deepEqual(g.labels,fields);
        assert.ok(Math.abs(g.top-groups[0].top)<2);
        if(i)assert.ok(g.left>=groups[i-1].right-1);
      }
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Wide layout must fit the data panel');
      assert.ok(await box.evaluate(el=>[...el.querySelectorAll('th,td')].every(c=>c.scrollWidth<=c.clientWidth+1)),
        'Grouped headers and values should fit without truncation');
      assert.deepEqual(await rows(),students);
      assert.equal(await box.locator('td.null-cell').count(),6);
      return groups.map(g=>g.count);
    };
    await p.goto(url);
    await p.click('[data-go=lab]');
    await p.waitForSelector('.lab-table-item');
    await p.setInputFiles('#lab-file-input',{name:'school.sql',mimeType:'text/plain',buffer:Buffer.from(sql)});
    await p.waitForFunction(()=>document.querySelector('#lab-status-pill').textContent.includes('导入成功'));
    await open('student');
    const toggle=p.locator('#browse-columns');
    if(await toggle.isVisible()){
      console.log('Student rows by group',await split());
      await toggle.click();
    }
    assert.equal(await tables.count(),1);
    const before=await measure();
    const grip=await p.locator('#splitter').boundingBox();
    const x=grip.x+grip.width/2,y=grip.y+grip.height/2;
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x,y-130,{steps:8});
    await p.mouse.up();
    const after=await measure();
    console.log('Browse viewport before and after drag',before,after);
    assert.ok(after.height>=before.height+100 && after.fullRows>before.fullRows,
      'Dragging the splitter up must enlarge the visible table and reveal additional complete records');
    await toggle.click();
    await split();
    assert.equal((await measure()).fullRows,28);
    await p.setViewportSize({width:1707,height:954});
    await split();
    assert.equal((await measure()).fullRows,28);
    await p.setViewportSize({width:390,height:844});
    await p.waitForFunction(()=>document.querySelectorAll('#lab-browse-box table').length===1);
    assert.deepEqual(await rows(),students);
    await p.setViewportSize(desktop);
    await split();
    await p.fill('#lab-browse-search','物联网');
    await p.waitForFunction(()=>document.querySelector('#lab-browse-range').textContent.includes('1-14'));
    assert.deepEqual(await rows(),students.filter(r=>r[4]==='物联网'));
    await p.fill('#lab-browse-search','周同08');
    await p.waitForFunction(()=>document.querySelector('#lab-browse-range').textContent.includes('1-1'));
    assert.deepEqual(await rows(),[students[7]]);
    assert.equal(await tables.count(),1);
    assert.ok(await toggle.isHidden());
    await p.click('#lab-browse-search-clear');
    await split();
    await open('report');
    const reportRows=Array.from({length:60},(_,i)=>[String(i+1),String(i+40)]);
    assert.deepEqual(await rows(),reportRows.slice(0,50));
    await p.click('#lab-browse-next');
    await p.waitForFunction(()=>document.querySelector('#lab-browse-range').textContent.includes('51-60'));
    assert.deepEqual(await rows(),reportRows.slice(50));
    assert.deepEqual(await box.locator('td:first-child').evaluateAll(cells=>cells.map(c=>Number(c.dataset.row))),
      Array.from({length:10},(_,i)=>51+i));
    assert.ok(await p.isDisabled('#lab-browse-next'));
    await p.click('#lab-browse-prev');
    assert.deepEqual(await rows(),reportRows.slice(0,50));
    await open('article');
    assert.equal(await tables.count(),1);
    assert.ok(await toggle.isHidden());
    assert.deepEqual(errors,[]);
    console.log('Table browsing drag, columns, single table, narrow viewport, search and pagination OK');
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error.stack.slice(0,900));process.exitCode=1});
