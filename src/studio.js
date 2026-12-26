let practiceCompletion, exerciseTables=[];
const fixturePreviews = new WeakMap();
async function prepareExerciseCompletion(ex){
  practiceCompletion?.close();
  const tables=ex.tables.map(t=>({name:t.name,label:t.label,columnNotes:t.columnNotes,columns:fields(t)}));
  exerciseTables=tables;
  if(!ex.setupSql)return;
  // Read custom schemas with the same isolated SQLite worker used for grading.
  try{
    const {values}=await executeSql(ex.tables,`SELECT m.name,c.name,c.type,c.pk
      FROM sqlite_master AS m JOIN pragma_table_info(m.name) AS c
      WHERE m.type='table' AND m.name NOT GLOB 'sqlite_*' ORDER BY m.name,c.cid`,{setup:ex.setupSql});
    if(exerciseTables!==tables)return;
    const custom=new Map();
    for(const [name,column,type,pk] of values){
      if(!custom.has(name))custom.set(name,{name,columns:[]});
      custom.get(name).columns.push({name:column,type,pk:Boolean(pk)});
    }
    for(const t of custom.values())if(!tables.some(existing=>existing.name===t.name))tables.push(t);
    if(!ex.tables.length && custom.size && !fixturePreviews.has(ex)){
      const previews=tables.map(t=>({
        name:t.name,label:"模拟数据",fields:t.columns,columns:t.columns.map(c=>c.name),
        pk:t.columns.filter(c=>c.pk).map(c=>c.name).join("、") || "未指定"
      }));
      fixturePreviews.set(ex,previews);
      renderExerciseTables(ex);
    }
  }catch{
    // Invalid setup scripts are reported on Run. Keep keyword completion available.
  }
}

function compareExercise(ex,expected,actual){
  const cmp=Diagnostics.compareResults(expected,actual);
  // Exercise 08 does not specify the order within a group of equal averages.
  if(ex.code==="08" && cmp.orderOnlyIssue && expected.values.every((r,i)=>Number(r[2])===Number(actual.values[i][2]))){
    cmp.passed=true;
    cmp.diffCells={};
  }
  return cmp;
}

function describeTest(ex,n,sql,test,cmp){
  const edit=ex.cases[n], t=ex.tables.find(t=>t.name===edit.table);
  const row=t.values[edit.row];
  const display=v=>v===null?"空值":String(v);
  let event;
  if(edit.values)event=`${t.label}新增一条记录（${edit.values.map(display).join("、")}）`;
  else{
    const name=table=>CAMPUS_TABLES[table].values.find(r=>r[0]===row[0])?.[1];
    const subject=t.name==="score"?`${name("student")}的《${CAMPUS_TABLES.course.values.find(r=>r[0]===row[1])?.[1]}》`:
      t.name==="teaching"?`${row[0]} 的 ${row[1]} `:`${row[1]}的`;
    event=`${subject}${t.columnNotes?.[edit.column]||edit.column}从 ${display(row[t.columns.indexOf(edit.column)])} 改为 ${display(edit.value)}`;
  }
  const delta=cmp.expectedCount-cmp.actualCount;
  const difference=test.error?`查询报错了。${test.error}`:cmp.orderOnlyIssue?"行的顺序不对。":delta?
    `你的结果${delta>0?"少":"多"}了 ${Math.abs(delta)} 行。`:"返回的内容发生了偏差。";
  const demo=sql.replace(/\s/g,"").toLowerCase()===ex.demo.replace(/\s/g,"").toLowerCase();
  return {title:`原数据通过。补充验证中，${event}。`,tag:edit.name,difference,error:test.error,
    advice:`${difference}${demo?ex.insight:`请在结果对照里检查“${edit.name}”时的${ex.topic}逻辑。`}`};
}

// Align matching rows before marking an insertion, deletion or changed cell.
function alignedRows(expected,actual,cmp){
  const a=expected.values,b=actual.values;
  const pairs=[];
  if(a.length===b.length||!cmp.columnMatch){
    for(let i=0;i<Math.max(a.length,b.length);i++)pairs.push([i,i]);
    return pairs;
  }
  const keys=rows=>rows.map(r=>JSON.stringify(r.map(v=>v===null?null:String(v))));
  const x=keys(a),y=keys(b);
  const cost=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
  for(let i=a.length;i>=0;i--){
    for(let j=b.length;j>=0;j--){
      cost[i][j]=i===a.length?b.length-j:j===b.length?a.length-i:
        Math.min(cost[i+1][j]+1,cost[i][j+1]+1,cost[i+1][j+1]+Number(x[i]!==y[j]));
    }
  }
  cmp.diffCells={};cmp.extraRowIndexes=[];cmp.missingRowIndexes=[];
  for(let i=0,j=0;i<a.length||j<b.length;){
    if(i<a.length&&j<b.length&&cost[i][j]===cost[i+1][j+1]+Number(x[i]!==y[j])){
      if(x[i]!==y[j])cmp.diffCells[j]=a[i].flatMap((v,k)=>v===b[j][k]?[]:[k]);
      pairs.push([i++,j++]);
    }else if(i<a.length&&cost[i][j]===cost[i+1][j]+1){
      cmp.missingRowIndexes.push(i);pairs.push([i++,-1]);
    }else{
      cmp.extraRowIndexes.push(j);pairs.push([-1,j++]);
    }
  }
  return pairs;
}

