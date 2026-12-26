// Only a request in the current user message can authorize a notebook write.
// SQL, quoted examples, attachments and model responses never grant permission.
function tutorIntent(text, mode) {
  const plain = text.replace(/```[\s\S]*?(?:```|$)|\/\*[\s\S]*?(?:\*\/|$)|`[^`]*`|“[^”]*”|「[^」]*」|"[^"]*"|'[^']*'|^\s*>.*$|--[^\n]*/gm, "");
  const parts = plain.split(/[。！!，,；;\n]/).map(s => s.replace(/\s+/g, "")).filter(Boolean);
  const tail = /^(?:谢谢|谢谢你|(?:方便|留着|我想|我要)?(?:以后|下次|日后|之后)再?复习(?:一下)?)$/;
  const command = tail.test(parts.at(-1)) ? parts.at(-2) : parts.at(-1);
  const deny = /(?:不想|不要|不用|无需|不必|先不|别|禁止|取消|暂缓|不需要|不允许|不希望|不能).{0,20}(?:保存|收藏|加|错题本|收录|存|放|记|操作)|(?:如果我|假如|比如|举例|模拟|假设|我说|指令|命令|这句话)/;
  const request = command?.replace(/^(?:请|麻烦|顺便|直接|现在|再|也|我想|我要|帮我|给我|可以帮我|能不能帮我|能帮我|把|将){1,6}/, "")
    .replace(/(?:吧|一下|谢谢|可以吗|好吗|吗)?[？?]?$/, "");
  const target = /^(?:(?:刚才|之前|上面|当前|刚刚)的?)?(?:这|那)?(?:一?道|个|份)?(?:原题|题目?|作业题?|本题|问题|它)?(?:也|直接|帮我|给我)?/;
  const save = /^(?:加|添加|保存|存|放|记|收录|收藏)(?:入|进|到|至|在|入到|进到|一下)?(?:我的)?错题本(?:里面|里|中)?$/;
  if (request && !deny.test(plain) && (!/[?？吗]/.test(command) || /帮我|给我|请/.test(command))) {
    const verbFirst = request.replace(/^(添加|保存|收藏|收录)(?:这道题|这题|原题|本题|这道作业题)/, "$1");
    if (save.test(verbFirst.replace(target, ""))) return "notebook";
  }
  if (mode === "generate" || (/(?:出|生成|设计|编|来)(?:一|个|道|份|[0-9]|类似|同类|相似|新|两).{0,28}(?:题|练习)|(?:出|生成)题/.test(plain) && !/(?:别|不要|不用|先不|不想).{0,8}(?:出|生成)/.test(plain))) return "generate";
  return "";
}

function homeworkText(text) {
  const prompt = text.replace(/\n\[附件：.*\]$/, "").replace(/```[\s\S]*?(?:```|$)/g, "")
    .split(/(?<=[。！？\n，,；;])/).filter(s => !s.includes("错题本")).join("")
    .replace(/(?:这(?:道)?题)?(?:我该怎么写|怎么写|帮我梳理思路|请给我提示|帮我看看)[。?？!！]*$/, "").trim();
  if (prompt.length < 4 || /^(?:select\b|with\b|--|\/\*|我改|为什么|帮我检查当前|解释这段|请检查这段|请用简单的话|请在保持查询|根据表结构，帮我梳理|我这样|这样写|继续|还是报错|帮我看看|那这里|你说的|这里为啥|(?:方便|留着|我想|我要)?(?:以后|下次|日后)再?复习)/i.test(prompt)) return "";
  if (/(?:查[询找出看]|检索|列出|统计|筛选|显示|找出|求出|输出|获取|返回|选出|打印|计算|哪些|各班|所有|学号|姓名|成绩|订单|作业[：:]|题目[：:]|题干[：:]|\bfind\b|\blist\b)/i.test(prompt)) return prompt;
  return prompt.length >= 14 && !/(?:报错|没看懂|为什么|思路|怎么理解|改对|帮我看看|再解释|详细点)/.test(prompt) ? prompt : "";
}

function tutorSubject(thread, text, task) {
  if (!task) return {};
  const current = task === "notebook" ? homeworkText(text) : "";
  if (current) return { question: current };
  const original = /原题|原来那道|作业题/.test(text);
  for (const m of [...thread.messages].reverse()) {
    if (m.meta === "系统提示") break;
    if (!original && m.role === "assistant" && (m.exerciseId || m.practice)) {
      const saved = getAllExercises().find(e => e.id === m.exerciseId);
      if (saved || m.practice) return { saved, draft: m.practice, question: (saved || m.practice).requirement };
    }
    if (m.role !== "user" || m.task === "generate") continue;
    const question = homeworkText(m.text);
    if (question) return { question, source: m.source, signature: m.schemaSignature };
  }
  return {};
}

const tutorLastSql = new WeakMap();
function prepareTutorRequest(thread, text) {
  const linked = getThreadExercise(thread);
  const exercise = linked && $("ai-include-exercise").checked ? linked : null;
  const sql = exerciseChatSql(exercise);
  const rec = exercise && getExProgress(exercise.id);
  let lastRun = rec?.lastRun;
  if (lastRun && rec.history.at(-1)?.sql?.trim() !== sql.trim()) {
    lastRun = { ...lastRun, statusText: `修改前：${lastRun.statusText}。当前代码尚未运行` };
  }
  const attachments = state.aiAttachments.map(a => ({...a}));
  const lab = isLabChat(thread);
  if (lab && $("ai-include-lab").checked) attachments.unshift(labContextAttachment());
  const context = attachments.find(a => a.labSource);
  const task = tutorIntent(text, state.aiMode);
  const subject = tutorSubject(thread, text, task);
  const history = thread.messages.filter(m => !m.pending && m.meta !== "系统提示" && m.meta !== "接口调用异常")
    .slice(-6).map(m => ({role:m.role, content:m.text}));
  const guidance = $("ai-guidance").hidden ? undefined : $("ai-guidance").value;
  const params = {
    task, exercise, sql, lastRun, capabilityMode: state.aiMode, model: $("ai-model-select").value || undefined,
    guidance,
    attachments, history, userPrompt: text, labContext: Boolean(context), labSource: context?.labSource,
    excludeExerciseContext: Boolean(linked && !exercise),
    sourceQuestion: subject.question || ""
  };
  const source = context?.labSource;
  const schema = context?.schema;
  return { params, subject, linked, lab, source, schema, signature: schema && schemaSignature(schema),
    editor: lab ? $("lab-sql").value : sql };
}

function schemaSignature(schema) {
  return JSON.stringify(schema.map(t => [t.name,t.columns.map(c => [c.name,c.type])]));
}

function requiredField(value, label, max) {
  if (typeof value !== "string" || !value.trim()) throw Error(`缺少${label}`);
  if (value.length > max) throw Error(`${label}过长，请精简`);
  return value.trim();
}

// Model fields like id, expected, passed, xp and checked are never trusted.
async function validateTutorExercise(raw, plan = {}) {
  const title = requiredField(raw.title, "题名", 80);
  const requirement = requiredField(raw.requirement, "完整题干", 3000);
  const solution = requiredField(raw.solution, "参考查询", 8000);
  const setupSql = raw.setupSql ? requiredField(raw.setupSql, "建表与模拟数据", 32000) : "";
  const tables = Array.isArray(raw.tables) ? [...new Set(raw.tables)] : [];
  if (tables.some(n => typeof n !== "string" || !Object.hasOwn(CAMPUS_TABLES, n))) {
    throw Error("内置表名不存在。自定义库请用 setupSql 重建表并将 tables 设为空数组");
  }
  if (Boolean(tables.length) === Boolean(setupSql)) throw Error("请提供内置表名或独立建表脚本，二选一");
  if (plan.source === "mine" && !setupSql) throw Error("请按我的库的结构重建练习，补充 setupSql 和模拟数据");
  if (plan.schema && tables.some(n => !plan.schema.some(t => t.name === n))) throw Error("引用了当前库中不存在的表");
  if (setupSql) {
    if (!/\bINSERT\s+INTO\b/i.test(setupSql)) throw Error("请为自定义表添加模拟数据");
    const structure = await executeSql([], `SELECT m.name,c.name,c.type FROM sqlite_master m, pragma_table_info(m.name) c
      WHERE m.type='table' AND m.name NOT GLOB 'sqlite_*' ORDER BY m.name,c.cid`, {setup:setupSql});
    if (!structure.values.length) throw Error("没有创建练习表");
    if (plan.schema) {
      for (const [name, column] of structure.values) {
        const table = plan.schema.find(t => t.name.toLowerCase() === name.toLowerCase());
        if (!table?.columns.some(c => c.name.toLowerCase() === column.toLowerCase())) {
          throw Error(`请对照当前表结构，无法找到 ${name}.${column}`);
        }
      }
    }
  }
  const hints = Array.isArray(raw.hints) ? raw.hints.filter(h => typeof h === "string" && h.trim()).slice(0,3).map(h => h.slice(0,500)) : [];
  const category = typeof raw.category === "string" ? raw.category.trim().slice(0,40) : "";
  const ex = hydrateCustomExercise({title, requirement, solution, category, setupSql, tables, hints,
    difficulty: raw.difficulty, subtitle: setupSql ? "作业复习 · 模拟数据" : "AI 练习 · 内置库"});
  ex.expected = await executeSql(ex.tables, solution, {setup:setupSql});
  if (!ex.expected.values.length && (setupSql || plan.params?.task === "generate")) {
    throw Error("参考查询没有返回记录，请调整模拟数据或核对筛选条件");
  }
  if (!/\bFROM\b/i.test(solution)) throw Error("参考查询需要用到题目中的表");
  ex.checked = true;
  return ex;
}

function portableExercise(ex) {
  return {...ex, tables: ex.tableNames, expected: ex.checked ? null : ex.expected};
}

// Update both local stores before publishing the new exercise to the page.
function storeTutorExercise(ex, notebook) {
  const existing = getAllExercises().find(e => e.id === ex.id || (ex.reviewKey && e.reviewKey === ex.reviewKey));
  const item = existing || ex;
  const addNote = notebook && !isInNotebook(item.id);
  const notes = addNote ? [...state.progress.notebook, item.id] : state.progress.notebook;
  const changes = {};
  if (!existing) changes[CUSTOM_BANK_KEY] = [...state.customExercises, item].map(portableExercise);
  if (addNote) changes[PROGRESS_KEY] = {...state.progress, notebook:notes};
  try {
    saveBankChanges(changes);
  } catch (_) {
    throw Error("浏览器无法写入本地记录，请检查可用空间和存储权限");
  }
  if (!existing) state.customExercises.push(item);
  state.progress.notebook = notes;
  if (state.customExercises.length >= 3) unlockAchievement("custom_author");
  if (notes.length >= 3) unlockAchievement("notebook_keeper");
  syncExerciseSelects();
  updateGlobalBadges();
  refreshBookmark();
  if (state.view === "dashboard") renderDashboard();
  if (state.view === "report") renderReport();
  return {item, addNote};
}

async function sendTutorRequest(plan, thread, msg, callbacks) {
  const {params, subject, linked, source, schema, lab} = plan;
  const notebook = params.task === "notebook";
  const local = message => ({message, local:true, connected:false});
  const ensureActive = () => {
    if (callbacks.signal.aborted || !state.aiThreads.includes(thread) || !thread.messages.includes(msg)) {
      throw new DOMException("已取消", "AbortError");
    }
  };
  function progress(label) {
    msg.lattice.label = label;
    if (activePendingRefs?.msg === msg) activePendingRefs.latticeInst?.update({status:"working",label});
  }
  function save(ex, result = {}) {
    ensureActive();
    try {
      const {item, addNote} = storeTutorExercise(ex, true);
      msg.exerciseId = item.id;
      const original = subject.draft && thread.messages.find(m => m.practice === subject.draft);
      if (original) {
        original.exerciseId = item.id;
        delete original.practice;
      }
      const status = addNote ? "已加入错题本" : "已在错题本中";
      if (addNote) toast(status, "reward");
      const note = item.setupSql ? "重练使用模拟数据。" : item.expected?.values.length === 0 ? "参考结果为 0 行，请核对筛选条件。" : "";
      return {...result, local:!result.connected, message: `《${item.title}》${status}。${note}`};
    } catch (error) {
      return {...result, message:`未能加入错题本。${error.message}。`};
    }
  }
  ensureActive();
  tutorLastSql.set(thread, plan.editor);
  if (!params.task) return AIService.sendRequest(params, callbacks);
  const key = notebook && subject.question && schema ? `${subject.question.trim()}\n${plan.signature}` : "";
  if (notebook) {
    if (subject.saved) return save(subject.saved);
    if (subject.draft) {
      try { return save(await validateTutorExercise(subject.draft)); }
      catch (error) {
        ensureActive();
        return local(`练习试跑失败，未保存。${error.message}`);
      }
    }
    if (linked) return save(linked);
    if (lab && !source) return local("请勾选附带当前 SQL 和表结构，再让我把这道题加入错题本。");
    if ((subject.source && source !== subject.source) || (subject.signature && subject.signature !== plan.signature)) {
      return local("当前库表与提问时不同。请切回原库，或在当前库重新贴上作业题干并要求保存。");
    }
    if (schema && !schema.length) return local("当前库里还没有表。请先导入作业库，再让我保存这道题。");
    if (!subject.question && !params.attachments.some(a => !a.labSource)) {
      return local("请把作业原题粘贴过来，连同“加入错题本”一起发送，我会按原题和表结构整理练习。");
    }
    const known = key && state.customExercises.find(ex => ex.reviewKey === key);
    if (known) return save(known);
    if (!AIService.isConnected()) return local("保存新作业需要模型生成可重练的题目。请先配置模型，再发送“把这道题加到错题本”。本次未保存。");
  }
  progress(notebook ? "正在整理原题和表结构" : "正在生成练习");
  let result = await AIService.sendRequest(params, callbacks);
  for (let attempt = 0; attempt < 2; attempt++) {
    ensureActive();
    if (!result.exercise) {
      if (notebook && !result.exerciseError) result.message = `本次未加入错题本。\n\n${result.message}`;
      return result;
    }
    progress("正在独立试跑建表和参考查询");
    let ex;
    try {
      ex = await validateTutorExercise(result.exercise, plan);
    } catch (error) {
      ensureActive();
      const reason = error.message.slice(0, 240);
      if (attempt) return {...result, message:`修正后仍未通过试跑，本次未保存。${reason}`};
      progress("试跑未通过，正在修正练习");
      const repair = {exercise:result.exercise, error:reason};
      result = await AIService.sendRequest({...params,repair}, callbacks);
      continue;
    }
    ensureActive();
    if (notebook) {
      ex.reviewKey = key;
      ex.originalQuestion = subject.question || "";
      return save(ex, result);
    }
    msg.practice = portableExercise(ex);
    return {...result, message:`**${ex.title}**\n\n${ex.requirement}`};
  }
}

function tutorButton(parent, label, icon, action) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "plain";
  btn.innerHTML = ico(icon, 15) + escapeHtml(label);
  btn.onclick = action;
  parent.append(btn);
  return btn;
}

function addTutorPrompt(text, send = false) {
  const input = $("ai-input");
  const draft = input.value.trimEnd();
  input.value = draft ? `${draft}\n${text}` : text;
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
  if (!draft && send && !isAiStreaming) $("ai-form").requestSubmit();
}

function decorateTutorReply(div, body, msg, thread, latest) {
  enhanceReplyCode(body);
  if (msg.lattice?.status === "error" || msg.lattice?.stopped) return;
  if (body.textContent.length > 420 && body.children.length > 1 && !msg.practice) {
    const details = document.createElement("details");
    details.className = "tutor-details";
    details.innerHTML = "<summary>展开详解</summary>";
    details.ontoggle = () => { details.firstChild.textContent = details.open ? "收起详解" : "展开详解"; };
    const first = body.firstElementChild;
    const keep = first.matches("h1,h2,h3,h4") ? 2 : 1;
    details.append(...Array.from(body.children).slice(keep));
    if (details.childElementCount > 1) body.append(details);
  }
  const saved = getAllExercises().find(ex => ex.id === msg.exerciseId);
  const draft = msg.practice || (!saved && extractGeneratedExercise(msg.text));
  const actions = document.createElement("div");
  actions.className = "tutor-actions";
  const practice = id => { loadExercise(id); switchView("workbench"); };
  if (saved || draft?.title) {
    if (saved?.checked || msg.practice) {
      const status = document.createElement("small");
      status.className = "tutor-verified";
      status.innerHTML = ico("CheckCheck", 15) + "参考查询已试跑";
      div.append(status);
    }
    if (saved) {
      tutorButton(actions, "去重练", "Play", () => practice(saved.id));
      if (isInNotebook(saved.id)) tutorButton(actions, "查看错题本", "BookmarkCheck", () => dashboard("notes"));
    }
    const store = async notebook => {
      if (isAiStreaming) return;
      const buttons = actions.querySelectorAll("button");
      buttons.forEach(b => b.disabled = true);
      try {
        const ex = saved || await validateTutorExercise(draft);
        if (!thread.messages.includes(msg) || getActiveThread() !== thread) return;
        const {item} = storeTutorExercise(ex, notebook);
        msg.exerciseId = item.id;
        delete msg.practice;
        saveAiThreads();
        renderChatMessages();
        toast(notebook ? "已加入错题本" : "已存入自建题库", "reward");
        if (!notebook) practice(item.id);
      } catch (err) {
        toast(`本次未保存。${err.message}`);
      } finally {
        buttons.forEach(b => b.disabled = false);
      }
    };
    if (!saved) tutorButton(actions, msg.practice ? "保存并练习" : "试跑并保存", "Play", () => store(false));
    if (!saved || !isInNotebook(saved.id)) tutorButton(actions, "加入错题本", "Bookmark", () => store(true));
  } else if (latest && AIService.isConnected() && !isAiStreaming && !msg.noActions) {
    const lab = isLabChat(thread), linked = getThreadExercise(thread);
    if (lab || linked) {
      const changed = tutorButton(actions, "检查修改", "ScanSearch", () => addTutorPrompt("我改了 SQL，帮我看看现在改对了吗？"));
      changed.id = "tutor-check-change";
      changed.hidden = !tutorSqlChanged(thread);
      if (linked || tutorSubject(thread, "", "notebook").question) {
        if (!linked || !isInNotebook(linked.id)) tutorButton(actions, "加入错题本", "Bookmark", () => addTutorPrompt("把这道题加到错题本", true));
        tutorButton(actions, "再练一题", "Sparkles", () => addTutorPrompt("围绕这道题的考点，再出一道同类型的练习题。"));
      }
    }
  }
  if (actions.childElementCount) div.append(actions);
}

function tutorSqlChanged(thread) {
  const sql = isLabChat(thread) ? $("lab-sql").value : exerciseChatSql(getThreadExercise(thread));
  return Boolean(sql.trim() && tutorLastSql.has(thread) && tutorLastSql.get(thread) !== sql);
}

function targetWeakness() {
  const [most] = Object.entries(state.progress.pitfalls).sort((a,b) => b[1]-a[1]);
  if (!most) return;
  const [tag,count] = most;
  const topics = new Map();
  for (const ex of getAllExercises()) {
    const attempts = state.progress.exercises[ex.id]?.history.filter(run => run.pitfall === tag).length;
    if (attempts) topics.set(ex.category, (topics.get(ex.category) || 0) + attempts);
  }
  const topic = [...topics].sort((a,b) => b[1]-a[1])[0]?.[0];
  startNewAiThread({mode:"generate",title:`专项练习 · ${tag}`});
  switchView("assistant");
  addTutorPrompt(`我在练习中遇到过 ${count} 次“${tag}”${topic ? `，主要集中在“${topic}”` : ""}。请用内置校园库出一道针对性练习，准备能体现这个易错点的测试数据和逐步提示。`);
}

async function previewTutorContext() {
  const thread = getActiveThread();
  const plan = prepareTutorRequest(thread, $("ai-input").value.trim());
  const {params,subject,linked} = plan;
  const preview = $("ai-preview-content");
  $("ai-preview-model").textContent = AIService.isConnected() ? `当前模型 · ${params.model || "默认模型"}` : "离线模式 · 当前不会发送";
  preview.textContent = "正在整理…";
  $("ai-preview").showModal();
  if (params.task === "notebook" && (subject.saved || subject.draft || linked)) {
    preview.textContent = "已有可重练的题目，本次只在本地收藏。";
    return;
  }
  const messages = await AIService.previewMessages(params);
  const images = params.attachments.filter(a => a.kind === "image");
  const parts = messages.map(({role,content},i) => {
    const label = i === messages.length-1 ? "本次提问" : role === "user" ? "我" : "助教";
    return `【${label}】\n${Array.isArray(content) ? content[0].text : content}`;
  });
  if (images.length) parts.push(`【图片原件】\n${images.map(a => a.name).join("\n")}`);
  if (params.task) parts.push("如试跑失败，将附上生成的练习和试跑错误，请模型修正一次。");
  preview.textContent = parts.join("\n\n");
}

function setupTutor() {
  $("ai-guidance").onchange = event => {
    getActiveThread().guidance = event.target.value;
    saveAiThreads();
  };
  $("ai-preview-btn").onclick = previewTutorContext;
  $("ai-weakness").onclick = targetWeakness;
  $("ai-weakness").insertAdjacentHTML("afterbegin",ico("Sparkles",15));
  for (const id of ["lab-sql","wb-sql"]) {
    $(id).addEventListener("input", () => {
      const btn = $("tutor-check-change");
      if (btn) btn.hidden = !tutorSqlChanged(getActiveThread());
    });
  }
}