// Keep quoted names, values and comments together, even when they contain SQL punctuation.
const sqlTokens=/'(?:''|[^'])*(?:'|$)|"(?:""|[^"])*(?:"|$)|`(?:``|[^`])*(?:`|$)|\[[^\]]*(?:\]|$)|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|[:@]?[\w$\u0080-\uFFFF]+|[^\s]/g;

function referenceSql(ex){
  const sql=ex.solution;
  if(!ex.isCustom || /[\r\n]/.test(sql.trim()))return sql;

  // Change only the gaps between tokens. SQLite can use the entire expression as a column name.
  const tokens=[...sql.matchAll(sqlTokens)];
  const outerClauses=[];
  let clause="", prev="", expressionDepth=0, start=0, result="";
  const line=(pos,extra=0)=>{
    result+=sql.slice(start,pos).trimEnd()+"\n"+"    ".repeat(outerClauses.length+extra);
    start=pos;
  };
  for(const [i,match] of tokens.entries()){
    const word=match[0].toUpperCase(), pos=match.index;
    if(expressionDepth){
      if(word==="(")expressionDepth++;
      if(word===")")expressionDepth--;
      prev=word;
      continue;
    }
    if(prev==="SELECT" && (word==="DISTINCT" || word==="ALL"))continue;
    if(word===")" && outerClauses.length){
      clause=outerClauses.pop();
      line(pos);
    }else if(/^(SELECT|FROM|WHERE|GROUP|HAVING|ORDER|LIMIT|UNION|INTERSECT|EXCEPT|WITH)$/.test(word)
      && !(word==="FROM" && prev==="DISTINCT")){
      if(i)line(pos);
      clause=word;
    }else if(/^(NATURAL|LEFT|RIGHT|FULL|INNER|CROSS|JOIN)$/.test(word) && clause!=="SELECT"){
      if(!/^(NATURAL|LEFT|RIGHT|FULL|INNER|CROSS|OUTER)$/.test(prev))line(pos);
      clause="JOIN";
    }else if(clause==="JOIN" && word==="ON"){
      line(pos,1);
    }else if(clause==="SELECT" && (prev==="," || prev==="SELECT")){
      line(pos,1);
    }
    if(word==="("){
      if(clause!=="SELECT" && /^(SELECT|WITH)$/i.test(tokens[i+1]?.[0])){
        outerClauses.push(clause);
        clause="";
      }else expressionDepth++;
    }
    prev=word;
  }
  return result+sql.slice(start);
}

// A trigger's BEGIN ... END is a single executable statement.
function currentStatement(sql,pos){
  let start=0,first=-1,last=-1,trigger=false,depth=0,head=[];
  const pieces=[];
  for(const m of sql.matchAll(sqlTokens)){
    const token=m[0], word=token.toUpperCase();
    if(token.startsWith("--")||token.startsWith("/*"))continue;
    if(word===";"&&!depth){
      if(first>=0)pieces.push({start,first,end:m.index+1});
      start=m.index+1;first=last=-1;head=[];trigger=false;
      continue;
    }
    if(first<0)first=m.index;
    last=m.index+token.length;
    if(head.length<3)head.push(word);
    if(/^CREATE (?:(?:TEMP|TEMPORARY) )?TRIGGER\b/.test(head.join(" ")))trigger=true;
    if(trigger && (word==="BEGIN"||word==="CASE"))depth++;
    if(trigger && word==="END" && depth)depth--;
  }
  if(first>=0)pieces.push({start,first,end:last});
  const piece=pieces.find(p=>pos>=p.first&&pos<=p.end) ||
    pieces.find(p=>p.end<pos&&!sql.slice(p.end,pos).includes("\n")&&/^(?:\s*|[ \t]*--.*)$/.test(sql.slice(p.end,pos))) ||
    pieces.find(p=>p.first>pos) || pieces.at(-1);
  return piece?sql.slice(piece.start,piece.end).trim():"";
}

// Keep the live DOM (including chart and copy handlers) out of localStorage.
const sessions=new WeakMap();
const lastRuns=new WeakMap();
let visibleQuery=null;
function rememberOutput(text){
  if(visibleQuery)lastRuns.set(visibleQuery,{text,node:$("lab-output-box").firstElementChild});
  markPreviousOutput();
}
function markPreviousOutput(){
  const last=lastRuns.get(visibleQuery);
  if(!last||!last.node)return;
  last.node.classList.toggle("previous-output",last.text!==$("lab-sql").value);
}
function stashQuery(){
  if(!visibleQuery)return;
  const el=$("lab-sql"), box=$("lab-output-box"), status=$("lab-status-pill");
  const session={text:status.textContent,kind:status.className,error:state.labLastError,
    range:[el.selectionStart,el.selectionEnd],top:el.scrollTop,left:el.scrollLeft,
    output:[...box.childNodes],scroll:one(".lab-main>.card:last-child").scrollTop,
    grids:[...box.querySelectorAll(".table-scroll")].map(g=>[g,g.scrollLeft,g.scrollTop])};
  sessions.set(visibleQuery,session);
}
function restoreQuery(tab){
  visibleQuery=tab;
  const saved=sessions.get(tab),el=$("lab-sql"),status=$("lab-status-pill");
  el.setSelectionRange(...(saved?.range||[0,0]));
  el.scrollTop=saved?.top||0;
  el.scrollLeft=saved?.left||0;
  updateLabLineNumbers();updateLabRunButtonLabel();
  state.labLastError=saved?.error||null;
  $("lab-output-box").replaceChildren(...(saved?.output||[]));
  if(!saved)$("lab-output-box").innerHTML=`<div class="ready-state">${ico("Table2",27)}<span>等待查询</span></div>`;
  status.textContent=saved?.text||"就绪";
  status.className=saved?.kind||"status-pill waiting";
  switchLabTab("output");
  if(saved)layoutResults();
  one(".lab-main>.card:last-child").scrollTop=saved?.scroll||0;
  for(const [grid,x,y] of saved?.grids||[]){grid.scrollLeft=x;grid.scrollTop=y;}
}
function newQuery(sql,name,source=state.labSource){
  saveTabs();
  tabsState.tabs.push({name,sql,source});
  openQuery(tabsState.tabs.length-1);
}
function tableActions(item,head,t){
  head.title="双击查看表数据，右键打开操作菜单";
  head.addEventListener("click",e=>{
    if(!e.target.closest("button") && e.detail===1)item.classList.toggle("unfold");
  });
  const more=document.createElement("button");
  more.className="mini table-more";
  more.innerHTML=ico("Ellipsis",15);
  more.title="表操作";
  more.setAttribute("aria-label",`${t.name} 表操作`);
  head.append(more);
  const menu=$("table-menu");
  function show(e){
    e.preventDefault();e.stopPropagation();
    menu.replaceChildren();
    for(const original of item.querySelectorAll(".lab-table-actions button")){
      const b=document.createElement("button");
      b.textContent=({select:"在新标签中查询",struct:"查看表结构","insert-name":"插入表名",drop:"删除表"})[original.dataset.act];
      b.onclick=()=>{menu.hidden=true;original.click()};
      menu.append(b);
    }
    menu.hidden=false;
    const rect=more.getBoundingClientRect();
    menu.style.left=Math.max(5,Math.min(innerWidth-menu.offsetWidth-5,e.clientX||rect.left))+"px";
    menu.style.top=Math.max(5,Math.min(innerHeight-menu.offsetHeight-5,e.clientY||rect.bottom))+"px";
  }
  more.onclick=show;
  item.oncontextmenu=show;
}
function locateError(sql,message,box){
  const err=message.match(/no such (column|table): (.+)/i);
  const name=err?.[2]?.split(".").pop()||message.match(/near "([^"]+)"/)?.[1];
  if(!name)return;
  const editor=$("lab-sql"), offset=editor.value.lastIndexOf(sql,editor.selectionStart);
  const start=sql.toLowerCase().indexOf(name.toLowerCase());
  if(offset<0||start<0)return;
  const at=offset+start, line=editor.value.slice(0,at).split("\n").length;
  const button=document.createElement("button");
  button.className="btn-xs";
  button.textContent=`定位第 ${line} 行 · ${name}`;
  button.onclick=()=>{
    if(editor.value.slice(at,at+name.length).toLowerCase()!==name.toLowerCase())return toast("SQL 已修改，请重新运行");
    editor.focus();editor.setSelectionRange(at,at+name.length);
    editor.scrollTop=Math.max(0,(line-3)*parseFloat(getComputedStyle(editor).lineHeight));
  };
  box.querySelector(".lab-err-actions").prepend(button);
  if(!err||name.length>80)return;
  const choices=state.labTables.flatMap(t=>err[1]==="table"?[t.name]:t.columns.map(c=>c.name));
  const distance=s=>{
    const row=Array.from({length:name.length+1},(_,i)=>i);
    for(let i=0;i<s.length;i++){
      let prev=row[0]++;
      for(let j=1;j<=name.length;j++){
        const next=row[j];
        row[j]=Math.min(row[j]+1,row[j-1]+1,prev+Number(s[i].toLowerCase()!==name[j-1].toLowerCase()));
        prev=next;
      }
    }
    return row.at(-1);
  };
  const nearest=choices.filter(c=>Math.abs(c.length-name.length)<=2).map(c=>[c,distance(c)]).sort((a,b)=>a[1]-b[1])[0];
  if(nearest && nearest[1]>0 && nearest[1]<=2)box.querySelector("h4").append(` 你想写的是 ${nearest[0]} 吗？`);
}
function drag(handle,move){
  handle.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=move;
    handle.onlostpointercapture=()=>handle.onpointermove=null;
  };
}
function enableColumnResize(table,group){
  const cols=[...table.tHead.rows[0].cells];
  for(const th of group?cols.slice(0,-1):cols){
    const handle=document.createElement("span");
    handle.className="column-handle";handle.title="拖动调整列宽";
    th.append(handle);
    drag(handle,e=>{
      if(group){
        const i=th.cellIndex, width=table.getBoundingClientRect().width;
        const left=th.getBoundingClientRect().left,right=cols[i+1].getBoundingClientRect().right;
        const split=Math.max(left+(i===0?95:48),Math.min(right-48,e.clientX));
        group.style.setProperty(`--col-${i}`,100*(split-left)/width+"%");
        group.style.setProperty(`--col-${i+1}`,100*(right-split)/width+"%");
        return;
      }
      if(!table.style.tableLayout){
        const widths=cols.map(c=>c.offsetWidth);
        cols.forEach((c,i)=>c.style.width=widths[i]+"px");
        table.style.tableLayout="fixed";
      }
      th.style.width=Math.max(60,e.clientX-th.getBoundingClientRect().left)+"px";
      table.style.width=cols.reduce((sum,c)=>sum+parseFloat(c.style.width),0)+"px";
    });
  }
}
const resultLayouts=new WeakMap();
function arrangeResult(wrap,layout,groups){
  if(groups===layout.groups)return;
  const {table,rows,header,offset}=layout;
  layout.groups=groups;
  wrap.classList.toggle("grouped",groups>1);
  if(groups===1){
    table.tBodies[0].replaceChildren(...rows);
    wrap.replaceChildren(table);
    return;
  }
  // Keep the SQL order in the DOM and balance the remainder across the first groups.
  const tables=[];
  let start=0;
  for(let i=0;i<groups;i++){
    const end=start+Math.ceil((rows.length-start)/(groups-i));
    const part=document.createElement("table");
    part.className="data-table";
    part.setAttribute("aria-label",`${layout.browse?"表数据":"查询结果"}第 ${offset+start+1} 至 ${offset+end} 行`);
    part.append(header.cloneNode(true));
    part.createTBody().append(...rows.slice(start,end));
    enableColumnResize(part,wrap);
    tables.push(part);
    start=end;
  }
  wrap.style.setProperty("--groups",groups);
  wrap.replaceChildren(...tables);
}
function layoutResultTable(wrap,width){
  const layout=resultLayouts.get(wrap);
  if(!width||!layout||wrap.hidden)return;
  const font=parseFloat(getComputedStyle(wrap.firstElementChild).fontSize);
  // Measure all rows together so the same field lines up across every group.
  if(layout.font!==font){
    arrangeResult(wrap,layout,1);
    const {table,header}=layout;
    table.classList.add("measure-result");
    const widths=[...table.tHead.rows[0].cells].map(th=>th.offsetWidth);
    table.classList.remove("measure-result");
    widths[0]+=font*Math.max(3.5,1+String(layout.offset+layout.rows.length).length*.6);
    const needed=widths.reduce((a,b)=>a+b,0);
    layout.font=font;
    layout.minWidth=Math.max(needed+font,(widths.length===1?16:22)*font);
    widths.forEach((w,i)=>{
      header.rows[0].cells[i].style.width=`var(--col-${i})`;
      wrap.style.setProperty(`--col-${i}`,100*w/needed+"%");
    });
  }
  const fit=Math.floor((width+12)/(layout.minWidth+12));
  const groups=width<520?1:Math.min(4,Math.floor(layout.rows.length/(layout.browse?5:3)),fit);
  const auto=$(layout.browse?"browse-columns":"result-columns").getAttribute("aria-pressed")==="true";
  wrap.classList.toggle("can-group",groups>1);
  arrangeResult(wrap,layout,auto&&groups>1?groups:1);
}
function layoutResults(){
  const browse=$("lab-browse-box");
  if($("lab-pane-browse").classList.contains("active")){
    layoutResultTable(browse,browse.clientWidth);
    return;
  }
  const box=$("lab-output-box"),width=box.clientWidth;
  if(!width)return;
  for(const wrap of box.querySelectorAll(".lab-res-block .table-scroll"))layoutResultTable(wrap,width);
}
function setupResultColumns(){
  for(const [id,key] of [["result-columns","resultColumns"],["browse-columns","browseColumns"]]){
    $("lab-status-pill").insertAdjacentHTML("beforebegin",iconBtn(id,"Columns2","自动分栏"));
    const button=$(id);
    function setAuto(on){
      button.setAttribute("aria-pressed",String(on));
      button.title=on?"切换为单表":"自动分栏";
      layoutResults();
    }
    setAuto(read(key,true));
    button.onclick=()=>{
      const on=button.getAttribute("aria-pressed")!=="true";
      store(key,on);
      setAuto(on);
    };
  }
  const observer=new ResizeObserver(()=>requestAnimationFrame(layoutResults));
  observer.observe($("lab-output-box"));
  observer.observe($("lab-browse-box"));
}
function prepareResultTable(table,{browse=false,offset=0}={}){
  const header=table.tHead,body=table.tBodies[0];
  if(browse?body.rows.length>=10:header.rows[0].cells.length<=2&&body.rows.length>=6){
    const rows=[...body.rows];
    rows.forEach((row,i)=>row.cells[0].dataset.row=offset+i+1);
    resultLayouts.set(table.parentElement,{table,rows,header:header.cloneNode(true),groups:1,browse,offset});
  }
  enableColumnResize(table);
}
function resetBrowseLayout(){
  const box=$("lab-browse-box");
  resultLayouts.delete(box);
  box.classList.remove("grouped","can-group");
  box.scrollTo(0,0);
}
function enhanceResults(box){
  one(".lab-main>.card:last-child").scrollTop=0;
  for(const table of box.querySelectorAll(".lab-res-block .data-table"))prepareResultTable(table);
  layoutResults();
}
function setSchemaMode(mode){
  one(".schema-card").dataset.mode=mode;
  all("[data-schema]").forEach(b=>b.classList.toggle("active",b.dataset.schema===mode));
  one(".er-details").open=mode==="links";
}
function refreshBookmark(){
  const marked=isInNotebook(state.currentExerciseId),btn=$("wb-toggle-mistake-btn");
  btn.innerHTML=ico(marked?"BookmarkCheck":"Bookmark",18);
  btn.title=marked?"取消收藏":"收藏题目";
  btn.setAttribute("aria-label",btn.title);
  btn.setAttribute("aria-pressed",String(marked));
}
function questionInfo(ex,idx){
  const lesson=ex.isCustom?null:lessons[idx];
  return {code:ex.isCustom?String(idx+1):ex.code,title:lesson?.[0]||ex.title,topic:lesson?.[1]||ex.category};
}
function paintPrompt(ex,idx){
  const {code,title,topic}=questionInfo(ex,idx);
  $("q-count").innerHTML=`${ico("ListOrdered",16)}第 ${esc(code)} 题`;
  $("q-topic").textContent=topic;
  $("q-level").className=`d${ex.difficulty}`;
  $("q-level").innerHTML=`<i aria-hidden="true"><b></b><b></b><b></b></i>${diffText(ex)}`;
  $("wb-title").textContent=title;
}
function paintTableLinks(tables){
  $("q-tables").replaceChildren(...tables.map(t=>{
    const btn=document.createElement("button");
    btn.innerHTML=ico("Table2",14)+esc(t.name);
    btn.title=`查看${t.label}`;
    btn.onclick=()=>{
      setSchemaMode("data");
      renderFixtureTable(t.name);
      one(".schema-card").scrollTop=0;
      $("wb-fixture-table").scrollTop=0;
    };
    return btn;
  }));
}
function renderPicker(){
  const term=$("q-search").value.trim().toLowerCase(),filter=$("q-filter").value;
  const pool=getAllExercises(),list=$("q-list");
  list.replaceChildren();
  pool.forEach((ex,idx)=>{
    const {code,title,topic}=questionInfo(ex,idx);
    const starred=isInNotebook(ex.id),passed=state.progress.exercises[ex.id]?.passed;
    if(filter==="star"&&!starred||filter==="done"&&!passed||filter==="todo"&&passed)return;
    if(!`${code} ${title} ${topic} ${ex.title} ${ex.category}`.toLowerCase().includes(term))return;
    const item=document.createElement("button");
    item.dataset.exercise=ex.id;
    if(ex.id===state.currentExerciseId)item.setAttribute("aria-current","true");
    item.innerHTML=`<b>${esc(code)}</b><span>${esc(title)}</span>
      <i aria-label="${starred?"已收藏":"未收藏"}">${starred?ico("BookmarkCheck",16):""}</i>
      <small>${esc(topic)}</small><i class="${passed?"done":""}" aria-label="${passed?"已通过":"待通过"}">${ico(passed?"Check":"ChevronRight",16)}</i>`;
    item.onclick=()=>{
      $("q-picker").close();
      if(ex.id!==state.currentExerciseId)loadExercise(ex.id);
    };
    list.append(item);
  });
  if(!list.childElementCount)list.textContent="没有匹配的题目";
}
function setupExerciseResize(){
  const layout=one(".workbench-layout"),left=one(".wb-left"),editor=$("wb-editor");
  const phone=matchMedia("(max-width:740px)");
  const sizes={width:42,height:54,mobile:325,...read("practiceLayout",{})};
  function bind(handle,horizontal){
    const pane=horizontal?editor:left;
    const axis=horizontal?"clientY":"clientX";
    const dimension=horizontal?"height":"width";
    function limits(){
      if(horizontal && phone.matches)return {key:"mobile",min:230,max:720,unit:1,initial:325};
      const available=horizontal?one(".wb-right").clientHeight-handle.offsetHeight:
        layout.clientWidth-2*parseFloat(getComputedStyle(layout).paddingLeft)-handle.offsetWidth;
      return horizontal?{key:"height",min:230,max:available-175,unit:available/100,initial:54}:
        {key:"width",min:315,max:available-380,unit:available/100,initial:42};
    }
    function apply(value,save=false){
      if(!handle.getClientRects().length)return;
      const {key,min,max,unit,initial}=limits();
      const px=Math.max(min,Math.min(max,value??(sizes[key]||initial)*unit));
      layout.style.setProperty(`--wb-${dimension}`,`${px}px`);
      handle.setAttribute("aria-valuemin",min);
      handle.setAttribute("aria-valuemax",Math.round(max));
      handle.setAttribute("aria-valuenow",Math.round(px));
      handle.setAttribute("aria-valuetext",`${Math.round(px)} 像素`);
      if(save){
        sizes[key]=px/unit;
        store("practiceLayout",sizes);
      }
    }
    let offset=0;
    handle.addEventListener("pointerdown",e=>{offset=e[axis]-pane.getBoundingClientRect()[dimension]});
    drag(handle,e=>apply(e[axis]-offset));
    handle.addEventListener("lostpointercapture",()=>apply(pane.getBoundingClientRect()[dimension],true));
    handle.ondblclick=()=>{
      const {key,initial}=limits();
      sizes[key]=initial;
      store("practiceLayout",sizes);
      apply();
    };
    handle.onkeydown=e=>{
      const keys=horizontal?["ArrowUp","ArrowDown"]:["ArrowLeft","ArrowRight"];
      if(!keys.includes(e.key))return;
      e.preventDefault();
      apply(pane.getBoundingClientRect()[dimension]+(e.key===keys[0]?-12:12),true);
    };
    let previousBounds;
    new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      // On phones the editor itself changes the page height during a drag.
      const bounds=phone.matches?`mobile:${width}`:`${width}:${height}`;
      if(bounds!==previousBounds)apply();
      previousBounds=bounds;
    }).observe(layout);
  }
  bind($("wb-width"),false);
  bind($("wb-height"),true);
}
function setupPrompt(){
  const question=one(".task-card");
  question.classList.add("problem");
  setupExerciseResize();
  one(".q-tabs").insertAdjacentHTML("beforeend",`<div id="step-nav">${iconBtn("prev-q","ChevronLeft","上一题")}${iconBtn("next-q","ChevronRight","下一题")}</div>`);
  $("q-full").insertAdjacentHTML("beforeend",ico("ChevronRight",14));
  $("q-full").onclick=()=>$("q-spec").showModal();
  $("q-count").onclick=()=>{
    $("q-search").value="";
    $("q-filter").value="all";
    renderPicker();
    $("q-picker").showModal();
    $("q-list").scrollTop=0;
  };
  $("q-search").oninput=renderPicker;
  $("q-filter").onchange=renderPicker;
  $("hint-title").insertAdjacentHTML("afterbegin",ico("Lightbulb",18));
  $("wb-ask-ai-btn").insertAdjacentHTML("afterbegin",ico("Bot",16));
  $("collapse-hints").innerHTML=ico("ChevronDown",17);
  $("collapse-hints").onclick=()=>{
    setHintsOpen(false);
    $("wb-help-btn").focus({preventScroll:true});
  };
  for(const dialog of all(".exercise-dialog")){
    for(const button of dialog.querySelectorAll("[data-dismiss]")){
      if(!button.textContent)button.innerHTML=ico("X");
      button.onclick=()=>dialog.close();
    }
    dialog.onclick=e=>{
      if(e.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    };
  }
}
// Both workspaces borrow the full assistant's composer and its per-thread drafts.
const dockViews=new Set();
const stackedDock=matchMedia("(max-width:1023px)");
const dockSelections=read("dockSelections",{});
// The first conversation's id also identifies older SQL tabs that predate multiple chats.
function labQueryFor(thread){
  if(thread.exerciseId || thread.mode!=="chat")return null;
  return tabsState.tabs.find(tab=>tab.aiThreadId===(thread.labQueryId||thread.id));
}
function labQueryLabel(query){
  return `${labSources[query.source||"campus"].name} · ${query.name}.sql`;
}
function isLabChat(thread){
  return state.view!=="workbench" && visibleQuery && labQueryFor(thread)===visibleQuery;
}
function matchesEditor(thread){
  return state.view==="lab" ? isLabChat(thread) : thread.exerciseId===state.currentExerciseId && thread.mode==="tutor";
}
function dockKey(){
  return state.view==="lab" ? `lab:${visibleQuery.aiThreadId}` : `exercise:${state.currentExerciseId}`;
}
function selectDockThread(thread){
  const key=dockKey();
  if(dockSelections[key]!==thread.id){
    dockSelections[key]=thread.id;
    store("dockSelections",dockSelections);
  }
  if(state.activeThreadId!==thread.id)switchAiThread(thread.id);
  else renderAssistantContext();
}
function createDockThread(){
  if(state.view==="lab"){
    const thread=startNewAiThread({title:labQueryLabel(visibleQuery),labQueryId:visibleQuery.aiThreadId,autoTitle:true});
    if(!visibleQuery.aiThreadId){
      visibleQuery.aiThreadId=thread.id;
      saveTabs();
    }
    return thread;
  }
  return startNewAiThread({exerciseId:state.currentExerciseId,mode:"tutor",autoTitle:true});
}
function resumeDockThread(thread){
  $("ai-history-modal").hidden=true;
  selectDockThread(thread);
  $("ai-input").focus({preventScroll:true});
}
function newDockThread(){
  resumeDockThread(createDockThread());
  setAiRuntimeStatus({phase:"idle"});
  toast("已新建会话");
}
function syncDock(editorOnly=false){
  const open=dockViews.has(state.view);
  document.body.classList.toggle("dock-off",!open);
  for(const btn of all('[aria-controls="dock"]')){
    btn.setAttribute("aria-expanded",String(open));
    btn.title=open?"收起 AI 助教":"展开 AI 助教";
    btn.setAttribute("aria-label",btn.title);
  }
  const chat=one(".ai-chat-card");
  const host=open?$("dock-body"):one(".ai-layout");
  if(chat.parentNode!==host)host.append(chat);
  if(!open)return;

  const selected=dockSelections[dockKey()];
  const previous=state.aiThreads.find(t=>t.id===selected && (!editorOnly || matchesEditor(t)));
  const active=getActiveThread();
  selectDockThread(previous || (matchesEditor(active) && active) || state.aiThreads.find(matchesEditor) || createDockThread());
}
function openDock(editorOnly=false){
  const opening=!dockViews.has(state.view);
  if(opening || (editorOnly && !matchesEditor(getActiveThread()))){
    dockViews.add(state.view);
    syncDock(editorOnly);
    if(opening && stackedDock.matches){
      const editor=one(".view.active .editor-card");
      editor.scrollIntoView({block:"start"});
    }
  }
  $("ai-input").focus({preventScroll:true});
}
function closeDock(){
  dockViews.delete(state.view);
  syncDock();
  const editor=$(state.view==="lab"?"lab-sql":"wb-sql");
  editor.focus({preventScroll:true});
  if(stackedDock.matches)editor.scrollIntoView({block:"nearest"});
}
function setupDock(){
  const main=one(".content-area");
  main.insertAdjacentHTML("beforeend",`<aside id="dock" aria-label="AI 助教">
    <div id="dock-width" role="separator" tabindex="0" aria-orientation="vertical" aria-label="调整助教宽度" title="拖动调整宽度，双击复位"></div>
    <div class="dock-bar">${ico("Bot",21)}<div><b>AI 助教</b><small id="dock-topic"></small></div>
      ${iconBtn("dock-new","Plus","新建会话")}${iconBtn("dock-history","History","历史对话")}${iconBtn("expand-ai","Maximize2","完整对话")}${iconBtn("close-ai","X","收起 AI 助教")}
    </div><div id="dock-body"></div></aside>`);
  $("focus-lab").insertAdjacentHTML("afterend",iconBtn("focus-ask-ai","Sparkles","展开 AI 助教"));
  for(const id of ["lab-ask-ai-btn","show-dock","focus-ask-ai"]){
    $(id).setAttribute("aria-controls","dock");
    $(id).onclick=()=>dockViews.has(state.view)?closeDock():openDock();
  }
  $("close-ai").onclick=closeDock;
  $("expand-ai").onclick=()=>switchView("assistant");
  $("dock-new").onclick=newDockThread;
  $("dock-history").onclick=openAiHistoryModal;
  $("dock").addEventListener("keydown",e=>{
    if(e.key!=="Escape" || e.defaultPrevented || e.isComposing)return;
    e.preventDefault();
    if(isAiStreaming)stopActiveAiGeneration();
    else closeDock();
  });
  const handle=$("dock-width");
  let width=read("dockWidth",null);
  function resize(value){
    const max=Math.max(310,Math.min(520,main.clientWidth-710));
    const size=Math.round(Math.min(max,Math.max(310,value??Math.min(410,main.clientWidth*.28))));
    main.style.setProperty("--dock-width",`${size}px`);
    handle.setAttribute("aria-valuemin",310);
    handle.setAttribute("aria-valuemax",max);
    handle.setAttribute("aria-valuenow",size);
    return size;
  }
  new ResizeObserver(()=>resize(width)).observe(main);
  drag(handle,e=>{width=resize(main.getBoundingClientRect().right-e.clientX)});
  handle.addEventListener("lostpointercapture",()=>store("dockWidth",width));
  handle.ondblclick=()=>{width=null;store("dockWidth",null);resize(null)};
  handle.onkeydown=e=>{
    if(!["ArrowLeft","ArrowRight"].includes(e.key))return;
    e.preventDefault();
    width=resize($("dock").offsetWidth+(e.key==="ArrowLeft"?16:-16));
    store("dockWidth",width);
  };
}
function setupWorkspace(){
  for(const el of all("#view-assistant [data-glyph]")){
    el.insertAdjacentHTML("afterbegin",ico(el.dataset.glyph,el.id==="ai-send-btn"?20:17));
  }
  $("ai-attach-btn").onclick=()=>$("ai-file-input").click();
  const bar=one(".topbar"),nav=one(".studio-links");
  nav.setAttribute("aria-label","主要功能");
  nav.querySelector('[data-go="notes"]').remove();
  $("go-home").after(nav);
  $("toggle-nav").onclick=()=>document.body.classList.toggle("nav-open");
  $("topbar-level-chip").insertAdjacentHTML("beforeend",avatar("0"));
  bar.append($("settings"));
  setupPrompt();
  const schema=one(".schema-card");
  schema.insertAdjacentHTML("afterbegin",`<div class="schema-switch">
    <button data-schema="data">${ico("Table2",16)}表数据</button>
    <button data-schema="fields">${ico("Database",16)}字段</button>
    <button data-schema="links">${ico("Network",16)}表关系</button></div>`);
  schema.append($("related"));
  all("[data-schema]").forEach(b=>b.onclick=()=>setSchemaMode(b.dataset.schema));
  one(".er-details summary").hidden=true;
  $("wb-reset-btn").innerHTML=ico("ListRestart");
  $("wb-reset-btn").setAttribute("aria-label","恢复初始代码");
  $("wb-run-btn").title="运行 SQL (Ctrl+Enter)";
  document.body.insertAdjacentHTML("beforeend",'<div id="table-menu" hidden></div>');
  $("lab-menu").prepend($("lab-export-db-btn"));
  $("lab-export-db-btn").textContent="备份数据库 .db";
  $("lab-run-btn").title="运行当前语句或选中内容 (Ctrl+Enter)";
  $("lab-run-btn").insertAdjacentHTML("afterend",`<details id="run-menu"><summary title="其他运行方式" aria-label="其他运行方式">${ico("ChevronDown",16)}</summary>
    <button id="run-all" title="Ctrl+Shift+Enter">${ico("Play",15)}运行全部</button></details>`);
  $("run-all").onclick=()=>{$("run-menu").open=false;runLabSql($("lab-sql").value)};
  const tools=one(".lab-main .editor-tools");
  tools.insertAdjacentHTML("afterbegin",iconBtn("font-down","Minus","缩小字号")+iconBtn("font-up","Plus","放大字号"));
  tools.insertAdjacentHTML("beforeend",iconBtn("focus-lab","Maximize2","专注模式"));
  setupDock();
  $("lab-snippets").insertAdjacentHTML("beforebegin",iconBtn("tree-toggle","PanelLeft","显示或收起数据库对象"));
  $("tree-toggle").onclick=()=>one(".lab-layout").classList.toggle("no-tree");
  function focusLab(on){
    document.body.classList.toggle("focus-lab",on);
    $("focus-lab").innerHTML=ico(on?"Minimize2":"Maximize2");
    $("focus-lab").title=on?"退出专注模式 (Esc)":"专注模式";
  }
  $("focus-lab").onclick=()=>focusLab(!document.body.classList.contains("focus-lab"));
  document.addEventListener("click",e=>{
    if(!e.target.closest("#run-menu"))$("run-menu").open=false;
    if(!e.target.closest("#table-menu"))$("table-menu").hidden=true;
  });
  document.addEventListener("keydown",e=>{
    if(e.key!=="Escape"||e.defaultPrevented)return;
    $("table-menu").hidden=true;
    $("run-menu").open=false;
    focusLab(false);
  });
  const lab=one(".lab-main"),card=lab.querySelector(".editor-card");
  card.insertAdjacentHTML("afterend",'<div id="splitter" role="separator" tabindex="0" aria-label="调整编辑器高度" title="拖动调整编辑器高度"></div>');
  const setSize=n=>{
    const size=Math.max(12,Math.min(22,n));
    lab.style.setProperty("--size",size+"px");
    store("size",size);
    layoutResults();
  };
  setupResultColumns();
  setSize(read("size",15));
  $("font-down").onclick=()=>setSize(read("size",15)-1);
  $("font-up").onclick=()=>setSize(read("size",15)+1);
  const resize=n=>{
    const pct=Math.max(25,Math.min(69,n));
    lab.style.setProperty("--editor-height",pct+"%");
    store("height",pct);
  };
  resize(read("height",43));
  drag($("splitter"),e=>resize(100*(e.clientY-card.getBoundingClientRect().top)/lab.clientHeight));
  $("splitter").onkeydown=e=>{
    if(["ArrowUp","ArrowDown"].includes(e.key)){
      e.preventDefault();resize(read("height",43)+(e.key==="ArrowUp"?-3:3));
    }
  };
  $("splitter").ondblclick=()=>resize(43);
}
