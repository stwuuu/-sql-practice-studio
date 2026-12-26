
"use strict";

(() => {
  const PROGRESS_KEY = "sql_studio_prelim_progress";
  const CUSTOM_BANK_KEY = "sql_studio_prelim_custom_exercises";
  const AI_THREADS_KEY = "sql_studio_prelim_ai_threads";
  const LAB_HISTORY_KEY = "sql_studio_prelim_lab_history";
  const LAB_IDB_NAME = "sql_studio_prelim_lab";
  const LAB_IDB_STORE = "snapshots";
  const labSources = {
    mine: {name:"我的库", db:new LabDatabase(), count:0},
    campus: {name:"内置库", db:new LabDatabase(), count:0}
  };
  const $ = (id) => document.getElementById(id);
  const state = {
    view: "dashboard",
    stageFilter: "all",
    currentExerciseId: EXERCISES[0].id,
    currentTableName: EXERCISES[0].tables[0].name,
    hintLevel: 0,
    running: false,
    labSource: "campus",
    get labDb(){return labSources[this.labSource].db},
    labActiveTable: null,
    labTables: [],
    labBrowsePage: 0,
    labBrowsePageSize: 50,
    labBrowseSearch: "",
    labBrowseTotal: 0,
    labHistory: [],
    labLastError: null,
    aiMode: "chat",
    aiThreads: [],
    activeThreadId: "",
    aiAttachments: [],
    modalAllModels: [],
    modalSelectedModels: new Set(),
    customExercises: [],
    progress: null
  };

  state.customExercises = loadCustomExercises();
  state.progress = loadProgress();
  const initialThreadsStore = loadAiThreadsStore();
  const initialActiveThread =
    initialThreadsStore.threads.find((t) => t.id === initialThreadsStore.activeId) ||
    initialThreadsStore.threads[0];
  state.aiThreads = initialThreadsStore.threads;
  state.activeThreadId = initialActiveThread.id;
  state.aiMode = initialActiveThread?.mode || "chat";

  function makeWelcomeMessage(ex) {
    if (!ex) {
      return {
        role: "assistant",
        meta: "系统提示",
        text: "当前对话未关联题目"
      };
    }
    const codeLabel = ex.isCustom ? "[自建]" : `#${ex.code}`;
    return {
      role: "assistant",
      meta: "系统提示",
      text: `已关联 ${codeLabel} ${ex.title}`
    };
  }

  function createAiThread(exerciseId = "", mode = "chat", title = "") {
    const pool = getAllExercises();
    const ex = exerciseId ? pool.find((e) => e.id === exerciseId) || null : null;
    const id = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return {
      id,
      title: title || (ex ? `${ex.isCustom ? "[自建] " : "#" + ex.code + " "}${ex.title.slice(0, 10)}` : "自由对话"),
      autoTitle: !title,
      exerciseId: ex ? ex.id : "",
      mode,
      updatedAt: Date.now(),
      messages: [makeWelcomeMessage(ex)]
    };
  }

  function loadAiThreadsStore() {
    try {
      const raw = localStorage.getItem(AI_THREADS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.threads) && parsed.threads.length) {
          return {
            activeId: parsed.activeId || parsed.threads[0].id,
            threads: parsed.threads.map((t) => ({
              id: t.id || `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title: t.title || "历史对话",
              autoTitle: Boolean(t.autoTitle),
              exerciseId: typeof t.exerciseId === "string" ? t.exerciseId : "",
              labQueryId: typeof t.labQueryId === "string" ? t.labQueryId : undefined,
              mode: t.mode || "chat",
              guidance: t.guidance,
              updatedAt: t.updatedAt || Date.now(),
              messages: Array.isArray(t.messages) ? t.messages : []
            }))
          };
        }
      }
    } catch (_) {}
    const first = createAiThread("", "chat", "自由对话 1");
    return { activeId: first.id, threads: [first] };
  }

  function saveAiThreads() {
    try {
      localStorage.setItem(
        AI_THREADS_KEY,
        JSON.stringify({
          activeId: state.activeThreadId,
          threads: state.aiThreads
        })
      );
    } catch (_) {}
  }

  function getActiveThread() {
    let thread = state.aiThreads.find((t) => t.id === state.activeThreadId);
    if (!thread) {
      if (!state.aiThreads.length) {
        thread = createAiThread("", "chat", "自由对话 1");
        state.aiThreads.push(thread);
      } else {
        thread = state.aiThreads[0];
      }
      state.activeThreadId = thread.id;
      saveAiThreads();
    }
    return thread;
  }

  function loadCustomExercises() {
    try {
      const raw = localStorage.getItem(CUSTOM_BANK_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) return arr.map(hydrateCustomExercise).filter(Boolean);
    } catch (_) {}
    return [];
  }

  function hydrateCustomExercise(raw) {
    if (!raw || !raw.title) return null;
    const rawNames = Array.isArray(raw.tables)
      ? raw.tables.map((t) => (typeof t === "string" ? t : t?.name)).filter(Boolean)
      : [];
    const tableNames = rawNames.length ? rawNames : raw.setupSql ? [] : ["student", "course", "score"];
    const resolvedTables = tableNames
      .map((name) => Object.hasOwn(CAMPUS_TABLES, name) && CAMPUS_TABLES[name])
      .filter(Boolean);
    const tables = resolvedTables.length ? resolvedTables : raw.setupSql ? [] : Object.values(CAMPUS_TABLES);
    return {
      id: raw.id || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: raw.code || "自",
      stage: "自建题库",
      category: raw.category || "AI 出题",
      difficulty: Math.max(1, Math.min(3, Math.trunc(Number(raw.difficulty)) || 2)),
      writeMode: "custom",
      xp: Number(raw.xp) || 120,
      isCustom: true,
      reviewKey: raw.reviewKey || "",
      originalQuestion: raw.originalQuestion || "",
      checked: Boolean(raw.checked),
      tableNames,
      tables,
      setupSql: raw.setupSql || "",
      title: raw.title,
      subtitle: raw.subtitle || "AI 根据知识点或作业生成的变式练习",
      requirement: raw.requirement || raw.title,
      checkpoints: Array.isArray(raw.checkpoints) && raw.checkpoints.length ? raw.checkpoints : ["根据题目要求编写 SELECT 查询并核对结果"],
      starter: raw.starter || "-- 请在这里编写你的 SQL\nSELECT ",
      expected: raw.expected?.columns ? raw.expected : null,
      hints: Array.isArray(raw.hints) && raw.hints.length ? raw.hints : ["对照左侧表字段检查筛选、连接或分组条件"],
      pitfallTag: raw.pitfallTag || "自建练习题",
      solution: raw.solution || "-- 暂无参考答案"
    };
  }

  function getAllExercises() {
    return [...EXERCISES, ...state.customExercises];
  }

  function syncExerciseSelects() {
    const pool=getAllExercises(), sel=$("ai-exercise-select"),prev=sel.value;
    sel.replaceChildren(new Option("选择练习题（可选）",""));
    for(const ex of pool)sel.add(new Option(`${ex.isCustom?"[自建]":"#"+ex.code} ${ex.title}`,ex.id));
    sel.value=pool.some(ex=>ex.id===prev)?prev:"";
  }

  function loadProgress() {
    let prog = {
      exercises: {},
      totalRuns: 0,
      pitfalls: {},
      xp: 0,
      streak: 0,
      bestStreak: 0,
      achievements: [],
      notebook: []
    };
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        prog = {
          exercises: parsed.exercises || {},
          totalRuns: parsed.totalRuns || 0,
          pitfalls: parsed.pitfalls || {},
          xp: parsed.xp || 0,
          streak: parsed.streak || 0,
          bestStreak: parsed.bestStreak || 0,
          achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
          notebook: Array.isArray(parsed.notebook) ? parsed.notebook : []
        };
      }
    } catch (_) {}

    // Older draft-only records may not have a run history yet.
    for (const record of Object.values(prog.exercises)) {
      if (!Array.isArray(record.history)) record.history = [];
      if (!Number.isFinite(record.runs)) record.runs = record.history.length;
    }

    // 兼容旧进度：自动为升级前已通关但未计入经验的题目补算 XP 与成就
    let migrated = false;
    const passedIds = [];
    for (const ex of EXERCISES) {
      const rec = prog.exercises[ex.id];
      if (rec?.passed) {
        passedIds.push(ex.id);
        if (!rec.earnedXp) {
          let bonus = ex.xp || 100;
          if (rec.runs === 1) bonus += 50;
          if (!rec.usedHint && !rec.usedSolution) bonus += 30;
          rec.earnedXp = bonus;
          prog.xp += bonus;
          migrated = true;
        }
      }
    }

    const ensureAch = (id) => {
      if (!prog.achievements.includes(id)) {
        prog.achievements.push(id);
        migrated = true;
      }
    };
    if (passedIds.length >= 1) ensureAch("first_blood");
    if (passedIds.some((id) => prog.exercises[id]?.runs === 1)) ensureAch("one_shot");
    if (passedIds.some((id) => !prog.exercises[id]?.usedHint && !prog.exercises[id]?.usedSolution)) {
      ensureAch("no_hint_hero");
    }
    if (passedIds.includes("ex-04-null-age")) ensureAch("null_buster");
    if (passedIds.includes("ex-06-teacher-course") && passedIds.includes("ex-07-left-join-avg")) {
      ensureAch("join_master");
    }
    if ((prog.bestStreak || 0) >= 5 || (prog.streak || 0) >= 5) ensureAch("streak_5");
    const noHintPassedCount = passedIds.filter(
      (id) => !prog.exercises[id]?.usedHint && !prog.exercises[id]?.usedSolution
    ).length;
    if (noHintPassedCount >= 5) ensureAch("no_hint_5");
    if (passedIds.includes("ex-10-course-prereq") && passedIds.includes("ex-11-unselected-students")) {
      ensureAch("self_join_pro");
    }
    const subqIds = EXERCISES.filter((e) => e.stage === "子查询与CTE").map((e) => e.id);
    if (subqIds.length > 0 && subqIds.every((id) => passedIds.includes(id))) {
      ensureAch("subquery_ace");
    }
    const scratchIds = EXERCISES.filter((e) => e.writeMode === "scratch").map((e) => e.id);
    if (scratchIds.length > 0 && scratchIds.every((id) => passedIds.includes(id))) {
      ensureAch("scratch_master");
    }
    if (state.customExercises.length >= 3) ensureAch("custom_author");
    if (prog.notebook.length >= 3) ensureAch("notebook_keeper");
    if (passedIds.length === EXERCISES.length) ensureAch("all_clear");

    if (passedIds.length > 0 && prog.streak === 0 && prog.bestStreak === 0) {
      prog.streak = passedIds.length;
      prog.bestStreak = passedIds.length;
      migrated = true;
    }

    if (migrated) {
      try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(prog));
      } catch (_) {}
    }
    return prog;
  }

  function saveProgress() {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(state.progress));
    } catch (_) {}
  }

  function getExercise(id = state.currentExerciseId) {
    return getAllExercises().find((item) => item.id === id) || EXERCISES[0];
  }

  function isInNotebook(exId) {
    return state.progress.notebook.includes(exId);
  }

  function toggleNotebook(exId) {
    const idx = state.progress.notebook.indexOf(exId);
    let added = false;
    if (idx >= 0) {
      state.progress.notebook.splice(idx, 1);
    } else {
      state.progress.notebook.push(exId);
      added = true;
    }
    saveProgress();
    if (added && state.progress.notebook.length >= 3) {
      unlockAchievement("notebook_keeper");
    }
    updateGlobalBadges();
    return added;
  }

  function getExProgress(id) {
    if (!state.progress.exercises[id]) {
      state.progress.exercises[id] = {
        passed: false,
        runs: 0,
        usedHint: false,
        usedSolution: false,
        earnedXp: 0,
        lastSql: null,
        lastRun: null,
        history: []
      };
    }
    return state.progress.exercises[id];
  }

  function toast(text, type = "") {
    const el = document.createElement("div");
    el.className = `toast ${type}`.trim();
    el.textContent = text;
    $("toast-stack").append(el);
    setTimeout(() => el.remove(), type === "reward" ? 3600 : 2600);
  }

  function getLevelInfo(xp = state.progress.xp) {
    let current = LEVELS[0];
    let next = null;
    for (let i = 0; i < LEVELS.length; i++) {
      if (xp >= LEVELS[i].minXp) {
        current = LEVELS[i];
        next = LEVELS[i + 1] || null;
      }
    }
    const pct = next
      ? Math.min(100, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100))
      : 100;
    return { current, next, pct };
  }

  function unlockAchievement(id) {
    if (state.progress.achievements.includes(id)) return null;
    const ach = ACHIEVEMENTS.find((a) => a.id === id);
    if (!ach) return null;
    state.progress.achievements.push(id);
    saveProgress();
    toast(`${ach.icon} 解锁成就「${ach.title}」：${ach.desc}`, "reward");
    return ach;
  }

  function evaluateRewards(ex, rec, firstPass) {
    let gainedXp = 0;
    const bonusNotes = [];
    let leveledUpTo = null;

    if (firstPass) {
      gainedXp += ex.xp || 100;
      if (rec.runs === 1) {
        gainedXp += 50;
        bonusNotes.push("一发入魂 +50 XP");
      }
      if (!rec.usedHint && !rec.usedSolution) {
        gainedXp += 30;
        bonusNotes.push("无提示通关 +30 XP");
      }
      const prevLv = getLevelInfo(state.progress.xp).current.level;
      state.progress.xp += gainedXp;
      state.progress.streak += 1;
      if (state.progress.streak > state.progress.bestStreak) {
        state.progress.bestStreak = state.progress.streak;
      }
      rec.earnedXp = gainedXp;
      const newLv = getLevelInfo(state.progress.xp).current;
      if (newLv.level > prevLv) {
        leveledUpTo = newLv;
      }
    }

    const passedIds = EXERCISES.filter((item) => state.progress.exercises[item.id]?.passed).map((i) => i.id);
    if (passedIds.length >= 1) unlockAchievement("first_blood");
    if (rec.runs === 1) unlockAchievement("one_shot");
    if (!rec.usedHint && !rec.usedSolution) unlockAchievement("no_hint_hero");
    if (ex.id === "ex-04-null-age") unlockAchievement("null_buster");
    if (passedIds.includes("ex-06-teacher-course") && passedIds.includes("ex-07-left-join-avg")) {
      unlockAchievement("join_master");
    }
    if (state.progress.bestStreak >= 5 || state.progress.streak >= 5) unlockAchievement("streak_5");
    const noHintPassedCount = passedIds.filter(
      (id) => !state.progress.exercises[id]?.usedHint && !state.progress.exercises[id]?.usedSolution
    ).length;
    if (noHintPassedCount >= 5) unlockAchievement("no_hint_5");
    if (passedIds.includes("ex-10-course-prereq") && passedIds.includes("ex-11-unselected-students")) {
      unlockAchievement("self_join_pro");
    }
    const subqIds = EXERCISES.filter((item) => item.stage === "子查询与CTE").map((item) => item.id);
    if (subqIds.length > 0 && subqIds.every((id) => passedIds.includes(id))) {
      unlockAchievement("subquery_ace");
    }
    const scratchIds = EXERCISES.filter((item) => item.writeMode === "scratch").map((item) => item.id);
    if (scratchIds.length > 0 && scratchIds.every((id) => passedIds.includes(id))) {
      unlockAchievement("scratch_master");
    }
    if (state.customExercises.length >= 3) unlockAchievement("custom_author");
    if (state.progress.notebook.length >= 3) unlockAchievement("notebook_keeper");
    if (passedIds.length === EXERCISES.length) unlockAchievement("all_clear");

    return { gainedXp, bonusNotes, leveledUpTo };
  }

  // ==================== 通用二次确认弹窗 ====================
  let confirmResolver = null;

  function openConfirmDialog({ title = "确认操作", message = "确定继续吗？", confirmText = "确认删除" } = {}) {
    const modal = $("confirm-modal");
    if (!modal) return Promise.resolve(window.confirm(message));
    $("confirm-modal-title").textContent = title;
    $("confirm-modal-msg").textContent = message;
    $("confirm-modal-ok").textContent = confirmText;
    modal.hidden = false;
    return new Promise((resolve) => {
      confirmResolver = resolve;
    });
  }

  function closeConfirmDialog(accepted) {
    const modal = $("confirm-modal");
    if (modal) modal.hidden = true;
    if (confirmResolver) {
      const fn = confirmResolver;
      confirmResolver = null;
      fn(Boolean(accepted));
    }
  }

  // ==================== 中央高级 XP 结算动效 ====================
  let xpCelebrationClosing = false;

  function flyXpOrbsToTopbar() {
    const card = $("xp-celebration-card");
    const target = $("topbar-level-chip");
    if (!card || !target) return;
    const cRect = card.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const sx = cRect.left + cRect.width / 2;
    const sy = cRect.top + 84;
    const tx = tRect.left + tRect.width / 2;
    const ty = tRect.top + tRect.height / 2;

    for (let i = 0; i < 6; i++) {
      const orb = document.createElement("span");
      orb.className = "xp-fly-orb";
      const ox = (Math.random() - 0.5) * 38;
      const oy = (Math.random() - 0.5) * 28;
      orb.style.left = `${sx + ox}px`;
      orb.style.top = `${sy + oy}px`;
      document.body.append(orb);

      setTimeout(() => {
        orb.style.transform = `translate(${tx - (sx + ox)}px, ${ty - (sy + oy)}px) scale(0.45)`;
        orb.style.opacity = "0.15";
      }, 30 + i * 45);

      setTimeout(() => orb.remove(), 750 + i * 45);
    }

    setTimeout(() => {
      target.classList.remove("xp-absorbing");
      void target.offsetWidth;
      target.classList.add("xp-absorbing");
    }, 520);
  }

  function dismissXpCelebration() {
    const layer = $("xp-celebration-layer");
    if (!layer || layer.hidden || xpCelebrationClosing) return;
    xpCelebrationClosing = true;
    flyXpOrbsToTopbar();
    layer.classList.add("closing");
    setTimeout(() => {
      layer.hidden = true;
      layer.classList.remove("closing");
      xpCelebrationClosing = false;
    }, 340);
  }

  function launchXpCelebration({ ex, gainedXp, bonusNotes = [], leveledUpTo = null, hasNext = false }) {
    const layer = $("xp-celebration-layer");
    if (!layer) return;
    xpCelebrationClosing = false;
    layer.classList.remove("closing");

    const valEl = $("xp-core-val");
    const ringEl = $("xp-ring-progress");
    const titleEl = $("xp-cel-title");
    const bdEl = $("xp-cel-breakdown");
    const lvEl = $("xp-cel-levelup");
    const nextBtn = $("xp-cel-next-btn");
    const burstBox = $("xp-burst-particles");

    const lvInfo = getLevelInfo();
    const circumference = 314.16;
    ringEl.style.transition = "none";
    ringEl.style.strokeDashoffset = String(circumference);
    void ringEl.getBoundingClientRect();
    ringEl.style.transition = "stroke-dashoffset 1.35s cubic-bezier(0.22, 1, 0.36, 1)";

    titleEl.textContent = `${ex.isCustom ? "[自建] " : "#" + ex.code + " "}${ex.title} · 通关成功`;

    const baseXp = ex.xp || 100;
    const pills = [{ text: `基础通关 +${baseXp} XP`, bonus: false }, ...bonusNotes.map((t) => ({ text: t, bonus: true }))];
    bdEl.replaceChildren();
    pills.forEach((p, idx) => {
      const span = document.createElement("span");
      span.className = `xp-pill ${p.bonus ? "bonus" : ""}`;
      span.style.animationDelay = `${0.36 + idx * 0.22}s`;
      span.textContent = p.text;
      bdEl.append(span);
    });

    if (leveledUpTo) {
      lvEl.textContent = `段位晋升 · Lv.${leveledUpTo.level} ${leveledUpTo.title}`;
      lvEl.hidden = false;
    } else {
      lvEl.hidden = true;
    }

    if (nextBtn) nextBtn.hidden = !hasNext;

    // 围绕能量环温柔扩散的 10 颗几何微粒
    burstBox.replaceChildren();
    const dotColors = ["#2563eb", "#0ea5e9", "#0d9488", "#60a5fa", "#f59e0b"];
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI * 2 * i) / 10 + (Math.random() - 0.5) * 0.25;
      const dist = 84 + Math.random() * 44;
      const dot = document.createElement("span");
      dot.className = `xp-geo-dot ${i % 2 === 0 ? "diamond" : ""}`;
      dot.style.background = dotColors[i % dotColors.length];
      dot.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
      dot.style.setProperty("--ty", `${Math.sin(angle) * dist}px`);
      dot.style.animationDelay = `${0.14 + (i % 3) * 0.08}s`;
      burstBox.append(dot);
    }

    valEl.textContent = "+0";
    layer.hidden = false;

    const targetOffset = circumference * (1 - Math.max(0.18, lvInfo.pct / 100));
    requestAnimationFrame(() => {
      ringEl.style.strokeDashoffset = String(targetOffset);
    });

    // 数字插值滚动递增
    const startTime = performance.now();
    const duration = 1150;
    function stepNumber(now) {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      valEl.textContent = `+${Math.round(gainedXp * eased)}`;
      if (t < 1) requestAnimationFrame(stepNumber);
    }
    requestAnimationFrame(stepNumber);
  }

  // ==================== 视图切换 ====================
  const VIEW_META = {
    dashboard: { title: "练习大厅", sub: `基于 school 教务库 · ${EXERCISES.length} 道核心 SQL 闯关题` },
    workbench: { title: "SQL 做题区", sub: "写 SQL · 跑真实数据 · 核对结果拿 XP" },
    lab: { title: "SQL 实验台", sub: "导入 .sql / .db 文件 · 建表 · 自由运行增删改查" },
    assistant: { title: "AI 助教", sub: "支持追问辅导 / 智能出题 / 自动批改（已预留 API 接口）" },
    report: { title: "成长与报告", sub: "自动汇总练习进度、错因分布并支持导出" }
  };

  function switchView(viewName) {
    state.view = viewName;
    showStudio(viewName);
    document.querySelectorAll(".view").forEach((el) => el.classList.toggle("active", el.id === `view-${viewName}`));
    document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.view === viewName));
    $("topbar-title").textContent = VIEW_META[viewName].title;
    $("topbar-sub").textContent = VIEW_META[viewName].sub;

    if (viewName === "dashboard") renderDashboard();
    updateStudioTitle();
    if (viewName === "lab" && labReady) refreshLabSchema();
    if (viewName === "assistant") renderAssistantContext();
    if (viewName === "report") renderReport();
  }

  function updateGlobalBadges() {
    updateSideLevel();
    const passedCount = EXERCISES.filter((ex) => state.progress.exercises[ex.id]?.passed).length;
    const mistakeCount = state.progress.notebook.length;
    const connected = AIService.isConnected();
    const lvInfo = getLevelInfo();

    $("nav-progress-pill").textContent = `${passedCount}/${EXERCISES.length}`;
    $("nav-mistake-pill").textContent = String(mistakeCount);
    $("nav-lab-pill").textContent = `${state.labTables.length} 表`;
    $("nav-ai-tag").textContent = connected ? "在线" : "离线";
    $("nav-ai-tag").classList.toggle("online", connected);

    const allStageBtn = document.querySelector('#stage-filters [data-stage="all"]');
    if (allStageBtn) allStageBtn.textContent = `全部 ${EXERCISES.length + state.customExercises.length} 题`;
    const customBtn = document.querySelector('#stage-filters [data-stage="custom"]');
    if (customBtn) customBtn.textContent = `自建题库 (${state.customExercises.length})`;
    const mistakeBtn = document.querySelector('#stage-filters [data-stage="mistakes"]');
    if (mistakeBtn) mistakeBtn.textContent = `错题本 (${mistakeCount})`;

    $("topbar-lv").textContent = `Lv.${lvInfo.current.level}`;
    $("topbar-lv-title").textContent = lvInfo.current.title;
    $("topbar-xp").textContent = `${state.progress.xp} XP`;
    $("topbar-streak").textContent = String(state.progress.streak);
    renderLevelPopover();

    $("api-status-dot").classList.toggle("online", connected);
    $("api-status-text").textContent = connected ? "在线 AI 已接入" : "离线规则模式";
    $("kpi-ai-state").textContent = connected ? "在线 API 就绪" : "离线待接入";
    $("kpi-ai-state").classList.toggle("online", connected);
  }

  function renderLevelPopover() {
    const listEl = $("lp-tier-list");
    if (!listEl) return;
    const xp = state.progress.xp;
    const lvInfo = getLevelInfo(xp);
    const maxXp = LEVELS[LEVELS.length - 1].minXp;

    $("lp-cur-lv").textContent = `Lv.${lvInfo.current.level}`;
    $("lp-cur-title").textContent = lvInfo.current.title;
    $("lp-cur-xp").textContent = `${xp} XP`;
    $("lp-next-tip").textContent = lvInfo.next
      ? `距 Lv.${lvInfo.next.level} ${lvInfo.next.title} 还差 ${lvInfo.next.minXp - xp} XP`
      : "已解锁全部段位，达到最高等级";
    $("lp-bar-left").textContent = lvInfo.next
      ? `本级进度（${xp - lvInfo.current.minXp} / ${lvInfo.next.minXp - lvInfo.current.minXp} XP）`
      : "满级成就达成";
    $("lp-bar-pct").textContent = `${lvInfo.pct}%`;
    $("lp-bar-fill").style.width = `${lvInfo.pct}%`;
    $("lp-overall-tip").textContent = `最高 ${maxXp} XP · 共 ${LEVELS.length} 级`;

    listEl.replaceChildren();
    for (const tier of LEVELS) {
      const isCurrent = tier.level === lvInfo.current.level;
      const isReached = tier.level < lvInfo.current.level;
      const need = Math.max(0, tier.minXp - xp);
      const statusText = isCurrent ? "当前段位" : isReached ? "已达成" : `还差 ${need} XP`;
      const cls = isCurrent ? "current" : isReached ? "reached" : "locked";

      const row = document.createElement("div");
      row.className = `lp-tier-item ${cls}`;
      row.innerHTML = `
        <span class="lp-tier-lv">Lv.${tier.level}</span>
        <div class="lp-tier-name">
          <span>${escapeHtml(tier.title)}</span>
          <small>${tier.minXp} XP</small>
        </div>
        <span class="lp-tier-status">${escapeHtml(statusText)}</span>
      `;
      listEl.append(row);
    }
  }

  function toggleLevelPopover(forceOpen) {
    const pop = $("level-popover");
    const btn = $("topbar-level-chip");
    if (!pop || !btn) return;
    const willOpen = typeof forceOpen === "boolean" ? forceOpen : pop.hidden;
    if (willOpen) renderLevelPopover();
    pop.hidden = !willOpen;
    btn.setAttribute("aria-expanded", String(willOpen));
  }

  // Only commit the in-memory changes after every affected local record was saved.
  function saveBankChanges(changes) {
    const originals = new Map();
    try {
      for (const [key, value] of Object.entries(changes)) {
        const before = localStorage.getItem(key);
        const after = JSON.stringify(value);
        if (before === after) continue;
        localStorage.setItem(key, after);
        originals.set(key, before);
      }
    } catch (err) {
      for (const [key, before] of [...originals].reverse()) {
        if (before === null) localStorage.removeItem(key);
        else localStorage.setItem(key, before);
      }
      throw err;
    }
  }

  async function deleteCustomExercises(target) {
    const selected = target ? state.customExercises.filter(ex => ex === target) : [...state.customExercises];
    if (!selected.length || selected.some(ex => EXERCISES.some(builtin => builtin.id === ex.id))) return;
    if (isAiStreaming || state.running) return toast("请等当前操作完成后再删除");
    const subject = target ? `「${target.title}」` : `全部 ${selected.length} 道自建题`;
    const button = document.activeElement;
    const confirmation = openConfirmDialog({
      title: target ? "删除自建题" : "清空自建题库",
      message: `确定删除${subject}？关联的错题收藏、草稿和做题记录会一并删除，无法撤销。保留已获经验、成就和 AI 对话。`,
      confirmText: target ? "确认删除" : "确认清空"
    });
    $("confirm-modal-cancel").focus();
    if (!await confirmation) return button?.focus();

    const ids = new Set(selected.map(ex => ex.id));
    const keep = state.customExercises.filter(ex => !ids.has(ex.id));
    const exercises = {...state.progress.exercises};
    const nextDrafts = {...drafts};
    const nextSelections = {...dockSelections};
    for (const id of ids) {
      delete exercises[id];
      delete nextDrafts[id];
      delete nextSelections[`exercise:${id}`];
    }
    const notebook = state.progress.notebook.filter(id => !ids.has(id));
    const progress = {...state.progress, exercises, notebook};
    const recent = ids.has(lastExercise) ? "" : lastExercise;
    try {
      const stored = JSON.parse(localStorage.getItem(CUSTOM_BANK_KEY) || "[]");
      if (stored.length !== state.customExercises.length ||
          stored.some((ex, i) => ex.id !== state.customExercises[i].id)) {
        return toast("自建题库已经变化，请刷新后重试");
      }
      saveBankChanges({
        [CUSTOM_BANK_KEY]: stored.filter(ex => !ids.has(ex.id)),
        [PROGRESS_KEY]: progress,
        prelim_studio_drafts: nextDrafts,
        prelim_studio_dockSelections: nextSelections,
        prelim_studio_recent: recent
      });
    } catch (_) {
      return toast("无法保存更改，请检查浏览器存储权限并刷新后重试");
    }
    state.customExercises = keep;
    state.progress = progress;
    lastExercise = recent;
    for (const id of ids) {
      delete drafts[id];
      delete dockSelections[`exercise:${id}`];
    }
    if (ids.has(state.currentExerciseId)) loadExercise(EXERCISES[0].id);
    syncExerciseSelects();
    renderDashboard();
    one("#stage-filters .active")?.focus({preventScroll:true});
    toast(target ? "已删除自建题" : `已清空 ${ids.size} 道自建题`);
  }

  // ==================== 视图 1：实训大厅 ====================
  function renderDashboard() {
    paintHome();
    const passedCount = EXERCISES.filter((ex) => state.progress.exercises[ex.id]?.passed).length;
    const lvInfo = getLevelInfo();
    const achCount = state.progress.achievements.length;

    $("kpi-passed").textContent = String(passedCount);
    if ($("kpi-total-ex")) $("kpi-total-ex").textContent = `/ ${EXERCISES.length} 题`;
    $("kpi-progress-bar").style.width = `${Math.round((passedCount / EXERCISES.length) * 100)}%`;
    $("kpi-level-text").textContent = `Lv.${lvInfo.current.level} ${lvInfo.current.title}`;
    $("kpi-xp-bar").style.width = `${lvInfo.pct}%`;
    $("kpi-xp-hint").textContent = lvInfo.next
      ? `${state.progress.xp} XP · 距 Lv.${lvInfo.next.level} 还差 ${lvInfo.next.minXp - state.progress.xp} XP`
      : `${state.progress.xp} XP · 已达成最高段位！`;
    $("kpi-badges").textContent = String(achCount);
    if ($("kpi-total-badges")) $("kpi-total-badges").textContent = `/ ${ACHIEVEMENTS.length} 枚`;
    $("kpi-streak-hint").textContent = `当前连胜 ${state.progress.streak} 题 · 最高连胜 ${state.progress.bestStreak} 题`;

    $("ach-count-tag").textContent = `已解锁 ${achCount} / ${ACHIEVEMENTS.length}`;
    const achGrid = $("achievement-grid");
    achGrid.replaceChildren();
    for (const ach of ACHIEVEMENTS) {
      const unlocked = state.progress.achievements.includes(ach.id);
      const item = document.createElement("div");
      item.className = `ach-item ${unlocked ? "unlocked" : ""}`;
      item.innerHTML = `
        <span class="ach-icon">${ach.icon}</span>
        <div>
          <strong>${escapeHtml(ach.title)}</strong>
          <small>${escapeHtml(ach.desc)}</small>
        </div>
      `;
      achGrid.append(item);
    }

    const grid = $("exercise-grid");
    grid.replaceChildren();
    $("clear-custom-bank").hidden = state.stageFilter !== "custom" || !state.customExercises.length;
    const allList = getAllExercises();
    const list =
      state.stageFilter === "all"
        ? allList
        : state.stageFilter === "custom"
        ? state.customExercises
        : state.stageFilter === "mistakes"
        ? allList.filter((ex) => isInNotebook(ex.id))
        : allList.filter((ex) => ex.stage === state.stageFilter);

    if (!list.length) {
      const emptyMsg =
        state.stageFilter === "custom"
          ? "自建题库暂无题目。可以去「AI 助教」切换到智能出题，或上传作业生成类似题后一键存入这里。"
          : "错题本暂无收藏题目。点击题目卡片右上角 ☆ 或做题区里的「加入错题本」即可随时归档重练。";
      grid.innerHTML = `<div class="empty-box" style="grid-column:1 / -1;">${emptyMsg}</div>`;
      updateGlobalBadges();
      return;
    }

    for (const ex of list) {
      const rec = state.progress.exercises[ex.id];
      const statusKey = rec?.passed ? "passed" : rec?.runs > 0 ? "trying" : "todo";
      const statusText = rec?.passed ? "已通过" : rec?.runs > 0 ? `排查中 · ${rec.runs}次` : "待开始";
      const starred = isInNotebook(ex.id);

      const card = document.createElement("div");
      card.className = `ex-card ${statusKey === "passed" ? "passed" : ""}`;
      card.tabIndex = 0;
      card.innerHTML = `
        <div class="ex-card-top">
          <span class="ex-code">${ex.isCustom ? "自建" : "#" + ex.code} · ${escapeHtml(ex.category)}</span>
          <div class="ex-card-actions">
            ${ex.isCustom ? `<button type="button" class="delete-custom" title="删除自建题" aria-label="删除自建题：${escapeHtml(ex.title)}">${ico("Trash2", 15)}</button>` : ""}
            <button class="fav-mini-btn ${starred ? "active" : ""}" type="button" title="${starred ? "移出错题本" : "加入错题本"}">${starred ? "★" : "☆"}</button>
            <span class="ex-state ${statusKey}">${statusText}</span>
          </div>
        </div>
        <div class="ex-meta-row">
          <span class="mode-badge ${ex.writeMode}">${ex.isCustom ? "AI 出题" : MODE_LABELS[ex.writeMode] || "练习"}</span>
          <span class="xp-badge">+${ex.xp} XP</span>
        </div>
        <h3>${escapeHtml(ex.title)}</h3>
        <p>${escapeHtml(ex.subtitle)}</p>
        <div class="ex-card-foot">
          <span>${ex.tables.length ? ex.tables.map((t) => t.name).join(" + ") : "自定义数据表"}</span>
          <span class="stars">${"★".repeat(ex.difficulty)}${"☆".repeat(3 - ex.difficulty)}</span>
        </div>
      `;
      card.querySelector(".fav-mini-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        const added = toggleNotebook(ex.id);
        toast(added ? `已将「${ex.title}」加入错题本` : `已从错题本移出「${ex.title}」`);
        renderDashboard();
      });
      card.querySelector(".delete-custom")?.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteCustomExercises(ex);
      });
      card.addEventListener("click", () => {
        loadExercise(ex.id);
        switchView("workbench");
      });
      card.addEventListener("keydown", (e) => {
        if (e.target === card && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          loadExercise(ex.id);
          switchView("workbench");
        }
      });
      grid.append(card);
    }
    updateGlobalBadges();
  }

  // ==================== 表格渲染工具 ====================
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderDataTable(container, data, options = {}) {
    const { diffCells = {}, extraRows = [], missingRows = [], expectedValues = null } = options;
    const table = document.createElement("table");
    table.className = "data-table";

    const thead = table.createTHead();
    const hRow = thead.insertRow();
    for (const col of data.columns) {
      const th = document.createElement("th");
      th.textContent = col;
      hRow.append(th);
    }

    const tbody = table.createTBody();
    if (!data.values.length) {
      const td = tbody.insertRow().insertCell();
      td.colSpan = Math.max(1, data.columns.length);
      td.className = "empty-box";
      td.textContent = "查询返回 0 行";
    } else {
      data.values.forEach((row, rIdx) => {
        const tr = tbody.insertRow();
        if (extraRows.includes(rIdx)) tr.classList.add("extra-row");
        if (missingRows.includes(rIdx)) tr.classList.add("missing-row");

        row.forEach((val, cIdx) => {
          const td = tr.insertCell();
          if (val === null || val === undefined) {
            td.textContent = "NULL";
            td.classList.add("null-cell");
          } else {
            td.textContent = String(val);
          }
          if (diffCells[rIdx]?.includes(cIdx)) {
            td.classList.add("diff-cell");
            if (expectedValues?.[rIdx]) {
              const expVal = expectedValues[rIdx][cIdx];
              td.title = `预期值：${expVal === null ? "NULL" : expVal} | 实际值：${val === null ? "NULL" : val}`;
            }
          }
        });
      });
    }
    container.replaceChildren(table);
  }

  // ==================== 视图 2：验收工作台 ====================
  function updateStepper(stepIndex) {
    document.querySelectorAll("#workbench-stepper .step-item").forEach((el) => {
      const s = Number(el.dataset.step);
      el.classList.toggle("done", s < stepIndex);
      el.classList.toggle("active", s === stepIndex);
    });
  }

  function updateLineNumbers() {
    highlight("wb");
    const sqlEl = $("wb-sql");
    const count = Math.max(1, sqlEl.value.split("\n").length);
    $("wb-line-nums").textContent = Array.from({ length: count }, (_, i) => i + 1).join("\n");
    $("wb-line-nums").scrollTop = sqlEl.scrollTop;
  }

  function insertAtCursor(text) {
    const el = $("wb-sql");
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    el.focus();
    el.selectionStart = el.selectionEnd = start + text.length;
    updateLineNumbers();
    getExProgress(state.currentExerciseId).lastSql = el.value;
    saveProgress();
  }

  async function renderFixtureTable(tableName) {
    const ex = getExercise();
    const tables = fixturePreviews.get(ex) || ex.tables;
    if (!tables.length) {
      $("wb-table-count").textContent = "自定义建表环境";
      $("wb-table-desc").textContent = "本题自带建表测试数据（可直接运行 SELECT 验证）。";
      $("wb-column-chips").replaceChildren();
      $("wb-fixture-table").innerHTML = `<pre class="solution-pre" style="margin:0;">${escapeHtml(ex.setupSql || "暂无建表脚本")}</pre>`;
      return;
    }
    const table = tables.find((t) => t.name === tableName) || tables[0];
    state.currentTableName = table.name;
    if (!table.values) {
      const fixture = $("wb-fixture-table");
      fixture.textContent = "正在载入模拟数据…";
      try {
        const sql = `SELECT * FROM "${table.name.replaceAll('"','""')}" LIMIT 200`;
        table.values = (await executeSql([], sql, {setup:ex.setupSql})).values;
      } catch (_) {
        if (getExercise() === ex && state.currentTableName === table.name) fixture.textContent = "模拟数据加载失败";
        return;
      }
      if (getExercise() !== ex || state.currentTableName !== table.name) return;
    }
    $("wb-table-count").textContent = `${table.label} · ${table.values.length} 行`;
    $("wb-table-desc").textContent = `${table.desc || table.name}（主键：${table.pk}）`;
    document.querySelectorAll("#wb-table-tabs .table-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.table === table.name);
    });

    const chips = $("wb-column-chips");
    chips.replaceChildren();
    for (const col of table.columns) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "col-chip";
      btn.textContent = col;
      btn.title = `${table.columnNotes?.[col] || col}（点击插入编辑器）`;
      btn.addEventListener("click", () => {
        insertAtCursor(col);
        toast(`已插入字段 ${col}`);
      });
      chips.append(btn);
    }

    const fixture=$("wb-fixture-table");
    renderDataTable(fixture, table);
    fixture.scrollTo(0,0);
    fixture.style.setProperty("--fixture-rows",table.values.length);
    fixture.querySelectorAll("th").forEach((th,i)=>{
      const note=table.columnNotes?.[table.columns[i]];
      if(note)th.append(Object.assign(document.createElement("small"),{textContent:note}));
    });
  }

  function setHintsOpen(open) {
    $("hint-start").hidden=open;
    $("hint-content").hidden=!open;
    $("collapse-hints").hidden=!open;
    $("wb-help-btn").setAttribute("aria-expanded",String(open));
    if(!open){
      $("wb-answer-revealed").hidden=true;
      $("wb-show-solution-btn").textContent="查看参考答案";
      $("hint-content").scrollTop=0;
    }
  }

  function updateHintStatus(ex){
    const rec=getExProgress(ex.id);
    $("hint-progress").textContent=`${state.hintLevel} / ${ex.hints.length}`;
    $("hint-note").textContent=state.hintLevel?`已查看 ${state.hintLevel} 层提示`:
      rec.passed?"已通过本题，可回顾解题思路":rec.usedHint||rec.usedSolution?"从解题思路开始回顾":"不使用提示首次通关可额外获得 30 XP";
    $("wb-help-btn").innerHTML=(state.hintLevel?"展开提示":"查看提示")+ico("ChevronRight",15);
  }

  function renderHints(ex) {
    updateHintStatus(ex);
    const list = $("wb-hint-list");
    list.replaceChildren();
    for (let i = 0; i < state.hintLevel && i < ex.hints.length; i++) {
      const li = document.createElement("li");
      li.textContent = ex.hints[i];
      list.append(li);
    }
    const btn = $("wb-next-hint-btn");
    btn.hidden=state.hintLevel>=ex.hints.length;
    btn.textContent="下一层提示";
    $("wb-show-solution-btn").hidden=!btn.hidden || !ex.solution || ex.solution==="-- 暂无参考答案";
  }

  function renderHistory(exId) {
    const rec = getExProgress(exId);
    $("hist-badge").textContent = String(rec.history.length);
    const box = $("wb-history-list");
    if (!rec.history.length) {
      box.innerHTML = `<div class="empty-box">当前题目还没有运行记录。</div>`;
      return;
    }
    box.replaceChildren();
    for (const item of [...rec.history].reverse()) {
      const row = document.createElement("div");
      row.className = "hist-item";
      row.innerHTML = `
        <div class="hist-meta">
          <strong>第 ${item.runNo} 次运行 · ${escapeHtml(item.statusText)}</strong>
          <small>${escapeHtml(item.time)} ${item.pitfall ? "· " + escapeHtml(item.pitfall) : ""}</small>
        </div>
        <button class="btn-xs" type="button">载入此版 SQL</button>
      `;
      row.querySelector("button").addEventListener("click", () => {
        $("wb-sql").value = item.sql;
        updateLineNumbers();
        toast(`已载入第 ${item.runNo} 次运行的 SQL`);
      });
      box.append(row);
    }
  }

  function switchResultTab(tabName) {
    document.querySelectorAll(".res-tab").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabName));
    document.querySelectorAll(".res-pane").forEach((pane) => pane.classList.toggle("active", pane.id === `pane-${tabName}`));
  }

  function loadExercise(exId) {
    const ex = getExercise(exId);
    prepareExerciseCompletion(ex);
    const rec = getExProgress(ex.id);
    state.currentExerciseId = ex.id;
    paintQuestion(ex);
    state.hintLevel = 0;
    $("nav-current-dot").hidden = false;

    $("wb-category").textContent = `${ex.stage} · ${ex.category}`;
    $("wb-write-mode").className = `mode-badge ${ex.writeMode}`;
    $("wb-write-mode").textContent = ex.isCustom ? "AI 出题" : MODE_LABELS[ex.writeMode] || "练习";
    $("wb-xp-reward").textContent = rec.passed ? `已获 ${rec.earnedXp || ex.xp} XP` : `+${ex.xp} XP`;
    $("q-spec-title").textContent = ex.title;
    $("q-requirement").textContent = ex.requirement;
    $("q-original").hidden = !ex.originalQuestion || ex.originalQuestion === ex.requirement;
    $("q-original-text").textContent = ex.originalQuestion || "";
    $("wb-requirement").textContent = ex.requirement;

    refreshBookmark();

    const cpList = $("wb-checkpoints");
    cpList.replaceChildren();
    for (const cp of ex.checkpoints) {
      const li = document.createElement("li");
      li.textContent = cp;
      cpList.append(li);
    }

    renderExerciseTables(ex);
    one('[data-schema="links"]').hidden = Boolean(ex.setupSql);
    const erList = $("wb-er-list");
    erList.replaceChildren();
    for (const rel of ex.setupSql ? [] : ER_RELATIONS) {
      const div = document.createElement("div");
      div.className = "er-item";
      div.innerHTML = `<span>${rel.from} = ${rel.to}</span><span>${rel.label}</span>`;
      erList.append(div);
    }

    $("wb-sql").value = drafts[ex.id] ?? (rec.lastSql || ex.starter);
    updateLineNumbers();

    if (ex.expected?.columns) {
      $("wb-exp-count").textContent = `${ex.expected.values.length} 行`;
      renderDataTable($("wb-expected-table"), ex.expected);
    } else {
      $("wb-exp-count").textContent = "运行时自动核对";
      $("wb-expected-table").innerHTML = `<div class="empty-box">自建题目会在运行 SQL时自动执行参考 SQL 计算预期结果，或直接运行你的 SQL 查看输出。</div>`;
    }
    $("wb-act-count").textContent = "待运行";
    $("wb-actual-table").innerHTML = `<div class="empty-box">点击右上角「运行 SQL」查看实际查询结果。</div>`;

    $("wb-status-pill").className = "status-pill waiting";
    $("wb-status-pill").textContent = rec.passed ? "历史已通过 · 可复测" : "等待运行";
    $("wb-feedback-wrap").className = "feedback-banner";
    $("wb-feedback").textContent = ex.isCustom ? "等待运行" : "本题将核对原始数据和 3 组补充数据。";
    $("wb-jump-diag-btn").hidden = true;
    $("wb-next-ex-btn").hidden = true;
    $("wb-diag-list").innerHTML = `<div class="empty-box">运行一次 SQL 后，离线规则引擎会在这里给出差异原因与排查建议。</div>`;
    $("wb-raw-error").hidden = true;
    $("diag-badge").hidden = true;
    setHintsOpen(false);
    $("wb-answer-code").textContent = "";

    renderHints(ex);
    renderHistory(ex.id);
    updateStepper(rec.passed ? 4 : 1);
    switchResultTab("compare");
  }

  async function runCurrentSql() {
    if (state.running) return;
    const ex = getExercise();
    const sqlText = $("wb-sql").value.trim();
    if (!sqlText) {
      toast("请先输入一条 SELECT 查询语句");
      return;
    }

    state.running = true;
    $("studio-diff").replaceChildren();
    $("wb-run-btn").disabled = true;
    $("wb-run-label").textContent = "运行中...";
    $("wb-scan-bar").classList.add("running");
    updateStepper(2);

    const rec = getExProgress(ex.id);
    rec.lastSql = $("wb-sql").value;
    rec.runs += 1;
    state.progress.totalRuns += 1;
    recordDay();
    const timeStr = new Date().toLocaleTimeString("zh-CN", { hour12: false });

    try {
      const execOpts = ex.setupSql ? { setup: ex.setupSql } : {};
      const index=EXERCISES.indexOf(ex);
      const lesson=index>=0 ? lessonAt(index) : null;
      if(lesson)execOpts.checks=lesson.cases.slice(1).map(edit=>({
        tables:modified(ex.tables,edit),solution:ex.solution
      }));
      let actual = await executeSql(ex.tables || [], sqlText, execOpts);
      if(state.currentExerciseId!==ex.id)return;
      switchResultTab("compare");
      one(".result-card").scrollTop=0;
      let expectedData = ex.expected;
      let referenceError = false;
      if (!expectedData && ex.solution && ex.solution !== "-- 暂无参考答案") {
        try {
          expectedData = await executeSql(ex.tables || [], ex.solution, execOpts);
          ex.expected = expectedData;
        } catch (_) { referenceError = true; }
      }
      if (state.currentExerciseId !== ex.id) return;

      if (!expectedData) {
        const reason = referenceError ? "参考答案无法运行" : "暂无参考答案";
        $("wb-exp-count").textContent = reason;
        $("wb-expected-table").innerHTML = `<div class="empty-box">${reason}，本次仅展示查询结果。</div>`;
        $("wb-act-count").textContent = `${actual.values.length} 行`;
        renderDataTable($("wb-actual-table"), actual);
        $("wb-status-pill").className = "status-pill";
        $("wb-status-pill").textContent = "已运行，未判分";
        $("wb-feedback-wrap").className = "feedback-banner";
        $("wb-feedback").textContent = `${reason}，未判分。你的查询返回 ${actual.values.length} 行。`;
        rec.lastRun = { passed: null, statusText: `${reason}，未判分`, pitfallTags: [] };
        rec.history.push({ runNo: rec.runs, time: timeStr, statusText: rec.lastRun.statusText, sql: sqlText, pitfall: "" });
        updateStepper(3);
        return;
      }

      let cmp = compareExercise(ex,expectedData,actual);
      let detail=null;
      if(cmp.passed && lesson){
        for(const [i,test] of actual.tests.entries()){
          const trial=test.actual || {columns:[],values:[]};
          const check=compareExercise(ex,test.expected,trial);
          if(check.passed && !test.error)continue;
          detail=describeTest(lesson,i+1,sqlText,test,check);
          cmp=check;
          actual=trial;
          expectedData=test.expected;
          break;
        }
      }
      $("wb-exp-count").textContent = `${expectedData.values.length} 行`;
      paintComparison(expectedData,actual,cmp);

      $("wb-act-count").textContent = `${actual.values.length} 行`;
      renderDataTable($("wb-actual-table"), actual, {
        diffCells: cmp.diffCells,
        extraRows: cmp.extraRowIndexes,
        expectedValues: expectedData.values
      });
      renderDataTable($("wb-expected-table"), expectedData, {
        missingRows: cmp.missingRowIndexes
      });

      $("wb-raw-error").hidden = true;

      if (cmp.passed) {
        const firstPass = !rec.passed;
        rec.passed = true;
        updateHintStatus(ex);
        rec.lastRun = { passed: true, statusText: "验收通过", pitfallTags: [] };
        rec.history.push({ runNo: rec.runs, time: timeStr, statusText: "验收通过", sql: sqlText, pitfall: "" });
        const reward = evaluateRewards(ex, rec, firstPass);
        $("wb-xp-reward").textContent = `已获 ${rec.earnedXp || ex.xp} XP`;

        $("wb-status-pill").className = "status-pill passed";
        $("wb-status-pill").textContent = "验收通过";
        $("wb-feedback-wrap").className = "feedback-banner passed";
        const xpText = firstPass
          ? ` 获得 +${reward.gainedXp} XP${reward.bonusNotes.length ? "（含 " + reward.bonusNotes.join("、") + "）" : ""}！`
          : "（复测通过）";
        $("wb-feedback").textContent = `${lesson?"4 组数据均通过":"结果一致"}，原始查询返回 ${actual.values.length} 行。${xpText}`;
        $("wb-jump-diag-btn").hidden = true;
        const allList = getAllExercises();
        const currentIdx = allList.findIndex((item) => item.id === ex.id);
        $("wb-next-ex-btn").hidden = currentIdx < 0 || currentIdx >= allList.length - 1;
        $("wb-diag-list").innerHTML = `
          <div class="diag-item passed">
            <span class="diag-tag">验收通过</span>
            <h4>当前 SQL 已通过全部结果核对</h4>
            <p>可以继续下一题，或对照参考答案看看其他写法。</p>
          </div>
        `;
        $("diag-badge").hidden = true;
        updateStepper(4);
        if (firstPass) {
          launchXpCelebration({
            ex,
            gainedXp: reward.gainedXp,
            bonusNotes: reward.bonusNotes,
            leveledUpTo: reward.leveledUpTo,
            hasNext: currentIdx >= 0 && currentIdx < allList.length - 1
          });
        } else {
          toast("复测通过！");
        }
      } else {
        state.progress.streak = 0;
        const findings = detail ? [detail] : Diagnostics.analyzeMismatch(ex, sqlText, cmp);
        showAdvice(findings[0]?.title,findings[0]?.advice);
        const tags = findings.map((f) => f.tag);
        for (const tag of tags) {
          state.progress.pitfalls[tag] = (state.progress.pitfalls[tag] || 0) + 1;
        }
        rec.lastRun = {
          passed: false, statusText: detail ? "补充验证未通过" : "结果有差异", pitfallTags: tags,
          difference: {
            expectedRows: cmp.expectedCount, actualRows: cmp.actualCount,
            missingRows: cmp.missingRowIndexes.length, extraRows: cmp.extraRowIndexes.length,
            expectedColumns: expectedData.columns, actualColumns: actual.columns,
            orderOnly: Boolean(cmp.orderOnlyIssue), extraTest: detail?.difference
          }
        };
        rec.history.push({ runNo: rec.runs, time: timeStr, statusText: "结果有差异", sql: sqlText, pitfall: tags[0] || "" });

        $("wb-status-pill").className = "status-pill diff";
        $("wb-status-pill").textContent = "结果有差异";
        $("wb-feedback-wrap").className = "feedback-banner diff";
        $("wb-feedback").textContent = `预期 ${cmp.expectedCount} 行，实际返回 ${cmp.actualCount} 行。首要排查：${findings[0]?.tag || "结果差异"}。`;
        if(detail){
          $("wb-status-pill").textContent="补充验证未通过";
          $("wb-feedback").textContent=detail.title+" "+detail.difference;
          $("wb-act-count").textContent=detail.error?"执行报错":`${cmp.actualCount} 行`;
          if(detail.error)$("wb-actual-table").textContent=detail.error;
          one(".diff-head").prepend("补充数据 · ");
        }
        $("wb-jump-diag-btn").hidden = false;
        $("wb-next-ex-btn").hidden = true;

        const diagBox = $("wb-diag-list");
        diagBox.replaceChildren();
        for (const f of findings) {
          const card = document.createElement("div");
          card.className = "diag-item";
          card.innerHTML = `<span class="diag-tag">${escapeHtml(f.tag)}</span><h4>${escapeHtml(f.title)}</h4><p>${escapeHtml(f.advice)}</p>`;
          diagBox.append(card);
        }
        $("diag-badge").textContent = String(findings.length);
        $("diag-badge").hidden = false;
        updateStepper(3);
      }
    } catch (err) {
      state.progress.streak = 0;
      const errInfo = Diagnostics.translateSqlError(err.message);
      showAdvice(errInfo.summary,errInfo.detail);
      state.progress.pitfalls[errInfo.tag] = (state.progress.pitfalls[errInfo.tag] || 0) + 1;
      rec.lastRun = { passed: false, statusText: "语法或执行报错", error: err.message, pitfallTags: [errInfo.tag] };
      rec.history.push({ runNo: rec.runs, time: timeStr, statusText: "执行报错", sql: sqlText, pitfall: errInfo.tag });

      $("wb-act-count").textContent = "执行报错";
      $("wb-actual-table").innerHTML = `<div class="empty-box">SQL 执行失败，请查看「错因排查」中的定位说明。</div>`;
      $("wb-status-pill").className = "status-pill error";
      $("wb-status-pill").textContent = "执行报错";
      $("wb-feedback-wrap").className = "feedback-banner error";
      $("wb-feedback").textContent = `${errInfo.summary} 请查看「错因排查」了解修改方法。`;
      $("wb-jump-diag-btn").hidden = false;
      $("wb-next-ex-btn").hidden = true;

      $("wb-diag-list").innerHTML = `
        <div class="diag-item error">
          <span class="diag-tag">${escapeHtml(errInfo.tag)}</span>
          <h4>${escapeHtml(errInfo.summary)}</h4>
          <p>${escapeHtml(errInfo.detail)}</p>
        </div>
      `;
      $("wb-raw-error").hidden = false;
      $("wb-raw-error-text").textContent = err.message;
      $("diag-badge").textContent = "1";
      $("diag-badge").hidden = false;
      updateStepper(3);
      switchResultTab("diagnose");
    } finally {
      state.running = false;
      if ($("wb-status-pill").classList.contains("passed")) showAdvice("查询通过", "可以继续下一题，或对照参考答案看看其他写法。");
      $("wb-run-btn").disabled = false;
      $("wb-run-label").textContent = "运行 SQL";
      $("wb-scan-bar").classList.remove("running");
      saveProgress();
      renderHistory(ex.id);
      updateGlobalBadges();
    }
  }

  // ==================== 视图 2.5：SQL 实验台 ====================
  function loadLabHistory() {
    try {
      const raw = localStorage.getItem(LAB_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
    } catch (_) {
      return [];
    }
  }

  function saveLabHistory() {
    try {
      localStorage.setItem(LAB_HISTORY_KEY, JSON.stringify(state.labHistory.slice(0, 30)));
    } catch (_) {}
  }

  function openLabIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(LAB_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LAB_IDB_STORE)) {
          db.createObjectStore(LAB_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
  }

  async function persistLabSnapshot(source=state.labSource) {
    const badge = $("lab-persist-badge");
    try {
      if (badge) {
        badge.classList.add("saving");
        badge.textContent = "保存中...";
      }
      const bytes = labSources[source].db.exportBinary();
      const idb = await openLabIdb();
      await new Promise((resolve, reject) => {
        const tx = idb.transaction(LAB_IDB_STORE, "readwrite");
        tx.objectStore(LAB_IDB_STORE).put(bytes, source);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      idb.close();
      if (badge) {
        badge.classList.remove("saving");
        badge.textContent = "已自动保存到本地";
      }
    } catch (_) {
      if (badge) {
        badge.classList.remove("saving");
        badge.textContent = "内存运行模式";
      }
    }
  }

  async function restoreLabSnapshot() {
    let mine, campus, legacy;
    try {
      const idb = await openLabIdb();
      const snapshots = idb.transaction(LAB_IDB_STORE, "readonly").objectStore(LAB_IDB_STORE);
      const get = key => new Promise((resolve,reject)=>{
        const req=snapshots.get(key);
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      [mine,campus]=await Promise.all([get("mine"),get("campus")]);
      if(!mine)legacy=await get("current_db");
      idb.close();
    } catch (_) { $("lab-persist-badge").textContent="内存运行模式"; }
    if(campus)await labSources.campus.db.loadBinary(new Uint8Array(campus));
    else await loadCampusIntoLab();
    const userDb=labSources.mine.db;
    if(mine || legacy)await userDb.loadBinary(new Uint8Array(mine || legacy));
    if(legacy){
      // Keep current_db untouched. Only remove exact, unmodified seed copies from the new database.
      await userDb.removeLegacySamples(Object.values(CAMPUS_TABLES));
      await persistLabSnapshot("mine");
    }
    for(const source of Object.values(labSources))source.count=(await source.db.listTables()).length;
    if(legacy && labSources.mine.count){
      for(const tab of tabsState.tabs)tab.source ??= "mine";
    }
  }

  function updateLabLineNumbers() {
    highlight("lab");
    markPreviousOutput();
    const el = $("lab-sql");
    const count = Math.max(1, el.value.split("\n").length);
    $("lab-line-nums").textContent = Array.from({ length: count }, (_, i) => i + 1).join("\n");
    $("lab-line-nums").scrollTop = el.scrollTop;
  }

  function updateLabRunButtonLabel() {
    const el = $("lab-sql");
    const lbl = $("lab-run-label");
    if (!el || !lbl) return;
    const selected = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0).trim();
    lbl.textContent = selected ? "运行选中" : "运行当前";
  }

  function insertIntoLabEditor(text) {
    const el = $("lab-sql");
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    const nextPos = start + text.length;
    el.selectionStart = el.selectionEnd = nextPos;
    updateLabLineNumbers();
    updateLabRunButtonLabel();
    el.focus();
  }

  function formatLabSqlText(raw) {
    let text = String(raw || "").replace(/\r\n/g, "\n").trim();
    if (!text) return "";
    // Keep keywords and semicolons in comments and quoted identifiers intact.
    const strings = [];
    text = text.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => {
      const idx = strings.length;
      strings.push(m);
      return `__SQL_STR_${idx}__`;
    });

    const keywords = [
      "SELECT", "FROM", "WHERE", "LEFT JOIN", "RIGHT JOIN", "INNER JOIN", "FULL JOIN", "CROSS JOIN", "JOIN",
      "ON", "GROUP BY", "HAVING", "ORDER BY", "LIMIT", "OFFSET", "UNION ALL", "UNION",
      "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM", "CREATE TABLE", "DROP TABLE",
      "ALTER TABLE", "ADD COLUMN", "CREATE VIEW", "AS", "AND", "OR", "NOT", "IN", "IS NULL",
      "IS NOT NULL", "DISTINCT", "COUNT", "SUM", "AVG", "MAX", "MIN", "ROUND", "CASE", "WHEN", "THEN", "ELSE", "END", "DESC", "ASC"
    ];
    for (const kw of keywords) {
      const pattern = new RegExp(`\\b${kw.replace(/\s+/g, "\\s+")}\\b`, "gi");
      text = text.replace(pattern, kw);
    }

    text = text
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .replace(/\b(FROM|WHERE|LEFT JOIN|RIGHT JOIN|INNER JOIN|JOIN|GROUP BY|HAVING|ORDER BY|LIMIT|VALUES|SET)\b/g, "\n$1")
      .replace(/\n{2,}/g, "\n")
      .replace(/;\s*/g, ";\n")
      .trim();

    return text.replace(/__SQL_STR_(\d+)__/g, (_, i) => strings[Number(i)] || "");
  }

  function exportCsvFile(columns, values, filename) {
    const esc = (v) => {
      if (v === null || v === undefined) return "";
      const s = String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [columns.map(esc).join(","), ...values.map((row) => row.map(esc).join(","))];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function buildMarkdownTable(columns, values) {
    const esc = (v) => (v === null || v === undefined ? "NULL" : String(v).replace(/\|/g, "\\|").replace(/\r?\n/g, " "));
    const head = `| ${columns.map(esc).join(" | ")} |`;
    const sep = `| ${columns.map(() => "---").join(" | ")} |`;
    const rows = values.slice(0, 100).map((r) => `| ${r.map(esc).join(" | ")} |`);
    return [head, sep, ...rows].join("\n");
  }

  function detectChartableResult(columns, values) {
    if (!columns || columns.length < 2 || !values || values.length < 2 || values.length > 30) return null;
    let numColIdx = -1;
    for (let c = 1; c < columns.length; c += 1) {
      const valid = values.every((row) => row[c] !== null && row[c] !== "" && Number.isFinite(Number(row[c])));
      if (valid) {
        numColIdx = c;
        break;
      }
    }
    if (numColIdx < 0) return null;
    const items = values.map((row) => ({
      label: row[0] === null || row[0] === undefined ? "(NULL)" : String(row[0]),
      value: Number(row[numColIdx])
    }));
    const maxAbs = Math.max(...items.map((it) => Math.abs(it.value)), 1);
    return {
      labelCol: columns[0],
      valueCol: columns[numColIdx],
      items,
      maxAbs
    };
  }

  function recordLabHistory(entry) {
    state.labHistory.unshift({
      source: state.labSource,
      id: `lh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      ...entry
    });
    if (state.labHistory.length > 30) state.labHistory.length = 30;
    saveLabHistory();
    renderLabHistory();
  }

  function renderLabHistory() {
    const box = $("lab-history-box");
    const badge = $("lab-history-count");
    if (badge) badge.textContent = String(state.labHistory.length);
    if (!box) return;
    if (!state.labHistory.length) {
      box.innerHTML = `<div class="empty-box">还没有执行记录。运行任意 SQL 后，这里会记录最近 30 条语句，方便一键回填或重跑。</div>`;
      return;
    }
    box.replaceChildren();
    const toolbar = document.createElement("div");
    toolbar.className = "lab-hist-toolbar";
    toolbar.innerHTML = `<span>最近 ${state.labHistory.length} 条 SQL 执行记录（自动保存在本机）</span><button class="btn-xs subtle" type="button" id="lab-clear-history-btn">清空历史</button>`;
    toolbar.querySelector("#lab-clear-history-btn").addEventListener("click", () => {
      state.labHistory = [];
      saveLabHistory();
      renderLabHistory();
      toast("已清空实验台执行历史");
    });
    box.append(toolbar);

    for (const h of state.labHistory) {
      const row = document.createElement("div");
      row.className = `lab-hist-item ${h.ok ? "" : "err"}`;
      row.innerHTML = `
        <div class="lab-hist-main">
          <pre class="lab-hist-sql">${escapeHtml(h.sql)}</pre>
          <div class="lab-hist-meta">
            <span class="tab-badge ${h.ok ? "ok" : "error"}">${h.ok ? "成功" : "报错"}</span>
            <span>${labSources[h.source]?.name || "旧记录"}</span>
            <span>${escapeHtml(h.summary || "")}</span>
            <span>${escapeHtml(h.time || "")}</span>
          </div>
        </div>
        <div class="lab-hist-actions">
          <button class="btn-xs hist-fill" type="button">在新标签打开</button>
          <button class="btn-xs hist-rerun" type="button">立即重跑</button>
        </div>
      `;
      row.querySelector(".hist-fill").addEventListener("click", () => {
        newQuery(h.sql,"历史查询",h.source);
        $("lab-sql").focus();
        toast("已回填到 SQL 编辑器");
      });
      row.querySelector(".hist-rerun").addEventListener("click", () => {
        newQuery(h.sql,"历史查询",h.source);
        runLabSql(h.sql);
      });
      box.append(row);
    }
  }

  function labContextAttachment() {
    const tables = state.labTables || [];
    const ddlSummary = tables.length
      ? tables
          .map((t) => `-- 表 ${t.name}（${t.rowCount} 行）\n${(t.createSql || "").trim()};`)
          .join("\n\n")
      : "（当前实验台为空库，尚未建表）";
    const currentSql = $("lab-sql").value.trim();
    const shareSql = sql => /\b(?:INSERT|REPLACE)\s+(?:OR\s+\w+\s+)?INTO\b/i.test(sql)
      ? "（含写入数据，已省略本段 SQL）" : sql;
    const error = state.labLastError;

    const contextDoc = [
      `【SQL 实验台 · ${labSources[state.labSource].name}】`,
      currentSql ? `当前编辑器里的 SQL：\n${shareSql(currentSql)}` : "当前编辑器为空",
      error ? `最近一次报错信息：${error.message}` : "",
      error && error.sql !== currentSql ? `报错时执行的 SQL：\n${shareSql(error.sql)}` : "",
      "表结构 DDL：",
      ddlSummary
    ]
      .filter(Boolean)
      .join("\n");

    const attName = `实验台库表上下文(${tables.length}表).sql`;
    const sizeLabel = `${Math.max(1, Math.round(contextDoc.length / 1024))} KB`;
    return { name: attName, kind: "text", sizeLabel, textContent: contextDoc,
      labSource: state.labSource, schema: tables.map(({name, columns}) => ({name, columns})) };
  }

  function switchLabTab(tabName) {
    document.querySelectorAll(".lab-tab").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabName));
    document.querySelectorAll(".lab-pane").forEach((pane) => pane.classList.toggle("active", pane.id === `lab-pane-${tabName}`));
    if (tabName === "browse" || tabName === "output") layoutResults();
  }

  async function refreshLabSchema(highlightTables = []) {
    try {
      const source=state.labSource;
      const tables = await state.labDb.listTables();
      if(source!==state.labSource)return;
      labSources[source].count=tables.length;
      updateLabSourceButtons();
      for(const t of tables){
        const campus=source==="campus" && CAMPUS_TABLES[t.name];
        if(campus?.columns?.join()===t.columns.map(c=>c.name).join())t.columnNotes=campus.columnNotes;
      }
      state.labTables = tables;
      $("lab-table-count-tag").textContent = `${tables.length} 张表`;
      $("nav-lab-pill").textContent = `${tables.length} 表`;

      const list = $("lab-table-list");
      if (!tables.length) {
        list.innerHTML = `<div class="lab-empty-db">${ico("Database",24)}暂无数据表
          <button type="button" class="plain">${source==="mine"?"导入文件":"恢复内置教务表"}</button></div>`;
        list.querySelector("button").onclick=() => $(source==="mine"?"lab-file-input":"lab-load-school-btn").click();
        $("tree-empty").hidden=true;
        return;
      }
      list.replaceChildren();
      const highlightSet = new Set(highlightTables);
      for (const t of tables) {
        const item = document.createElement("div");
        const isJustImported = highlightSet.has(t.name);
        item.className = `lab-table-item ${state.labActiveTable === t.name ? "active" : ""} ${isJustImported ? "just-imported" : ""}`;
        item.innerHTML = `
          <div class="lab-table-head">
            <span>${escapeHtml(t.name)}</span>
            <span class="muted-tag">${t.rowCount} 行</span>
          </div>
          <div class="lab-table-cols">
            ${t.columns
              .map(
                (c) =>
                  `<button type="button" class="lab-col-tag clickable" data-col="${escapeHtml(c.name)}" title="点击插入字段名 ${escapeHtml(c.name)} (${escapeHtml(c.type)})">${c.pk ? "🔑 " : ""}${escapeHtml(c.name)}</button>`
              )
              .join("")}
          </div>
          <div class="lab-table-actions">
            <button type="button" class="lab-table-act-btn" data-act="select" title="生成 SELECT 查询">查表</button>
            <button type="button" class="lab-table-act-btn" data-act="struct" title="查看字段类型与建表 DDL">结构</button>
            <button type="button" class="lab-table-act-btn" data-act="insert-name" title="把表名插到 SQL 光标处">插表名</button>
            <button type="button" class="lab-table-act-btn danger" data-act="drop" title="删除此表">删表</button>
          </div>
        `;
        item.querySelector(".lab-table-head").addEventListener("dblclick", () => browseLabTable(t.name));
        item.querySelectorAll(".lab-col-tag.clickable").forEach((colBtn) => {
          colBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            insertIntoLabEditor(colBtn.dataset.col);
            toast(`已插入字段：${colBtn.dataset.col}`);
          });
        });
        item.querySelector('[data-act="select"]').addEventListener("click", (ev) => {
          ev.stopPropagation();
          const q = `SELECT * FROM "${t.name.replace(/"/g, '""')}" LIMIT 50;`;
          newQuery(q,t.name);
          runLabSql(q);
        });
        item.querySelector('[data-act="struct"]').addEventListener("click", async (ev) => {
          ev.stopPropagation();
          await showLabTableStructure(t.name);
        });
        item.querySelector('[data-act="insert-name"]').addEventListener("click", (ev) => {
          ev.stopPropagation();
          insertIntoLabEditor(t.name);
          toast(`已插入表名：${t.name}`);
        });
        item.querySelector('[data-act="drop"]').addEventListener("click", async (ev) => {
          ev.stopPropagation();
          const ok = await openConfirmDialog({
            title: "确认删除数据表",
            message: `确定要从实验台删除表「${t.name}」（共 ${t.rowCount} 行数据）吗？删除后无法撤销。`,
            confirmText: "确认删表"
          });
          if (!ok) return;
          await state.labDb.runStatements(`DROP TABLE IF EXISTS "${t.name.replace(/"/g, '""')}";`);
          if (state.labActiveTable === t.name) {
            state.labActiveTable = null;
            $("lab-browse-name").textContent = "未选表";
            $("lab-browse-bar").hidden = true;
            resetBrowseLayout();
            $("lab-browse-box").innerHTML = `<div class="empty-box">该表已删除，请选择其他表浏览。</div>`;
            $("lab-structure-box").innerHTML = `<div class="empty-box">点击左侧任意一张表名查看字段结构与建表 DDL。</div>`;
          }
          await refreshLabSchema();
          await persistLabSnapshot();
          toast(`已删除表：${t.name}`);
        });
        decorateTable(item,t);
        list.append(item);
      }
      filterTables();
    } catch (err) {
      toast(`读取表目录失败：${err.message}`);
    }
  }

  async function renderLabTableStructure(tableName) {
    const box = $("lab-structure-box");
    if (!box) return;
    try {
      const info = await state.labDb.getTableSchema(tableName);
      box.replaceChildren();
      const head = document.createElement("div");
      head.className = "lab-struct-head";
      head.innerHTML = `
        <h4>${escapeHtml(info.name)} <span class="muted-tag">${info.columns.length} 列 · ${info.rowCount} 行</span></h4>
        <div class="editor-tools">
          <button class="btn-xs" type="button" data-act="copy-ddl">复制 DDL</button>
          <button class="btn-xs" type="button" data-act="to-editor">载入 DDL 到编辑器</button>
        </div>
      `;
      head.querySelector('[data-act="copy-ddl"]').addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(`${info.createSql};`);
          toast(`已复制 ${info.name} 的建表语句`);
        } catch (_) {
          toast("剪贴板写入受限，可点右侧载入编辑器复制");
        }
      });
      head.querySelector('[data-act="to-editor"]').addEventListener("click", () => {
        newQuery(`${info.createSql};`,`${tableName} 建表`);
        toast("已载入建表 DDL 到编辑器");
      });
      box.append(head);

      const tableWrap = document.createElement("div");
      tableWrap.className = "table-scroll compact";
      renderDataTable(tableWrap, {
        columns: ["序号", "字段名", "数据类型", "主键", "非空", "默认值"],
        values: info.columns.map((c, idx) => [
          idx + 1,
          c.name,
          c.type,
          c.pk ? "PRIMARY KEY" : "-",
          c.notnull ? "NOT NULL" : "可空",
          c.dflt_value === null || c.dflt_value === undefined ? "-" : String(c.dflt_value)
        ])
      });
      box.append(tableWrap);

      const ddlPre = document.createElement("pre");
      ddlPre.className = "lab-ddl-pre";
      ddlPre.textContent = `${info.createSql};`;
      box.append(ddlPre);
    } catch (err) {
      box.innerHTML = `<div class="diag-item error"><span class="diag-tag">读取结构失败</span><h4>${escapeHtml(err.message)}</h4></div>`;
    }
  }

  async function showLabTableStructure(tableName) {
    state.labActiveTable = tableName;
    await refreshLabSchema();
    $("lab-browse-name").textContent = tableName;
    await renderLabTableStructure(tableName);
    switchLabTab("structure");
  }

  async function loadLabBrowsePage() {
    if (!state.labActiveTable) return;
    const offset = state.labBrowsePage * state.labBrowsePageSize;
    const data = await state.labDb.previewTable(
      state.labActiveTable,
      state.labBrowsePageSize,
      offset,
      state.labBrowseSearch
    );
    state.labBrowseTotal = data.totalRows;
    const bar = $("lab-browse-bar");
    if (bar) bar.hidden = false;
    const startRow = data.totalRows ? offset + 1 : 0;
    const endRow = Math.min(offset + data.values.length, data.totalRows);
    $("lab-browse-range").textContent = state.labBrowseSearch
      ? `筛选命中 ${data.totalRows} 行 · 显示 ${startRow}-${endRow}`
      : `共 ${data.totalRows} 行 · 显示 ${startRow}-${endRow}`;
    $("lab-browse-prev").disabled = state.labBrowsePage <= 0;
    $("lab-browse-next").disabled = endRow >= data.totalRows;
    $("lab-browse-search-clear").hidden = !state.labBrowseSearch;
    const box = $("lab-browse-box");
    resetBrowseLayout();
    renderDataTable(box, data);
    prepareResultTable(box.querySelector("table"), {browse:true, offset});
    layoutResultTable(box, box.clientWidth);
  }

  async function browseLabTable(tableName, { resetSearch = true } = {}) {
    state.labActiveTable = tableName;
    state.labBrowsePage = 0;
    if (resetSearch) {
      state.labBrowseSearch = "";
      if ($("lab-browse-search")) $("lab-browse-search").value = "";
    }
    await refreshLabSchema();
    $("lab-browse-name").textContent = tableName;
    await loadLabBrowsePage();
    await renderLabTableStructure(tableName);
    switchLabTab("browse");
  }

  async function runLabSql(sqlOverride = null, { mysqlCompat = false } = {}) {
    let sqlText = sqlOverride;
    let isSelectionRun = false;
    if (sqlText === null) {
      const el = $("lab-sql");
      const selected = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0).trim();
      if (selected) {
        sqlText = selected;
        isSelectionRun = true;
      } else {
        sqlText = currentStatement(el.value,el.selectionStart);
      }
    }
    if (!sqlText.trim()) {
      toast("请先输入要执行的 SQL 语句");
      return;
    }
    const submittedText=$("lab-sql").value;
    const tStart = performance.now();
    try {
      const results = await state.labDb.runStatements(sqlText, { mysqlCompat });
      const totalMs = (performance.now() - tStart).toFixed(1);
      state.labLastError = null;
      const outBox = $("lab-output-box");
      outBox.replaceChildren();
      let hasWriteOp = false;

      for (const [idx, item] of results.entries()) {
        const block = document.createElement("div");
        block.className = "lab-res-block";
        const head = document.createElement("div");
        head.className = "lab-res-head";
        const chartInfo = item.type === "query" ? detectChartableResult(item.columns, item.values) : null;
        const countLabel =
          item.type === "query"
            ? `${item.values.length}${item.truncated ? "+" : ""} 行`
            : `影响 ${item.changes} 行`;
        head.innerHTML = `
          <span class="lab-res-sql">#${idx + 1} ${escapeHtml(item.sql)}</span>
          <span class="lab-res-meta">
            <span class="lab-res-time">${item.durationMs ?? 0} ms</span>
            <span class="muted-tag">${countLabel}</span>
            ${item.type === "query" && item.values.length ? '<button class="btn-xs" type="button" data-act="csv">CSV</button><button class="btn-xs" type="button" data-act="md">复制表格</button>' : ""}
            ${chartInfo ? '<button class="btn-xs" type="button" data-act="chart">柱状图</button>' : ""}
          </span>
        `;
        block.append(head);

        if (item.type === "query") {
          const wrap = document.createElement("div");
          wrap.className = "table-scroll compact";
          renderDataTable(wrap, { columns: item.columns, values: item.values });
          block.append(wrap);

          head.querySelector('[data-act="csv"]')?.addEventListener("click", () => {
            exportCsvFile(item.columns, item.values, `query-result-${idx + 1}.csv`);
            toast("已导出查询结果为 CSV 文件");
          });
          head.querySelector('[data-act="md"]')?.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(buildMarkdownTable(item.columns, item.values));
              toast("已复制 Markdown 表格到剪贴板");
            } catch (_) {
              toast("剪贴板写入受限，请改用导出 CSV");
            }
          });
          if (chartInfo) {
            const chartEl = document.createElement("div");
            chartEl.className = "lab-res-chart";
            chartEl.hidden = true;
            chartEl.innerHTML = `
              <div class="lab-chart-title">统计图预览：${escapeHtml(chartInfo.labelCol)} × ${escapeHtml(chartInfo.valueCol)}</div>
              ${chartInfo.items
                .map((it) => {
                  const pct = Math.max(2, Math.round((Math.abs(it.value) / chartInfo.maxAbs) * 100));
                  return `
                    <div class="lab-chart-row">
                      <span class="lab-chart-label" title="${escapeHtml(it.label)}">${escapeHtml(it.label)}</span>
                      <div class="lab-chart-track"><div class="lab-chart-bar" style="width:${pct}%"></div></div>
                      <span class="lab-chart-val">${escapeHtml(String(it.value))}</span>
                    </div>
                  `;
                })
                .join("")}
            `;
            block.append(chartEl);
            const chartBtn = head.querySelector('[data-act="chart"]');
            chartBtn.addEventListener("click", () => {
              const showChart = chartEl.hidden;
              chartEl.hidden = !showChart;
              wrap.hidden = showChart;
              if (!showChart) layoutResults();
              chartBtn.textContent = showChart ? "看表格" : "柱状图";
            });
          }
        } else {
          hasWriteOp = true;
          const note = document.createElement("div");
          note.className = "lab-exec-note";
          note.textContent = `执行成功（受影响行数：${item.changes} · 耗时 ${item.durationMs ?? 0} ms）`;
          block.append(note);
        }
        outBox.append(block);
      }

      $("lab-status-pill").className = "status-pill passed";
      $("lab-status-pill").textContent = `${isSelectionRun ? "选中片段" : "执行"}成功 · ${results.length} 条 · ${totalMs}ms`;
      if (unlockAchievement("lab_explorer")) {
        updateGlobalBadges();
      }
      switchLabTab("output");
      recordLabHistory({
        ok: true,
        sql: sqlText.trim(),
        summary: `${results.length} 条语句 · ${totalMs}ms`
      });
      enhanceResults(outBox);
      rememberOutput(submittedText);
      if (hasWriteOp) {
        await refreshLabSchema();
        await persistLabSnapshot();
        if (state.labActiveTable && state.labTables.some((t) => t.name === state.labActiveTable)) {
          await loadLabBrowsePage();
          await renderLabTableStructure(state.labActiveTable);
        }
      }
    } catch (err) {
      const totalMs = (performance.now() - tStart).toFixed(1);
      const errMsg = String(err.message || err);
      state.labLastError = { sql: sqlText.trim(), message: errMsg };
      const translated =
        typeof Diagnostics?.translateSqlError === "function"
          ? Diagnostics.translateSqlError(errMsg, { scene: "lab" })
          : null;
      $("lab-status-pill").className = "status-pill error";
      $("lab-status-pill").textContent = "执行报错";
      const outBox = $("lab-output-box");
      outBox.innerHTML = `
        <div class="diag-item error">
          <span class="diag-tag">${escapeHtml(translated?.tag || "SQL 执行报错")}</span>
          <h4>${escapeHtml(translated?.summary || errMsg)}</h4>
          <p>${escapeHtml(translated?.detail || "请检查表名、字段名拼写与 SQL 语法；如果是 MySQL 导出脚本，建议通过上方「导入 .sql」自动兼容转换。")}</p>
          <code class="lab-import-err-sql">SQLite 原始报错：${escapeHtml(errMsg)}</code>
          <div class="lab-err-actions">
            <button class="btn-xs" type="button" id="lab-err-ask-ai">带着表结构和这条报错问 AI 助教</button>
          </div>
        </div>
      `;
      outBox.querySelector("#lab-err-ask-ai")?.addEventListener("click", () => {
        openDock(true);
        $("ai-include-lab").checked = true;
        if (!$("ai-input").value.trim()) $("ai-input").value = "这条 SQL 为什么会报错？请指出原因和修改方法。";
      });
      locateError(sqlText,errMsg,outBox);
      rememberOutput(submittedText);
      recordLabHistory({
        ok: false,
        sql: sqlText.trim(),
        summary: `${errMsg.slice(0, 60)} · ${totalMs}ms`
      });
      switchLabTab("output");
    }
  }

  async function decodeSqlFile(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return { text: new TextDecoder("utf-16le").decode(bytes), encoding: "UTF-16 LE" };
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return { text: new TextDecoder("utf-16be").decode(bytes), encoding: "UTF-16 BE" };
    }
    const hasUtf8Bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    try {
      const strictUtf8 = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return { text: strictUtf8, encoding: hasUtf8Bom ? "UTF-8 (BOM)" : "UTF-8" };
    } catch (_) {
      try {
        const gbkText = new TextDecoder("gb18030").decode(bytes);
        return { text: gbkText, encoding: "GBK / GB18030" };
      } catch (__) {
        return { text: new TextDecoder("utf-8").decode(bytes), encoding: "UTF-8" };
      }
    }
  }

  function renderLabImportReport(batch) {
    const outBox = $("lab-output-box");
    outBox.replaceChildren();

    const totalExecuted = batch.reports.reduce((s, r) => s + r.executedCount, 0);
    const totalInserted = batch.reports.reduce((s, r) => s + r.insertedRows, 0);
    const totalErrors = batch.reports.reduce((s, r) => s + r.errors.length, 0);
    const createdTables = [...new Set(batch.reports.flatMap((r) => r.createdTables))];
    const allNotices = [];
    for (const r of batch.reports) {
      for (const n of r.notices) {
        const tagged = batch.reports.length > 1 ? `[${r.fileName}] ${n}` : n;
        if (!allNotices.includes(tagged)) allNotices.push(tagged);
      }
    }

    const tone = totalErrors === 0 ? "ok" : totalExecuted > 0 ? "warn" : "err";
    const statusLabel =
      totalErrors === 0
        ? `导入完成（共 ${batch.reports.length} 个脚本）`
        : totalExecuted > 0
          ? `部分成功（${totalErrors} 条语句未执行）`
          : "导入失败";

    const card = document.createElement("div");
    card.className = `lab-import-card ${tone}`;

    const head = document.createElement("div");
    head.className = "lab-import-head";
    head.innerHTML = `
      <div class="lab-import-title">
        <span class="status-pill ${tone === "ok" ? "passed" : tone === "warn" ? "waiting" : "error"}">${escapeHtml(statusLabel)}</span>
        <span>${batch.reports.length === 1 ? escapeHtml(batch.reports[0].fileName) : `批量导入 ${batch.reports.length} 个 SQL 文件`}</span>
      </div>
      <div class="editor-tools">
        <button class="btn-xs" type="button" data-action="load-cleaned-sql">载入转换后 SQL 到编辑器</button>
      </div>
    `;
    card.append(head);

    const stats = document.createElement("div");
    stats.className = "lab-import-stats";
    stats.innerHTML = `
      <div class="lab-import-stat"><span>新建 / 覆盖表</span><strong>${createdTables.length} 张</strong></div>
      <div class="lab-import-stat"><span>成功执行语句</span><strong>${totalExecuted} 条</strong></div>
      <div class="lab-import-stat"><span>写入数据行</span><strong>${totalInserted} 行</strong></div>
      <div class="lab-import-stat"><span>报错语句</span><strong>${totalErrors} 条</strong></div>
    `;
    card.append(stats);

    const body = document.createElement("div");
    body.className = "lab-import-body";

    if (createdTables.length) {
      const tablesRow = document.createElement("div");
      tablesRow.className = "lab-import-tables";
      const label = document.createElement("span");
      label.className = "lab-import-tables-label";
      label.textContent = "点表名直接浏览数据：";
      tablesRow.append(label);
      for (const name of createdTables) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "lab-table-chip";
        chip.textContent = name;
        chip.addEventListener("click", () => browseLabTable(name));
        tablesRow.append(chip);
      }
      body.append(tablesRow);
    }

    const fileList = document.createElement("div");
    fileList.className = "lab-import-file-list";
    for (const r of batch.reports) {
      const row = document.createElement("div");
      row.className = "lab-import-file-row";
      row.innerHTML = `
        <span class="lab-import-file-name">${escapeHtml(r.fileName)}</span>
        <span class="lab-import-file-meta">
          <span class="muted-tag">${escapeHtml(r.encoding || "UTF-8")}</span>
          <span>执行 ${r.executedCount}/${r.totalStatements} 条</span>
          <span>写入 ${r.insertedRows} 行</span>
          ${r.errors.length ? `<span class="tab-badge error">${r.errors.length} 处报错</span>` : `<span class="tab-badge ok">无报错</span>`}
        </span>
      `;
      fileList.append(row);
    }
    body.append(fileList);

    if (allNotices.length) {
      const details = document.createElement("details");
      details.className = "lab-import-details";
      details.innerHTML = `
        <summary>MySQL 兼容自动转换与跳过项（${allNotices.length} 条说明）</summary>
        <ul>${allNotices.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>
      `;
      body.append(details);
    }

    const allErrors = batch.reports.flatMap((r) => r.errors.map((e) => ({ fileName: r.fileName, ...e })));
    if (allErrors.length) {
      const errDetails = document.createElement("details");
      errDetails.className = "lab-import-details err";
      errDetails.open = true;
      errDetails.innerHTML = `
        <summary>未执行成功的语句详情（${allErrors.length} 条）</summary>
        <ul>${allErrors
          .map(
            (e) =>
              `<li><strong>${escapeHtml(e.fileName)} #${e.index}</strong>：${escapeHtml(e.message)}${
                e.sql ? `<code class="lab-import-err-sql">${escapeHtml(e.sql)}</code>` : ""
              }</li>`
          )
          .join("")}</ul>
      `;
      body.append(errDetails);
    }

    card.append(body);
    outBox.append(card);

    const queryResults = batch.reports.flatMap((r) => r.queryResults || []);
    for (const [idx, q] of queryResults.entries()) {
      const block = document.createElement("div");
      block.className = "lab-res-block";
      const headEl = document.createElement("div");
      headEl.className = "lab-res-head";
      headEl.innerHTML = `<span class="lab-res-sql">查询 #${idx + 1} ${escapeHtml(q.sql)}</span><span class="muted-tag">${q.values.length} 行</span>`;
      const wrap = document.createElement("div");
      wrap.className = "table-scroll compact";
      renderDataTable(wrap, { columns: q.columns, values: q.values });
      block.append(headEl, wrap);
      outBox.append(block);
    }
    if (queryResults.length) enhanceResults(outBox);

    head.querySelector('[data-action="load-cleaned-sql"]').addEventListener("click", () => {
      const combined = batch.reports
        .map((r) => `-- === ${r.fileName} (${r.encoding || "UTF-8"}) ===\n${r.cleanedSql}`)
        .join("\n\n");
      newQuery(combined,"导入脚本");
      toast("已将兼容转换后的 SQL 载入编辑器");
    });
  }

  async function importLabFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const dbFiles = files.filter((f) => /\.(db|sqlite|sqlite3)$/i.test(f.name));
    const sqlFiles = files.filter((f) => /\.(sql|txt)$/i.test(f.name));
    const unsupported = files.filter((f) => !/\.(db|sqlite|sqlite3|sql|txt)$/i.test(f.name));

    if (!dbFiles.length && !sqlFiles.length) {
      toast("仅支持导入 .sql / .txt 脚本或 .db / .sqlite 数据库文件");
      return;
    }
    if (unsupported.length) {
      toast(`已忽略不支持的文件：${unsupported.map((f) => f.name).join("、")}`);
    }

    try {
      if (dbFiles.length) {
        const dbFile = dbFiles[dbFiles.length - 1];
        const buf = await dbFile.arrayBuffer();
        if(labSources.mine.count && !await openConfirmDialog({title:"替换我的库",message:`载入 ${dbFile.name} 将替换「我的库」中的 ${labSources.mine.count} 张表。内置库保持不变。`,confirmText:"替换我的库"}))return;
        await labSources.mine.db.loadBinary(new Uint8Array(buf));
        newQuery("",dbFile.name,"mine");
        resetLabBrowser();
        await refreshLabSchema();
        await persistLabSnapshot("mine");
        $("lab-status-pill").className = "status-pill passed";
        $("lab-status-pill").textContent = `已导入 ${dbFile.name}`;
        if (!sqlFiles.length) {
          const tables = state.labTables || [];
          $("lab-output-box").innerHTML = `<div class="lab-import-card ok"><div class="lab-import-head"><div class="lab-import-title"><span class="status-pill passed">SQLite 库已载入</span><span>${escapeHtml(dbFile.name)}</span></div></div><div class="lab-import-body"><div class="lab-exec-note">成功读取 ${tables.length} 张表，双击表名查看数据。</div></div></div>`;
          switchLabTab("output");
          toast(`成功导入数据库文件：${dbFile.name}（${tables.length} 张表）`);
          return;
        }
      }

      if (sqlFiles.length) {
        const reports = [];
        for (const file of sqlFiles) {
          const { text, encoding } = await decodeSqlFile(file);
          const report = await labSources.mine.db.importSqlScript(text, {
            fileName: file.name,
            mysqlCompat: true
          });
          reports.push({ ...report, encoding });
        }

        const totalExecuted = reports.reduce((s, r) => s + r.executedCount, 0);
        const totalInserted = reports.reduce((s, r) => s + r.insertedRows, 0);
        const totalErrors = reports.reduce((s, r) => s + r.errors.length, 0);
        const createdTables = [...new Set(reports.flatMap((r) => r.createdTables))];

        if(createdTables.length && totalErrors===0){
          const target=createdTables[0];
          newQuery(`SELECT * FROM "${target.replace(/"/g,'""')}" LIMIT 20;`,target,"mine");
        }else if(state.labSource!=="mine")newQuery("","导入脚本","mine");
        resetLabBrowser();
        renderLabImportReport({ reports });
        await refreshLabSchema(createdTables);
        await persistLabSnapshot("mine");
        if (totalExecuted > 0 && unlockAchievement("lab_explorer")) {
          updateGlobalBadges();
        }
        switchLabTab("output");

        if (totalErrors === 0) {
          $("lab-status-pill").className = "status-pill passed";
          $("lab-status-pill").textContent = `导入成功 · ${createdTables.length} 表 / ${totalInserted} 行`;
          toast(`导入成功：${sqlFiles.length} 个 SQL 文件，写入 ${totalInserted} 行数据`);
        } else if (totalExecuted > 0) {
          $("lab-status-pill").className = "status-pill waiting";
          $("lab-status-pill").textContent = `部分导入 · ${totalErrors} 处报错`;
          toast(`导入部分完成：成功 ${totalExecuted} 条，${totalErrors} 条报错，请查看报告详情`);
        } else {
          $("lab-status-pill").className = "status-pill error";
          $("lab-status-pill").textContent = "导入失败";
          toast(`导入失败：${reports[0]?.errors?.[0]?.message || "请检查 SQL 语法"}`);
        }
      }
    } catch (err) {
      $("lab-status-pill").className = "status-pill error";
      $("lab-status-pill").textContent = "导入失败";
      $("lab-output-box").innerHTML = `<div class="diag-item error"><span class="diag-tag">文件导入失败</span><h4>${escapeHtml(err.message)}</h4><p>请确认导入的是有效的 .sql 脚本或 SQLite .db 文件。</p></div>`;
      switchLabTab("output");
      toast(`导入失败：${err.message}`);
    }
  }

  async function loadCampusIntoLab(event) {
    if(event && labSources.campus.count && !await openConfirmDialog({title:"恢复内置教务表",message:"将恢复内置库的五张教务表，保留其他表。我的库不受影响。",confirmText:"恢复"})) return;
    const stmts = [];
    for (const t of Object.values(CAMPUS_TABLES)) {
      stmts.push(`DROP TABLE IF EXISTS ${t.name};`);
      stmts.push(`CREATE TABLE ${t.name} (${t.schema});`);
      for (const row of t.values) {
        const vals = row.map((v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`)).join(", ");
        stmts.push(`INSERT INTO ${t.name} VALUES (${vals});`);
      }
    }
    await labSources.campus.db.runStatements(stmts.join("\n"));
    if(event)newQuery("SELECT * FROM student LIMIT 10;","教务库","campus");
    resetLabBrowser();
    await refreshLabSchema();
    await persistLabSnapshot("campus");
    $("lab-status-pill").className = "status-pill passed";
    $("lab-status-pill").textContent = "已载入教务 5 表";
    if(event) toast("已将校园教务 5 张表导入实验台");
  }

  function addCreateTableRow(name = "", type = "TEXT", pk = false) {
    const row = document.createElement("div");
    row.className = "ct-col-row";
    row.innerHTML = `
      <input class="ct-col-name" type="text" placeholder="字段名，如 stu_id" value="${escapeHtml(name)}">
      <select class="ct-col-type">
        <option value="INTEGER" ${type === "INTEGER" ? "selected" : ""}>INTEGER（整数）</option>
        <option value="TEXT" ${type === "TEXT" ? "selected" : ""}>TEXT（文本）</option>
        <option value="REAL" ${type === "REAL" ? "selected" : ""}>REAL（小数）</option>
      </select>
      <label class="ct-pk-label"><input class="ct-col-pk" type="checkbox" ${pk ? "checked" : ""}>主键</label>
      <button class="btn-xs subtle ct-del-btn" type="button">删除</button>
    `;
    row.querySelector(".ct-del-btn").addEventListener("click", () => row.remove());
    $("ct-columns-wrap").append(row);
  }

  // ==================== 视图 3：AI 助教 ====================
  function renderMarkdownHtml(mdText) {
    const lines = String(mdText || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let inCode = false;
    let codeLang = "";
    let codeBuf = [];
    let listType = null;

    const closeList = () => {
      if (listType) {
        out.push(listType === "ul" ? "</ul>" : "</ol>");
        listType = null;
      }
    };

    const formatInline = (txt) => {
      const placeholders = [];
      let safe = escapeHtml(txt).replace(/`([^`]+)`/g, (_, code) => {
        const idx = placeholders.length;
        placeholders.push(`<code>${code}</code>`);
        return `@@CODE_${idx}@@`;
      });
      safe = safe
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
      return safe.replace(/@@CODE_(\d+)@@/g, (_, idx) => placeholders[Number(idx)] || "");
    };

    for (const line of lines) {
      if (line.trim().startsWith("```")) {
        closeList();
        if (!inCode) {
          inCode = true;
          codeLang = line.trim().slice(3).trim();
          codeBuf = [];
        } else {
          const label = codeLang === "json-exercise" ? "结构化题库模板" : codeLang || "SQL / 代码";
          out.push(`<pre class="md-code" data-lang="${escapeHtml(label)}"><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
          inCode = false;
          codeLang = "";
          codeBuf = [];
        }
        continue;
      }
      if (inCode) {
        codeBuf.push(line);
        continue;
      }

      const trimmed = line.trim();
      if (!trimmed) {
        closeList();
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        closeList();
        out.push("<hr>");
        continue;
      }
      const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        closeList();
        const level = Math.min(4, heading[1].length);
        out.push(`<h${level}>${formatInline(heading[2])}</h${level}>`);
        continue;
      }
      if (trimmed.startsWith(">")) {
        closeList();
        out.push(`<blockquote>${formatInline(trimmed.slice(1).trim())}</blockquote>`);
        continue;
      }
      const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
      if (ulMatch) {
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          out.push("<ul>");
        }
        out.push(`<li>${formatInline(ulMatch[1])}</li>`);
        continue;
      }
      const olMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
      if (olMatch) {
        const num = Number(olMatch[1]);
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          out.push(Number.isFinite(num) && num > 1 ? `<ol start="${num}">` : "<ol>");
        }
        const valAttr = Number.isFinite(num) ? ` value="${num}"` : "";
        out.push(`<li${valAttr}>${formatInline(olMatch[2])}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${formatInline(trimmed)}</p>`);
    }
    if (inCode && codeBuf.length) {
      out.push(`<pre class="md-code"><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
    }
    closeList();
    return out.join("");
  }

  function extractGeneratedExercise(text) {
    const match = String(text || "").match(/```json-exercise\s*([\s\S]*?)```/i);
    if (!match) return null;
    try {
      return JSON.parse(match[1].trim());
    } catch (_) {
      return null;
    }
  }

  // ==================== LatticeLoader 点阵加载器（原生 DOM 版） ====================
  const LATTICE_PATTERNS = {
    arrow: { 3: { cells: [1, 2, 3, 0, 1, 2, 1, 2, 3], loop: 7.2, scale: 1 } },
    dots: { 3: { cells: [0, 1, 2, 0, 1, 2, 0, 1, 2], loop: 3, scale: 2.4 } },
    ripple: { 3: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], loop: 4.8, scale: 1.5 } },
    spiral: { 3: { cells: [0, 1, 2, 7, 8, 3, 6, 5, 4], loop: 9, scale: 1.2, lit: 0.35 } },
    orbit: {
      3: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], loop: 8, scale: 1.2 },
      4: { cells: [0, 1, 2, 3, 11, null, null, 4, 10, null, null, 5, 9, 8, 7, 6], loop: 6, scale: 1.2, lit: 0.45 }
    },
    snake: {
      3: { cells: [0, 1, 2, 5, 4, 3, 6, 7, 8], loop: 9, scale: 1, lit: 0.35 },
      4: { cells: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12], loop: 16, scale: 1, lit: 0.25 }
    },
    sweep: { 4: { cells: [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6], loop: 5, scale: 1, lit: 0.45 } },
    spin: { 4: { cells: [0, 0, 1, 1, 0, 0, 1, 1, 3, 3, 2, 2, 3, 3, 2, 2], loop: 4, scale: 1.6, lit: 0.35 } },
    rain: { 4: { cells: [0, 2, 1, 3, 1, 3, 2, 4, 2, 4, 3, 5, 3, 5, 4, 6], loop: 4, scale: 1.2, lit: 0.35 } },
    pulse: { 4: { cells: [2, 1, 1, 2, 1, 0, 0, 1, 1, 0, 0, 1, 2, 1, 1, 2], loop: 2.4, scale: 2.5, lit: 0.45 } }
  };
  const LATTICE_MARKS = {
    3: { done: [2, 3, 5, 7], error: [0, 2, 4, 6, 8] },
    4: { done: [7, 8, 10, 13], error: [0, 3, 5, 6, 9, 10, 12, 15] }
  };

  function formatLatticeTime(ds) {
    const safe = Math.max(0, Math.floor(ds || 0));
    return safe < 600
      ? `${(safe / 10).toFixed(1)}s`
      : `${Math.floor(safe / 600)}m ${((safe % 600) / 10).toFixed(1)}s`;
  }

  function resolveLatticePattern(pattern, grid) {
    const named = LATTICE_PATTERNS[pattern];
    return (named && named[grid]) || LATTICE_PATTERNS[grid === 4 ? "sweep" : "orbit"][grid];
  }

  function createLatticeLoader(options = {}) {
    const opts = {
      grid: 3,
      pattern: "orbit",
      shape: "round",
      color: "#2563eb",
      doneColor: "#0d9488",
      errorColor: "#e11d48",
      cellSize: 5,
      gap: 2,
      fontSize: 13,
      step: 90,
      idleOpacity: 0.18,
      glow: true,
      showTimer: true,
      label: "思考中",
      doneLabel: "已完成",
      errorLabel: "调用失败",
      idleLabel: "助教待命",
      status: "idle",
      elapsedMs: null,
      ...options
    };

    const n = opts.grid === 4 ? 4 : 3;
    const pat = resolveLatticePattern(opts.pattern, n);
    const marks = LATTICE_MARKS[n];
    const d = opts.step * pat.scale;
    const cycle = Math.round(pat.loop * d);

    const root = document.createElement("span");
    root.setAttribute("role", "status");
    root.className = "lattice-loader";
    root.dataset.shape = opts.shape;
    if (opts.glow) root.dataset.glow = "";
    root.style.setProperty("--ll-n", String(n));
    root.style.setProperty("--ll-cell", `${opts.cellSize}px`);
    root.style.setProperty("--ll-gap", `${opts.gap}px`);
    root.style.setProperty("--ll-font", `${opts.fontSize}px`);
    root.style.setProperty("--ll-color", opts.color);
    root.style.setProperty("--ll-idle", String(opts.idleOpacity));
    root.style.setProperty("--ll-glow", opts.color);
    root.style.setProperty("--ll-cycle", `${cycle}ms`);

    const gridEl = document.createElement("span");
    gridEl.className = "lattice-loader__grid";
    gridEl.setAttribute("aria-hidden", "true");

    const runLayer = document.createElement("span");
    runLayer.className = "lattice-loader__layer lattice-loader__run";
    const markLayer = document.createElement("span");
    markLayer.className = "lattice-loader__layer lattice-loader__mark";
    const markCells = [];

    pat.cells.forEach((unit, idx) => {
      const runCell = document.createElement("span");
      runCell.className = "lattice-loader__cell";
      if (unit == null) {
        runCell.dataset.hole = "";
      } else {
        if (pat.lit && pat.lit !== 0.62) runCell.dataset.lit = String(Math.round(pat.lit * 100));
        runCell.style.animationDelay = `${Math.round(unit * d)}ms`;
      }
      runLayer.append(runCell);

      const markCell = document.createElement("span");
      markCell.className = "lattice-loader__cell";
      markLayer.append(markCell);
      markCells.push(markCell);
    });

    gridEl.append(runLayer, markLayer);

    const labelWrap = document.createElement("span");
    labelWrap.className = "lattice-loader__label";
    labelWrap.setAttribute("aria-hidden", "true");

    const textNodes = {
      idle: document.createElement("span"),
      working: document.createElement("span"),
      done: document.createElement("span"),
      error: document.createElement("span")
    };
    Object.entries(textNodes).forEach(([key, node]) => {
      node.className = "lattice-loader__text";
      labelWrap.append(node);
    });
    textNodes.idle.textContent = opts.idleLabel;
    textNodes.working.textContent = opts.label;
    textNodes.done.textContent = opts.doneLabel;
    textNodes.error.textContent = opts.errorLabel;

    const timerEl = document.createElement("span");
    timerEl.className = "lattice-loader__timer";
    timerEl.setAttribute("aria-hidden", "true");
    timerEl.textContent = "0.0s";

    const srEl = document.createElement("span");
    srEl.className = "lattice-loader__sr";

    root.append(gridEl, labelWrap);
    if (opts.showTimer) root.append(timerEl);
    root.append(srEl);

    let timerId = null;
    let startedAt = 0;
    let lastDs = 0;
    let currentStatus = "";

    const stopTimer = () => {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
    };

    const paintTime = (ds) => {
      lastDs = Math.max(0, Math.floor(ds || 0));
      timerEl.textContent = formatLatticeTime(lastDs);
    };

    const applyMark = (markType) => {
      const activeSet = new Set(marks[markType] || marks.done);
      const markColor = markType === "error" ? opts.errorColor : opts.doneColor;
      root.style.setProperty("--ll-mark", markColor);
      root.style.setProperty("--ll-mark-glow", markColor);
      markCells.forEach((cell, idx) => {
        if (activeSet.has(idx)) cell.dataset.on = "";
        else delete cell.dataset.on;
      });
    };

    const update = (next = {}) => {
      if (next.idleLabel != null) textNodes.idle.textContent = next.idleLabel;
      if (next.label != null) textNodes.working.textContent = next.label;
      if (next.doneLabel != null) textNodes.done.textContent = next.doneLabel;
      if (next.errorLabel != null) textNodes.error.textContent = next.errorLabel;

      const status = next.status || currentStatus || "idle";
      const statusChanged = status !== currentStatus;
      currentStatus = status;
      root.dataset.status = status;

      Object.entries(textNodes).forEach(([key, node]) => {
        if (key === status) node.dataset.active = "";
        else delete node.dataset.active;
      });

      if (status === "done" || status === "error") {
        applyMark(status);
        stopTimer();
        if (typeof next.elapsedMs === "number") {
          paintTime(Math.round(next.elapsedMs / 100));
        }
        srEl.textContent = `${status === "done" ? textNodes.done.textContent : textNodes.error.textContent} ${timerEl.textContent}`;
      } else if (status === "working") {
        if (typeof next.startedAt === "number") {
          startedAt = next.startedAt;
        } else if (statusChanged || !startedAt) {
          startedAt = performance.now();
        }
        if (typeof next.elapsedMs === "number") {
          paintTime(Math.floor(next.elapsedMs / 100));
        } else {
          paintTime(Math.floor((performance.now() - startedAt) / 100));
        }
        if (!timerId && opts.showTimer) {
          timerId = setInterval(() => {
            paintTime(Math.floor((performance.now() - startedAt) / 100));
          }, 100);
        }
        srEl.textContent = `${textNodes.working.textContent}，进行中`;
      } else {
        stopTimer();
        startedAt = 0;
        paintTime(0);
        srEl.textContent = textNodes.idle.textContent;
      }
    };

    update({
      status: opts.status,
      elapsedMs: opts.elapsedMs,
      startedAt: opts.startedAt
    });

    return {
      el: root,
      update,
      destroy: stopTimer
    };
  }

  let aiRuntimeLattice = null;
  let activeBubbleLattice = null;
  let activePendingRefs = null;
  let activeAiAbortController = null;
  let isAiStreaming = false;

  function setAiComposerGenerating(generating) {
    isAiStreaming = Boolean(generating);
    const sendBtn = $("ai-send-btn");
    const stopBtn = $("ai-stop-btn");
    if (sendBtn) {
      sendBtn.disabled = isAiStreaming;
      sendBtn.hidden = isAiStreaming;
    }
    if (stopBtn) {
      stopBtn.hidden = !isAiStreaming;
      stopBtn.disabled = !isAiStreaming;
    }
  }

  function stopActiveAiGeneration() {
    if (!activeAiAbortController) return false;
    const ctrl = activeAiAbortController;
    activeAiAbortController = null;
    ctrl.abort();
    const stopBtn = $("ai-stop-btn");
    if (stopBtn) stopBtn.disabled = true;
    return true;
  }

  function setAiRuntimeStatus({ phase = "idle" } = {}) {
    const headBadge = $("ai-head-badge");
    if (headBadge) headBadge.classList.toggle("is-working", phase === "connecting" || phase === "streaming");
  }

  function renderAttachmentBar() {
    const bar = $("ai-attachment-bar");
    const listEl = $("ai-attachment-list");
    if (!state.aiAttachments.length) {
      bar.hidden = true;
      listEl.replaceChildren();
      return;
    }
    bar.hidden = false;
    listEl.replaceChildren();
    state.aiAttachments.forEach((att, idx) => {
      const chip = document.createElement("span");
      chip.className = "att-chip";
      const label = document.createElement("span");
      label.className = "att-chip-name";
      label.textContent = `${att.name} (${att.sizeLabel})`;
      label.title = `${att.name} (${att.sizeLabel})`;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "att-chip-remove";
      removeBtn.setAttribute("aria-label", `移除 ${att.name}`);
      removeBtn.title = `移除 ${att.name}`;
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        state.aiAttachments.splice(idx, 1);
        renderAttachmentBar();
      });
      chip.append(label, removeBtn);
      listEl.append(chip);
    });
  }

  function getThreadExercise(thread) {
    if (!thread?.exerciseId) return null;
    return getAllExercises().find((e) => e.id === thread.exerciseId) || null;
  }

  function exerciseChatSql(ex) {
    if (!ex) return "";
    if (ex.id === state.currentExerciseId) return $("wb-sql").value;
    return drafts[ex.id] ?? (getExProgress(ex.id).lastSql || ex.starter || "");
  }

  function renderThreadTabs() {
    const active = getActiveThread();
    if (dockViews.has(state.view)) {
      const ex = getThreadExercise(active);
      const topic = $("dock-topic");
      const context = ex ? `${ex.code || "自建"} · ${ex.title}` : isLabChat(active) ? labQueryLabel(visibleQuery) : "";
      topic.textContent = context || active.title;
      topic.title = [context, active.title].filter(Boolean).join(" · ");
    }
    const nameEl = $("ai-active-thread-name");
    if (nameEl) {
      nameEl.textContent = active.title;
      nameEl.title = active.title;
    }
    const countEl = $("ai-history-count");
    if (countEl) countEl.textContent = String(state.aiThreads.length);
    const recent = $("ai-recent-list");
    recent.replaceChildren();
    for (const thread of [...state.aiThreads].sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,6)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "plain";
      btn.title = thread.title;
      btn.setAttribute("aria-current", String(thread.id === active.id));
      btn.innerHTML = `${ico("MessagesSquare",15)}<span>${escapeHtml(thread.title)}</span>`;
      btn.onclick = () => switchAiThread(thread.id);
      recent.append(btn);
    }
    if ($("ai-history-modal") && !$("ai-history-modal").hidden) {
      renderHistoryModalList();
    }
  }

  function renameAiThread(threadId) {
    const target = state.aiThreads.find((t) => t.id === threadId);
    if (!target) return;
    const nextName = prompt("请输入新的会话名称：", target.title);
    if (nextName === null) return;
    const trimmed = nextName.trim();
    if (!trimmed) {
      toast("会话名称不能为空");
      return;
    }
    target.title = trimmed;
    target.autoTitle = false;
    saveAiThreads();
    renderThreadTabs();
    toast(`已重命名为：${trimmed}`);
  }

  function renderHistoryModalList() {
    const listEl = $("ai-history-list");
    if (!listEl) return;
    const kw = ($("ai-history-search")?.value || "").trim().toLowerCase();
    const active = getActiveThread();
    const inDock = dockViews.has(state.view);
    const filtered = state.aiThreads.filter((t) => {
      const draft = inDock ? draftLabel(t) : "";
      if (inDock && !draft && !t.messages.some(m => m.meta !== "系统提示")) return false;
      if (!kw) return true;
      if (t.title.toLowerCase().includes(kw) || draft.toLowerCase().includes(kw)) return true;
      const query = labQueryFor(t);
      if (query && labQueryLabel(query).toLowerCase().includes(kw)) return true;
      if (getThreadExercise(t)?.title.toLowerCase().includes(kw)) return true;
      return t.messages.some((m) => String(m.text || "").toLowerCase().includes(kw));
    }).sort((a,b) => b.updatedAt - a.updatedAt);

    $("ai-history-count").textContent = String(filtered.length);
    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-box">${kw ? "没有匹配的历史会话。" : "暂无历史对话"}</div>`;
      return;
    }

    listEl.replaceChildren();
    for (const thread of filtered) {
      const ex = getThreadExercise(thread);
      const msgCount = thread.messages.filter((m) => m.meta !== "系统提示").length;
      const timeText = thread.updatedAt
        ? new Date(thread.updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        : "";
      const modeLabel = AIService.MODES[thread.mode]?.short || "自由对话";
      const query = labQueryFor(thread);
      const context = ex ? (ex.isCustom ? `[自建] ${ex.title}` : `#${ex.code} ${ex.title}`) : query ? labQueryLabel(query) : "";
      const draft = inDock ? draftLabel(thread) : "";

      const item = document.createElement(inDock ? "summary" : "div");
      item.className = `history-session-item ${thread.id === active.id ? "active" : ""}`;
      item.innerHTML = `
        <div class="history-session-main">
          <div class="history-session-title">
            <span>${escapeHtml(!msgCount && draft ? draft : thread.title)}</span>
            ${draft ? '<span class="hist-draft">草稿</span>' : ""}
            ${thread.id === active.id ? '<span class="badge-blue">当前</span>' : ""}
          </div>
          <div class="history-session-meta">
            <span>${escapeHtml(context || modeLabel)}</span>
            ${context && !inDock ? `<span>${escapeHtml(modeLabel)}</span>` : ""}
            <span>${msgCount} 条对话</span>
            <span>${escapeHtml(timeText)}</span>
          </div>
        </div>
        ${inDock ? `${ico("ChevronDown",16)}<button class="btn-xs hist-resume" type="button">继续对话</button>` : `<div class="history-session-actions">
          <button class="btn-xs hist-rename" type="button">重命名</button>
          <button class="btn-xs subtle hist-del" type="button">删除</button>
        </div>`}
      `;
      if (inDock) {
        const details = document.createElement("details");
        details.append(item);
        item.querySelector(".hist-resume").onclick = (event) => {
          event.preventDefault();
          resumeDockThread(thread);
        };
        details.addEventListener("toggle", () => {
          if (!details.open || details.childElementCount > 1) return;
          for (const m of thread.messages) {
            if (m.meta === "系统提示") continue;
            const row = document.createElement("div");
            row.className = "history-message";
            if (m.role === "assistant") row.innerHTML = renderMarkdownHtml(m.text);
            else row.textContent = m.text;
            details.append(row);
          }
          if (draft) {
            const row = document.createElement("div");
            row.className = "history-message";
            row.textContent = `草稿 · ${draft}`;
            details.append(row);
          }
        });
        listEl.append(details);
        continue;
      }
      item.addEventListener("click", () => {
        switchAiThread(thread.id);
        $("ai-history-modal").hidden = true;
      });
      item.querySelector(".hist-rename").addEventListener("click", (e) => {
        e.stopPropagation();
        renameAiThread(thread.id);
      });
      item.querySelector(".hist-del").addEventListener("click", async (e) => {
        e.stopPropagation();
        await deleteAiThread(thread.id);
      });
      listEl.append(item);
    }
  }

  function openAiHistoryModal() {
    $("ai-history-search").value = "";
    $("ai-history-modal").hidden = false;
    renderHistoryModalList();
    $("ai-history-search").focus();
  }

  function switchAiThread(threadId) {
    const target = state.aiThreads.find((t) => t.id === threadId);
    if (!target) return;
    if (isAiStreaming && target.id !== state.activeThreadId) {
      stopActiveAiGeneration();
    }
    state.activeThreadId = target.id;
    if (target.mode && AIService.MODES[target.mode]) {
      state.aiMode = target.mode;
    }
    saveAiThreads();
    renderAssistantContext();
  }

  function startNewAiThread({ exerciseId = "", mode = "chat", title = "", labQueryId, autoTitle = false } = {}) {
    if (isAiStreaming) {
      stopActiveAiGeneration();
    }
    const ex = exerciseId ? getAllExercises().find((e) => e.id === exerciseId) || null : null;
    const count = state.aiThreads.length + 1;
    const nextTitle =
      title ||
      (ex ? `${ex.isCustom ? "[自建] " : "#" + ex.code + " "}${ex.title.slice(0, 10)}` : `自由对话 ${count}`);
    const thread = createAiThread(ex ? ex.id : "", mode, nextTitle);
    thread.autoTitle = autoTitle;
    if (labQueryId) thread.labQueryId = labQueryId;
    state.aiThreads.unshift(thread);
    state.activeThreadId = thread.id;
    state.aiMode = mode;
    saveAiThreads();
    if (state.view === "assistant") renderAssistantContext();
    return thread;
  }

  async function deleteAiThread(threadId) {
    const idx = state.aiThreads.findIndex((t) => t.id === threadId);
    if (idx < 0) return;
    const target = state.aiThreads[idx];
    const isOnlyOne = state.aiThreads.length === 1;
    const confirmed = await openConfirmDialog({
      title: isOnlyOne ? "确认重置会话" : "确认删除会话",
      message: isOnlyOne
        ? `当前仅剩「${target.title}」一个会话，确认清空其中的全部聊天记录并重置为空白对话吗？`
        : `确定要删除历史会话「${target.title}」吗？删除后其中的本地聊天记录将无法恢复。`,
      confirmText: isOnlyOne ? "确认清空" : "确认删除"
    });
    if (!confirmed) return;
    if (isAiStreaming && target.id === state.activeThreadId) {
      stopActiveAiGeneration();
    }

    if (state.aiThreads.length === 1) {
      const fresh = createAiThread("", "chat", "自由对话 1");
      state.aiThreads = [fresh];
      state.activeThreadId = fresh.id;
      state.aiMode = "chat";
      saveAiThreads();
      renderAssistantContext();
      toast("已清空并重置当前会话");
      return;
    }
    state.aiThreads.splice(idx, 1);
    if (state.activeThreadId === threadId) {
      const next = state.aiThreads[Math.min(idx, state.aiThreads.length - 1)];
      state.activeThreadId = next.id;
      if (next.mode && AIService.MODES[next.mode]) state.aiMode = next.mode;
    }
    saveAiThreads();
    renderAssistantContext();
    toast("已删除会话");
  }

  const QUICK_PROMPTS = {
    chat: [
      "INNER JOIN 和 LEFT JOIN 有什么区别？",
      "分组后筛选，为什么要用 HAVING？",
      "怎么查出没有选课的学生？"
    ],
    tutor: [
      "先不给答案，帮我梳理解题步骤",
      "结果行数不对，应该从哪里查起？",
      "帮我分析这条 SQL 的执行顺序"
    ],
    generate: [
      "用教务表出一道多表连接题",
      "出一道涉及 NULL 的易错题",
      "用学生成绩出一道分组统计题"
    ],
    grade: [
      "帮我检查 SQL 是否符合题目要求",
      "哪些数据可能让这条 SQL 出错？",
      "帮我给这段 SQL 打分并写评语"
    ]
  };

  // Unsent text and attachments stay in memory, separate from saved history.
  const composerDrafts = new WeakMap();
  let composerThread = null;
  function draftLabel(thread) {
    const draft = thread === composerThread ? {text:$("ai-input").value, files:state.aiAttachments} : composerDrafts.get(thread);
    return draft?.text.trim() || draft?.files.map(file => file.name).join("、") || "";
  }
  function renderAssistantContext() {
    const thread = getActiveThread();
    if (thread !== composerThread) {
      if (composerThread) composerDrafts.set(composerThread,{text:$("ai-input").value, files:state.aiAttachments});
      const draft = composerDrafts.get(thread);
      $("ai-input").value = draft?.text || "";
      state.aiAttachments = draft?.files || [];
      composerThread = thread;
      renderAttachmentBar();
    }
    if (thread.mode && AIService.MODES[thread.mode]) {
      state.aiMode = thread.mode;
    } else {
      state.aiMode = "chat";
    }
    const ex = getThreadExercise(thread);
    const labChat = isLabChat(thread);
    $("ai-lab-context").hidden = !labChat;
    $("ai-exercise-context").hidden = !ex;
    one("#ai-exercise-context span").textContent = ex && dockViews.has(state.view) && (state.view !== "workbench" || ex.id !== state.currentExerciseId)
      ? "附带原题、该题的 SQL 和验收结果" : "附带题目、当前 SQL 和验收结果";
    $("ai-guidance").hidden = !["chat","tutor"].includes(state.aiMode);
    $("ai-guidance").value = thread.guidance ?? (state.aiMode === "tutor" ? "step" : "");
    if (labChat) $("ai-lab-source").textContent = labSources[state.labSource].name;
    const rec = ex ? getExProgress(ex.id) : null;
    const modeInfo = AIService.MODES[state.aiMode] || AIService.MODES.chat;
    const connected = AIService.isConnected();
    const cfg = AIService.loadConfig();

    document.querySelectorAll("#ai-mode-list .ai-mode-card").forEach((b) => {
      const selected = b.dataset.mode === state.aiMode;
      b.classList.toggle("active", selected);
      b.setAttribute("aria-pressed", String(selected));
    });

    $("ai-exercise-select").value = ex ? ex.id : "";
    const modeBadge = $("ai-head-badge");
    modeBadge.setAttribute("aria-label", modeInfo.label);
    modeBadge.title = `${modeInfo.label} · ${modeInfo.desc}`;
    $("ai-input").placeholder = labChat ? "想问这段 SQL 的哪一部分？" : modeInfo.placeholder;
    $("ai-offline-notice").hidden = connected;
    const connPill = $("ai-conn-pill");
    if (connPill) {
      connPill.className = `ai-conn-pill ${connected ? "online" : "offline"}`;
      connPill.textContent = connected ? "已配置模型" : "离线模式";
    }
    renderThreadTabs();

    // 填充聊天框旁边的模型切换下拉框
    const modelSel = $("ai-model-select");
    modelSel.replaceChildren();
    const pool = cfg.selectedModels?.length
      ? [...cfg.selectedModels]
      : cfg.model
      ? [cfg.model]
      : [];
    if (cfg.model && !pool.includes(cfg.model)) pool.unshift(cfg.model);
    if (!pool.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = connected ? "默认模型" : "未配置模型";
      modelSel.append(opt);
    } else {
      for (const m of pool) {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        modelSel.append(opt);
      }
      modelSel.value = cfg.model || pool[0];
    }

    const preview = $("ai-context-preview");
    preview.replaceChildren();
    preview.hidden = !ex;
    one(".ai-topic-actions").hidden = !ex;
    if (ex) {
      preview.innerHTML = `<p>${escapeHtml(ex.requirement)}</p>
        <div>当前 SQL <span>${rec.lastRun ? escapeHtml(rec.lastRun.statusText) : "尚未运行"}</span></div>
        <pre class="ctx-sql"></pre>`;
      const sql = exerciseChatSql(ex);
      const code = preview.querySelector("pre");
      if (window.CodeMirror?.runMode && sql.length < 60000) CodeMirror.runMode(sql,"text/x-sql",code);
      else code.textContent = sql;
    }

    const qp = $("ai-quick-prompts");
    qp.replaceChildren();
    const prompts = labChat ? [
      "帮我检查当前 SQL 的写法",
      "解释这段 SQL 的执行顺序",
      "根据表结构，帮我梳理表之间的关系"
    ] : [...QUICK_PROMPTS[state.aiMode]];
    if (ex && state.aiMode === "generate") prompts[0] = "围绕这道题的考点再出一道同难度的题";
    for (const [i,text] of prompts.entries()) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quick-prompt-btn";
      btn.innerHTML = `${ico(["Lightbulb","ScanSearch","FileCode2"][i],17)}<span>${escapeHtml(text)}</span>${ico("ArrowUpRight",15)}`;
      btn.addEventListener("click", () => {
        const input = $("ai-input");
        input.value = input.value.trim() ? `${input.value.trimEnd()}\n${text}` : text;
        input.focus();
        input.setSelectionRange(input.value.length,input.value.length);
      });
      qp.append(btn);
    }

    if (!thread.messages.length) {
      thread.messages.push(makeWelcomeMessage(ex));
      saveAiThreads();
    }
    renderChatMessages();
  }

  function renderChatMessages() {
    const box = $("ai-messages");
    const thread = getActiveThread();
    if (activeBubbleLattice) {
      activeBubbleLattice.destroy();
      activeBubbleLattice = null;
    }
    activePendingRefs = null;
    const quick = $("ai-quick-prompts");
    box.after(quick);
    box.replaceChildren();
    const messages = thread.messages;
    const empty = messages.every(m => m.meta === "系统提示");
    if (empty) {
      const ex = getThreadExercise(thread);
      const heading = {chat:"今天想问点什么？",tutor:"这道题卡在哪一步？",generate:"想练哪个知识点？",grade:"一起检查你的 SQL"};
      const welcome = document.createElement("div");
      welcome.className = "ai-welcome";
      welcome.innerHTML = `${assistantPortrait()}<h2>${isLabChat(thread) ? "这段 SQL 想怎么改？" : heading[thread.mode] || heading.chat}</h2>
        ${ex && state.view === "assistant" ? `<p>${escapeHtml(ex.title)}</p>` : ""}`;
      if (ex && state.view === "workbench" && ex.id === state.currentExerciseId) {
        welcome.insertAdjacentHTML("beforeend", '<div id="advice" hidden></div>');
        if ($("wb-status-pill").matches(".diff,.error")) {
          showAdvice(one("#wb-diag-list h4")?.textContent,one("#wb-diag-list p")?.textContent);
        }
      }
      welcome.append(quick);
      box.append(welcome);
      box.scrollTop = 0;
      return;
    }
    for (const [index,m] of messages.entries()) {
      if (m.meta === "系统提示") {
        if (index > 0) {
          const note = document.createElement("small");
          note.className = "ai-context-note";
          note.textContent = m.text;
          box.append(note);
        }
        continue;
      }
      const div = document.createElement("div");
      div.className = `msg-bubble ${m.role}`;
      if (m.role === "assistant") {
        if (m.pending) div.classList.add("is-pending");
        const metaEl = document.createElement("div");
        metaEl.className = "msg-meta";
        metaEl.textContent = m.meta || "AI 助教";
        div.append(metaEl);

        let strip = null;
        let latticeInst = null;
        if (m.lattice) {
          strip = document.createElement("div");
          const st = m.lattice.status || "done";
          const isStopped = Boolean(m.lattice.stopped);
          strip.className = `msg-thinking-strip ${isStopped ? "is-stopped" : st === "done" ? "is-done" : st === "error" ? "is-error" : ""}`;
          latticeInst = createLatticeLoader({
            grid: 3,
            pattern: m.lattice.pattern || "orbit",
            shape: "round",
            color: "#2563eb",
            doneColor: isStopped ? "#d97706" : "#0d9488",
            errorColor: "#e11d48",
            cellSize: 5,
            gap: 2,
            fontSize: 12.5,
            step: 85,
            idleOpacity: 0.18,
            glow: true,
            showTimer: true,
            label: m.lattice.label || "正在思考并组织回答",
            doneLabel: m.lattice.doneLabel || "已完成思考",
            errorLabel: m.lattice.errorLabel || "响应失败",
            status: st,
            elapsedMs: typeof m.lattice.elapsedMs === "number" ? m.lattice.elapsedMs : undefined,
            startedAt: m.lattice.startedAt
          });
          if (st === "working") {
            activeBubbleLattice = latticeInst;
          } else {
            latticeInst.destroy();
          }
          strip.append(latticeInst.el);
          if (m.lattice.tokenSummary) {
            const tok = document.createElement("span");
            tok.className = "msg-thinking-token";
            tok.textContent = m.lattice.tokenSummary;
            strip.append(tok);
          }
          div.append(strip);
        }

        const bodyEl = document.createElement("div");
        bodyEl.className = "md-body";
        if (m.text) {
          bodyEl.innerHTML = renderMarkdownHtml(m.text);
          div.append(bodyEl);
        } else if (m.pending) {
          bodyEl.hidden = true;
          div.append(bodyEl);
        }

        if (m.pending) {
          activePendingRefs = { msg: m, div, metaEl, strip, latticeInst, bodyEl };
        }

        if (!m.pending) decorateTutorReply(div, bodyEl, m, thread, index === messages.length - 1);
      } else {
        div.innerHTML = `<div class="msg-meta">${escapeHtml(m.meta)}</div><div>${escapeHtml(m.text)}</div>`;
      }
      div.insertAdjacentHTML("afterbegin",m.role==="user" ? avatar("0") : assistantPortrait());
      box.append(div);
    }
    box.scrollTop = box.scrollHeight;
  }

  async function handleAiSubmit(event) {
    event.preventDefault();
    if (isAiStreaming) {
      toast("AI 正在输出中，请先点击「暂停输出」再发送新问题");
      return;
    }
    const text = $("ai-input").value.trim();
    if (!text) return;
    const thread = getActiveThread();
    const plan = prepareTutorRequest(thread, text);
    const attNames = state.aiAttachments.map((item) => item.name).join("、");
    const userLabel = attNames ? `${text}\n[附件：${attNames}]` : text;
    const guidanceLabel = plan.params.guidance !== undefined && $("ai-guidance").selectedOptions[0]?.label;
    const modeShort = guidanceLabel || AIService.MODES[state.aiMode]?.short || "自由对话";
    thread.messages.push({ role: "user", meta: `我 · ${modeShort}`, text: userLabel, task: plan.params.task,
      source: plan.source, schemaSignature: plan.signature && homeworkText(text) ? plan.signature : undefined });
    if (thread.autoTitle || /^新对话|^对话 \d+|^默认对话|^自由对话 \d+/.test(thread.title)) {
      thread.title = text.replace(/\s+/g, " ").slice(0, 14) + (text.length > 14 ? "…" : "");
      thread.autoTitle = false;
    }
    thread.updatedAt = Date.now();
    $("ai-input").value = "";

    const isOnline = AIService.isConnected();
    const activeModelName = $("ai-model-select").value || AIService.loadConfig().model || "默认模型";
    const modePatternMap = {
      chat: "orbit",
      tutor: "ripple",
      generate: "spiral",
      grade: "snake"
    };
    const modePattern = modePatternMap[state.aiMode] || "orbit";
    const startedPerf = performance.now();
    const startedAt = Date.now();

    const assistantMsg = {
      role: "assistant",
      pending: true,
      meta: isOnline ? `AI 助教 · ${activeModelName}` : "本地整理",
      text: "",
      lattice: {
        status: "working",
        pattern: modePattern,
        label: isOnline ? "正在连接模型并思考" : "正在打包题目与 SQL 上下文",
        doneLabel: isOnline ? "回复完成，用时" : "离线上下文已整理",
        errorLabel: "请求中止，耗时",
        startedAt: startedPerf
      }
    };
    thread.messages.push(assistantMsg);
    saveAiThreads();
    renderThreadTabs();
    renderChatMessages();
    setAiRuntimeStatus({
      phase: "connecting",
      model: isOnline ? activeModelName : "离线模式",
      elapsedMs: 0,
      chars: 0
    });

    const timer = setInterval(() => {
      if (isOnline) {
        setAiRuntimeStatus({
          phase: assistantMsg.text ? "streaming" : "connecting",
          model: activeModelName,
          elapsedMs: Date.now() - startedAt,
          chars: assistantMsg.text.length
        });
      }
    }, 250);

    const abortCtrl = new AbortController();
    activeAiAbortController = abortCtrl;
    setAiComposerGenerating(true);
    try {
      if (!isOnline) {
        // 离线模式短暂展示点阵思考动效，让上下文打包反馈清晰可见
        await new Promise((resolve, reject) => {
          if (abortCtrl.signal.aborted) {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
            return;
          }
          const tid = setTimeout(() => {
            abortCtrl.signal.removeEventListener("abort", onAbortOffline);
            resolve();
          }, 460);
          const onAbortOffline = () => {
            clearTimeout(tid);
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          };
          abortCtrl.signal.addEventListener("abort", onAbortOffline, { once: true });
        });
      }

      const res = await sendTutorRequest(plan, thread, assistantMsg,
        {
          signal: abortCtrl.signal,
          onStatus: (status) => setAiRuntimeStatus(status),
          onChunk: (partial) => {
            if (abortCtrl.signal.aborted) return;
            assistantMsg.meta = `AI 助教 · ${$("ai-model-select").value || "生成中"}`;
            assistantMsg.text = partial;
            if (assistantMsg.lattice) {
              assistantMsg.lattice.label = "正在流式输出回答";
            }
            if (activePendingRefs && activePendingRefs.msg === assistantMsg) {
              activePendingRefs.metaEl.textContent = assistantMsg.meta;
              activePendingRefs.latticeInst?.update({ status: "working", label: "正在流式输出回答" });
              activePendingRefs.bodyEl.hidden = false;
              activePendingRefs.bodyEl.innerHTML = renderMarkdownHtml(partial);
              const box = $("ai-messages");
              box.scrollTop = box.scrollHeight;
            } else {
              renderChatMessages();
            }
          }
        }
      );
      const totalElapsed = Date.now() - startedAt;
      if (res.aborted || abortCtrl.signal.aborted) {
        const partialText = res.message || assistantMsg.text || "";
        const stoppedSummary = partialText ? `已保留 ${partialText.length} 字` : "未输出正文";
        assistantMsg.pending = false;
        assistantMsg.meta = `AI 助教 · ${res.model || activeModelName}（已暂停输出）`;
        assistantMsg.text = partialText || "已手动暂停本次输出。";
        assistantMsg.lattice = {
          status: "done",
          stopped: true,
          pattern: modePattern,
          doneLabel: "已暂停输出，用时",
          elapsedMs: totalElapsed,
          tokenSummary: stoppedSummary
        };
        if (activePendingRefs && activePendingRefs.msg === assistantMsg) {
          activePendingRefs.div.classList.remove("is-pending");
          activePendingRefs.metaEl.textContent = assistantMsg.meta;
          activePendingRefs.strip?.classList.add("is-stopped");
          activePendingRefs.latticeInst?.el.style.setProperty("--ll-mark", "#d97706");
          activePendingRefs.latticeInst?.el.style.setProperty("--ll-mark-glow", "#d97706");
          activePendingRefs.latticeInst?.update({
            status: "done",
            doneLabel: assistantMsg.lattice.doneLabel,
            elapsedMs: totalElapsed
          });
          if (activePendingRefs.strip) {
            let tok = activePendingRefs.strip.querySelector(".msg-thinking-token");
            if (!tok) {
              tok = document.createElement("span");
              tok.className = "msg-thinking-token";
              activePendingRefs.strip.append(tok);
            }
            tok.textContent = stoppedSummary;
          }
          activePendingRefs.bodyEl.hidden = false;
          activePendingRefs.bodyEl.innerHTML = renderMarkdownHtml(assistantMsg.text);
        }
        setAiRuntimeStatus({ phase: "stopped", model: activeModelName, elapsedMs: totalElapsed, chars: partialText.length });
        toast("已暂停 AI 输出，已生成内容已保留");
      } else {
        const tokenNote = res.usage ? ` · ${res.usage.total} tokens` : "";
        const tokenSummary = res.usage
          ? `Token ${res.usage.prompt}↑ / ${res.usage.completion}↓ · 共 ${res.usage.total}`
          : res.connected && res.message
            ? `共 ${res.message.length} 字`
            : "";
        assistantMsg.pending = false;
        assistantMsg.meta = res.connected ? `AI 助教 · ${res.model}${tokenNote}` : res.local ? "错题本" : "本地整理";
        assistantMsg.noActions = Boolean(plan.params.task);
        assistantMsg.text = res.message;
        assistantMsg.lattice = {
          status: "done",
          pattern: modePattern,
          doneLabel: res.connected ? "回复完成，用时" : res.local ? "本地处理，用时" : "离线上下文已整理",
          elapsedMs: totalElapsed,
          tokenSummary
        };
        if (activePendingRefs && activePendingRefs.msg === assistantMsg) {
          activePendingRefs.div.classList.remove("is-pending");
          activePendingRefs.metaEl.textContent = assistantMsg.meta;
          activePendingRefs.strip?.classList.add("is-done");
          activePendingRefs.latticeInst?.update({
            status: "done",
            doneLabel: assistantMsg.lattice.doneLabel,
            elapsedMs: totalElapsed
          });
          if (tokenSummary && activePendingRefs.strip) {
            let tok = activePendingRefs.strip.querySelector(".msg-thinking-token");
            if (!tok) {
              tok = document.createElement("span");
              tok.className = "msg-thinking-token";
              activePendingRefs.strip.append(tok);
            }
            tok.textContent = tokenSummary;
          }
          activePendingRefs.bodyEl.hidden = false;
          activePendingRefs.bodyEl.innerHTML = renderMarkdownHtml(assistantMsg.text);
        }
        if (!res.connected) {
          setAiRuntimeStatus({ phase: "done", model: "离线模式", elapsedMs: totalElapsed, usage: null, chars: res.message.length });
        }
      }
    } catch (err) {
      const totalElapsed = Date.now() - startedAt;
      if (err?.name === "AbortError" || abortCtrl.signal.aborted) {
        const partialText = assistantMsg.text || "";
        const stoppedSummary = partialText ? `已保留 ${partialText.length} 字` : "已取消等待";
        assistantMsg.pending = false;
        assistantMsg.meta = isOnline ? `AI 助教 · ${activeModelName}（已暂停输出）` : "离线模式（已取消）";
        assistantMsg.text = partialText || "已手动暂停本次输出。";
        assistantMsg.lattice = {
          status: "done",
          stopped: true,
          pattern: modePattern,
          doneLabel: "已暂停输出，用时",
          elapsedMs: totalElapsed,
          tokenSummary: stoppedSummary
        };
        if (activePendingRefs && activePendingRefs.msg === assistantMsg) {
          activePendingRefs.div.classList.remove("is-pending");
          activePendingRefs.metaEl.textContent = assistantMsg.meta;
          activePendingRefs.strip?.classList.add("is-stopped");
          activePendingRefs.latticeInst?.el.style.setProperty("--ll-mark", "#d97706");
          activePendingRefs.latticeInst?.el.style.setProperty("--ll-mark-glow", "#d97706");
          activePendingRefs.latticeInst?.update({
            status: "done",
            doneLabel: assistantMsg.lattice.doneLabel,
            elapsedMs: totalElapsed
          });
          if (activePendingRefs.strip) {
            let tok = activePendingRefs.strip.querySelector(".msg-thinking-token");
            if (!tok) {
              tok = document.createElement("span");
              tok.className = "msg-thinking-token";
              activePendingRefs.strip.append(tok);
            }
            tok.textContent = stoppedSummary;
          }
          activePendingRefs.bodyEl.hidden = false;
          activePendingRefs.bodyEl.innerHTML = renderMarkdownHtml(assistantMsg.text);
        }
        setAiRuntimeStatus({ phase: "stopped", model: activeModelName, elapsedMs: totalElapsed, chars: partialText.length });
        toast("已暂停 AI 输出");
      } else {
        assistantMsg.pending = false;
        assistantMsg.meta = "接口调用异常";
        assistantMsg.text = `请求失败：${err.message}。请检查右上角 API 配置或切换回离线模式。`;
        assistantMsg.lattice = {
          status: "error",
          pattern: modePattern,
          errorLabel: "调用失败，耗时",
          elapsedMs: totalElapsed
        };
        if (activePendingRefs && activePendingRefs.msg === assistantMsg) {
          activePendingRefs.div.classList.remove("is-pending");
          activePendingRefs.metaEl.textContent = assistantMsg.meta;
          activePendingRefs.strip?.classList.add("is-error");
          activePendingRefs.latticeInst?.update({
            status: "error",
            errorLabel: assistantMsg.lattice.errorLabel,
            elapsedMs: totalElapsed
          });
          activePendingRefs.bodyEl.hidden = false;
          activePendingRefs.bodyEl.innerHTML = renderMarkdownHtml(assistantMsg.text);
        }
        setAiRuntimeStatus({ phase: "error", model: activeModelName, elapsedMs: totalElapsed });
      }
    } finally {
      clearInterval(timer);
      if (activeAiAbortController === abortCtrl) {
        activeAiAbortController = null;
      }
      thread.updatedAt = Date.now();
      saveAiThreads();
      renderThreadTabs();
      setAiComposerGenerating(false);
      if (getActiveThread() === thread) renderChatMessages();
    }
  }

  // ==================== 视图 4：错题复盘与验收报告 ====================
  function renderReport() {
    const stages = [...new Set(EXERCISES.map((e) => e.stage))];
    const masteryBox = $("report-mastery-list");
    masteryBox.replaceChildren();

    for (const stage of stages) {
      const items = EXERCISES.filter((e) => e.stage === stage);
      const done = items.filter((e) => state.progress.exercises[e.id]?.passed).length;
      const pct = Math.round((done / items.length) * 100);
      const row = document.createElement("div");
      row.innerHTML = `
        <div class="mastery-row-head"><strong>${stage}</strong><span>${done}/${items.length} 题（${pct}%）</span></div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="width:${pct}%"></div></div>
      `;
      masteryBox.append(row);
    }

    const pitfallBox = $("report-pitfall-list");
    const entries = Object.entries(state.progress.pitfalls).sort((a, b) => b[1] - a[1]);
    $("ai-weakness").hidden = !entries.length;
    if (!entries.length) {
      pitfallBox.innerHTML = `<div class="empty-box" style="width:100%;">暂未触发错因记录，去工作台运行几道题后这里会自动归类。</div>`;
    } else {
      pitfallBox.replaceChildren();
      for (const [tag, count] of entries) {
        const pill = document.createElement("div");
        pill.className = "pitfall-pill";
        pill.innerHTML = `${escapeHtml(tag)} <span>${count} 次</span>`;
        pitfallBox.append(pill);
      }
    }

    const detailTable = document.createElement("table");
    detailTable.className = "data-table";
    detailTable.innerHTML = `
      <thead><tr><th>题号</th><th>题目名称</th><th>知识点</th><th>验收状态</th><th>尝试次数</th><th>操作</th></tr></thead>
      <tbody></tbody>
    `;
    const tbody = detailTable.querySelector("tbody");
    for (const ex of getAllExercises()) {
      const rec = state.progress.exercises[ex.id];
      const tr = tbody.insertRow();
      const statusHtml = rec?.passed
        ? `<span class="ex-state passed">已通过</span>`
        : rec?.runs > 0
        ? `<span class="ex-state trying">排查中</span>`
        : `<span class="ex-state todo">未开始</span>`;
      tr.innerHTML = `
        <td>${ex.isCustom ? "自建" : "#" + ex.code}</td>
        <td>${escapeHtml(ex.title)}</td>
        <td>${escapeHtml(ex.category)}</td>
        <td>${statusHtml}</td>
        <td>${rec?.runs || 0} 次</td>
        <td><button class="btn-xs" type="button">去做题</button></td>
      `;
      tr.querySelector("button").addEventListener("click", () => {
        loadExercise(ex.id);
        switchView("workbench");
      });
    }
    $("report-detail-table").replaceChildren(detailTable);

    // 渲染错题本
    const nbBox = $("report-notebook-list");
    const nbItems = state.progress.notebook
      .map((id) => getAllExercises().find((e) => e.id === id))
      .filter(Boolean);
    if (!nbItems.length) {
      nbBox.innerHTML = `<div class="empty-box">错题本暂无收藏题目。你可以在练习大厅卡片右上角点 ☆，或在做题区点击「加入错题本」。</div>`;
    } else {
      nbBox.replaceChildren();
      for (const ex of nbItems) {
        const rec = state.progress.exercises[ex.id];
        const row = document.createElement("div");
        row.className = "notebook-item";
        const lastPitfall = rec?.lastRun?.pitfallTags?.[0] || "";
        const pitfallHtml = !rec?.passed && lastPitfall ? `<span class="nb-pitfall-pill">${escapeHtml(lastPitfall)}</span>` : "";
        row.innerHTML = `
          <div>
            <strong>${ex.isCustom ? "[自建] " : "#" + ex.code + " "}${escapeHtml(ex.title)}${pitfallHtml}</strong>
            <small>${escapeHtml(ex.category)} · ${rec?.passed ? "已通过" : rec?.runs ? "排查中" : "待重练"}</small>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn-xs nb-go" type="button">去重练</button>
            <button class="btn-xs subtle nb-del" type="button">移出错题本</button>
          </div>
        `;
        row.querySelector(".nb-go").addEventListener("click", () => {
          loadExercise(ex.id);
          switchView("workbench");
        });
        row.querySelector(".nb-del").addEventListener("click", () => {
          toggleNotebook(ex.id);
          renderReport();
          toast(`已从错题本移出「${ex.title}」`);
        });
        nbBox.append(row);
      }
    }
  }

  function clearAllCustomAndProgress() {
    state.progress = { exercises: {}, totalRuns: 0, pitfalls: {}, xp: 0, streak: 0, bestStreak: 0, achievements: [], notebook: [] };
    saveProgress();
  }

  function buildMarkdownReport() {
    const allList = getAllExercises();
    const passed = EXERCISES.filter((e) => state.progress.exercises[e.id]?.passed).length;
    const lines = [
      "# SQL 智练工坊 · 学习成长报告",
      "",
      `- 生成时间：${new Date().toLocaleString("zh-CN")}`,
      `- 通关进度：${passed} / ${EXERCISES.length} 题通过`,
      `- 自建题库：${state.customExercises.length} 题 · 错题本收藏：${state.progress.notebook.length} 题`,
      `- 累计运行复测：${state.progress.totalRuns} 次`,
      "",
      "## 逐题练习明细",
      "| 题号 | 题目 | 知识点 | 状态 | 尝试次数 |",
      "| --- | --- | --- | --- | --- |"
    ];
    for (const ex of allList) {
      const rec = state.progress.exercises[ex.id];
      const st = rec?.passed ? "已通过" : rec?.runs ? "排查中" : "未开始";
      lines.push(`| ${ex.isCustom ? "自建" : "#" + ex.code} | ${ex.title} | ${ex.category} | ${st} | ${rec?.runs || 0} |`);
    }
    return lines.join("\n");
  }

  function exportHtmlReport() {
    const allList = getAllExercises();
    const passed = EXERCISES.filter((e) => state.progress.exercises[e.id]?.passed).length;
    const rows = allList.map((ex) => {
      const rec = state.progress.exercises[ex.id];
      const st = rec?.passed ? "已通过" : rec?.runs ? "排查中" : "未开始";
      const sql = escapeHtml(rec?.lastSql || "（未作答）");
      return `<tr><td>${ex.isCustom ? "自建" : "#" + ex.code}</td><td>${escapeHtml(ex.title)}</td><td>${escapeHtml(ex.category)}</td><td>${st}</td><td>${rec?.runs || 0}</td><td><pre>${sql}</pre></td></tr>`;
    }).join("");

    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>SQL 智练工坊 · 学习成长报告</title>
<style>body{font-family:"Microsoft YaHei UI",sans-serif;max-width:980px;margin:28px auto;padding:0 16px;color:#162033}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #dbe2ee;padding:8px 10px;text-align:left;vertical-align:top;font-size:13px}th{background:#f3f6fb}pre{margin:0;white-space:pre-wrap;font-family:Consolas,monospace;font-size:12px}</style>
</head><body><h1>SQL 智练工坊 · 学习成长报告</h1>
<p>生成时间：${new Date().toLocaleString("zh-CN")} · 通关进度：${passed}/${EXERCISES.length} 题 · 累计运行：${state.progress.totalRuns} 次</p>
<table><thead><tr><th>题号</th><th>题目</th><th>知识点</th><th>状态</th><th>尝试次数</th><th>最新 SQL</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `SQL智练工坊-学习报告-${new Date().toISOString().slice(0, 10)}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("已导出学习报告 HTML 文件");
  }

  // ==================== API 配置弹窗 ====================
  function renderModalModelList() {
    const box = $("cfg-model-picker-box");
    const listEl = $("cfg-model-list");
    if (!state.modalAllModels.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const kw = $("cfg-model-search").value.trim().toLowerCase();
    const filtered = kw
      ? state.modalAllModels.filter((m) => m.toLowerCase().includes(kw))
      : state.modalAllModels;

    listEl.replaceChildren();
    for (const modelId of filtered) {
      const label = document.createElement("label");
      label.className = "model-check-item";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = state.modalSelectedModels.has(modelId);
      cb.addEventListener("change", () => {
        if (cb.checked) {
          state.modalSelectedModels.add(modelId);
          if (!$("cfg-model").value.trim()) $("cfg-model").value = modelId;
        } else {
          state.modalSelectedModels.delete(modelId);
        }
        $("cfg-fetch-status").textContent = `共 ${state.modalAllModels.length} 个 · 已选 ${state.modalSelectedModels.size} 个`;
      });
      const span = document.createElement("span");
      span.textContent = modelId;
      span.title = modelId;
      label.append(cb, span);
      listEl.append(label);
    }
    $("cfg-fetch-status").textContent = `共 ${state.modalAllModels.length} 个 · 已选 ${state.modalSelectedModels.size} 个`;
  }

  function openApiModal() {
    const cfg = AIService.loadConfig();
    $("cfg-mode").value = cfg.mode || "offline";
    $("cfg-endpoint").value = cfg.endpoint || "";
    $("cfg-model").value = cfg.model || "";
    $("cfg-key").value = cfg.apiKey || "";
    $("cfg-remember").checked = cfg.rememberKey;
    state.modalAllModels = cfg.allModels || [];
    state.modalSelectedModels = new Set(cfg.selectedModels || []);
    $("cfg-model-search").value = "";
    $("cfg-fetch-status").textContent = state.modalAllModels.length
      ? `已缓存 ${state.modalAllModels.length} 个模型`
      : "尚未拉取";
    renderModalModelList();
    $("api-modal").hidden = false;
  }

  function closeApiModal() {
    $("cfg-key").value = "";
    $("api-modal").hidden = true;
  }

  // ==================== 初始化绑定 ====================
  const glyphs={"Layers":"<path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"/><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"/><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"/>","House":"<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"/><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/>","BookOpen":"<path d=\"M12 7v14\"/><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"/>","Database":"<ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"/><path d=\"M3 5V19A9 3 0 0 0 21 19V5\"/><path d=\"M3 12A9 3 0 0 0 21 12\"/>","Bot":"<path d=\"M12 8V4H8\"/><rect width=\"16\" height=\"12\" x=\"4\" y=\"8\" rx=\"2\"/><path d=\"M2 14h2\"/><path d=\"M20 14h2\"/><path d=\"M15 13v2\"/><path d=\"M9 13v2\"/>","Bookmark":"<path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/>","ChartNoAxesColumn":"<path d=\"M5 21v-6\"/><path d=\"M12 21V3\"/><path d=\"M19 21V9\"/>","Settings2":"<path d=\"M14 17H5\"/><path d=\"M19 7h-9\"/><circle cx=\"17\" cy=\"17\" r=\"3\"/><circle cx=\"7\" cy=\"7\" r=\"3\"/>","ArrowRight":"<path d=\"M5 12h14\"/><path d=\"m12 5 7 7-7 7\"/>","ArrowUpRight":"<path d=\"M7 7h10v10\"/><path d=\"M7 17 17 7\"/>","ChevronRight":"<path d=\"m9 18 6-6-6-6\"/>","ChevronLeft":"<path d=\"m15 18-6-6 6-6\"/>","ChevronDown":"<path d=\"m6 9 6 6 6-6\"/>","Trophy":"<path d=\"M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978\"/><path d=\"M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978\"/><path d=\"M18 9h1.5a1 1 0 0 0 0-5H18\"/><path d=\"M4 22h16\"/><path d=\"M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z\"/><path d=\"M6 9H4.5a1 1 0 0 1 0-5H6\"/>","ScanSearch":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"m16 16-1.9-1.9\"/>","Flame":"<path d=\"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4\"/>","History":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/><path d=\"M12 7v5l4 2\"/>","X":"<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>","Plus":"<path d=\"M5 12h14\"/><path d=\"M12 5v14\"/>","Play":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/>","ListFilter":"<path d=\"M2 5h20\"/><path d=\"M6 12h12\"/><path d=\"M9 19h6\"/>","FileCode2":"<path d=\"M4 12.15V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-3.35\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"m5 16-3 3 3 3\"/><path d=\"m9 22 3-3-3-3\"/>","FolderInput":"<path d=\"M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1\"/><path d=\"M2 13h10\"/><path d=\"m9 16 3-3-3-3\"/>","Download":"<path d=\"M12 15V3\"/><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10 5 5 5-5\"/>","Ellipsis":"<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/>","Lightbulb":"<path d=\"M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5\"/><path d=\"M9 18h6\"/><path d=\"M10 22h4\"/>","Columns2":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M12 3v18\"/>","KeyRound":"<path d=\"M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z\"/><circle cx=\"16.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>","Table2":"<path d=\"M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2V9M9 21H5a2 2 0 0 1-2-2V9m0 0h18\"/>","ArrowUp":"<path d=\"m5 12 7-7 7 7\"/><path d=\"M12 19V5\"/>","PanelRight":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M15 3v18\"/>","Maximize2":"<path d=\"M15 3h6v6\"/><path d=\"m21 3-7 7\"/><path d=\"m3 21 7-7\"/><path d=\"M9 21H3v-6\"/>","Sparkles":"<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\"/><path d=\"M20 2v4\"/><path d=\"M22 4h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/>","Search":"<path d=\"m21 21-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/>","BookMarked":"<path d=\"M10 2v8l3-3 3 3V2\"/><path d=\"M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20\"/>","Check":"<path d=\"M20 6 9 17l-5-5\"/>","RotateCcw":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/>","Eraser":"<path d=\"M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21\"/><path d=\"m5.082 11.09 8.828 8.828\"/>","PanelLeft":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M9 3v18\"/>","Menu":"<path d=\"M4 5h16\"/><path d=\"M4 12h16\"/><path d=\"M4 19h16\"/>"};
function art(){
 const tile=(x,y,c,f,s)=>`<g transform="translate(${x},${y})"><path d="M0 -48L96 0L96 13L0 61L-96 13L-96 0Z" fill="${s}"/><path d="M0 48V61L-96 13V0Z" fill="${f}"/><path d="M0 -48L96 0L0 48L-96 0Z" fill="${c}" stroke="#fff" stroke-width="1.4"/></g>`;
 const orbit=(x,y,t,col)=>`<g transform="translate(${x},${y})"><rect width="95" height="30" rx="6" fill="#fff" stroke="#d3dff4"/><rect x="10" y="9" width="12" height="12" rx="2" fill="${col}"/><path d="M10 13H22M14 13V21" stroke="white"/><text x="29" y="20" font-family="Consolas" font-size="13" fill="#29406e">${t}</text></g>`;
 return `<svg viewBox="0 0 490 266"><defs><pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1" fill="#d7e5fa"/></pattern></defs><rect x="8" y="8" width="476" height="250" fill="url(#dots)"/><g stroke="#adc5fc" fill="none" stroke-width="1.4"><path d="M64 61V100L238 187L411 100V58M64 194V167L236 81L413 170V200M245 103V236" stroke-dasharray="5 4"/><path d="M62 62L245 153L417 67M60 196L246 103L421 190"/></g>
 ${tile(245,159,'#a2c8ff','#699cff','#397bfc')}${tile(245,135,'#8fe5d7','#46c9bb','#0ba89a')}${tile(245,111,'#d7e7ff','#a1c3ff','#629aff')}${tile(245,87,'#3871fa','#2656dc','#153eb8')}
 <g transform="matrix(1 .5 -1 .5 245 50)" fill="white">${[0,1,2,3].map(r=>[0,1,2].map(c=>`<rect x="${c*25}" y="${r*19}" width="21" height="15" rx="2" opacity="${r===0?1:.48}"/>`).join('')).join('')}</g>
 ${orbit(12,36,'student','#316cf4')}${orbit(377,39,'score','#13b39c')}${orbit(12,180,'teacher','#ee9f35')}${orbit(378,179,'course','#316cf4')}${orbit(198,223,'teaching','#13b39c')}</svg>`;
}

const one = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const ico = (name,n=17) => `<svg aria-hidden="true" style="width:${n}px;height:${n}px" viewBox="0 0 24 24">${glyphs[name]}</svg>`;
const esc = value => escapeHtml(String(value ?? ""));
const iconBtn = (id,name,title) => `<button type="button" class="mini" id="${id}" aria-label="${title}" title="${title}">${ico(name)}</button>`;
const logo = `<span class="studio-logo"><i>${ico("Layers",21)}</i><b>SQL 智练工坊</b></span>`;
const store = (key,data) => {try{localStorage.setItem("prelim_studio_"+key,JSON.stringify(data))}catch{}};
const read = (key,fallback) => {try{return JSON.parse(localStorage.getItem("prelim_studio_"+key))??fallback}catch{return fallback}};
const drafts=read("drafts",{}), days=read("days",{});
let lastExercise=read("recent",""), area="home", labReady=false;
const fields = t => t.columns.map((name,i)=>({name,type:t.schema?.split(",")[i]?.trim().split(/\s+/)[1] || "",pk:t.pk===name}));
const dayId = d => `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
function recordDay(){
  const id=dayId(new Date());
  days[id]=(days[id]||0)+1;
  store("days",days);
}
function updateSideLevel(){
  const {current,next,pct}=getLevelInfo();
  $("side-level").innerHTML=`<b>Lv.${current.level}</b> ${esc(current.title)}<div class="meter"><i style="width:${pct}%"></i></div><small>${state.progress.xp}${next?" / "+next.minXp:""} XP</small>`;
}
function activity(){
  const now=new Date(), colors=["#eaf0f8","#cddfff","#91b3ff","#5185fc","#295be0"];
  const end=new Date(now);end.setDate(now.getDate()+6-(now.getDay()+6)%7);
  const dates=Array.from({length:133},(_,i)=>{let d=new Date(end);d.setDate(end.getDate()-132+i);return d});
  const months=dates.filter((d,i)=>!i||d.getDate()===1&&i>12&&i<129).map(d=>`<span>${d.getMonth()+1} 月</span>`).join("");
  return `<div class="srow months">${months}</div><div class="heatmap">${dates.map(d=>{
    const id=dayId(d), n=days[id]||0;
    return `<i title="${id} · ${n} 次练习" class="${id===dayId(now)?"today":""}" style="background:${d>now?"transparent":colors[Math.min(n,4)]}"></i>`;
  }).join("")}</div><div class="srow legend">近 19 周<span></span>少 ${colors.map(c=>`<i style="background:${c}"></i>`).join("")} 多</div>`;
}
const diffText=ex=>["","简单","中等","挑战"][ex.difficulty]||"自建";
function paintHome(){
  const records=state.progress.exercises;
  const todo=EXERCISES.filter(ex=>!records[ex.id]?.passed);
  const recent=lastExercise && getExercise(lastExercise);
  const next=(recent&&!records[recent.id]?.passed?recent:todo[0])||recent||EXERCISES[0];
  const passed=EXERCISES.length-todo.length;
  const recs=[...new Set([next,...todo,...EXERCISES])].slice(0,5);
  const badges=state.progress.achievements.slice(-2).reverse().map(id=>ACHIEVEMENTS.find(a=>a.id===id)).filter(Boolean);
  const start=lastExercise||passed;
  $("studio-home").innerHTML=`
    <div class="study-intro">
      <div class="study-copy">
        <h1>${!todo.length?"复习已通关的题目":start?next===recent?"继续上次的练习":"继续下一道练习":"开始今天的练习"}</h1>
        <div class="current-topic"><b>${esc(next.code||"自建")}</b>${esc(next.title)}</div>
        <div class="srow subline">${next.isCustom?"自建题库":"校园教务库"} <span>·</span> ${esc(next.stage)} <span>·</span> <span class="d${next.difficulty}">${diffText(next)}</span></div>
        <div class="srow launch-row"><button class="launch" data-open="${esc(next.id)}">${start?"继续练习":"开始练习"} ${ico("ArrowRight")}</button>
          <div class="launch-meter"><div class="srow">闯关进度<b>${passed} / ${EXERCISES.length}</b></div><div class="meter"><i style="width:${100*passed/EXERCISES.length}%"></i></div></div>
        </div>
      </div><div class="db-art">${art()}</div>
    </div>
    <div class="learn-grid"><section><div class="srow section-title"><h2>推荐练习</h2><button class="plain" id="open-bank">全部题目 ${ico("ArrowUpRight",15)}</button></div>
    ${recs.map(ex=>`<button class="exercise-row" data-open="${esc(ex.id)}"><span>${esc(ex.code||"自建")}</span><span><b>${esc(ex.title)}</b><small>${esc(ex.category)}</small></span><span class="d${ex.difficulty}">${diffText(ex)}</span><span>${records[ex.id]?.passed?"已通过":"+"+ex.xp+" XP"}</span>${ico("ChevronRight",15)}</button>`).join("")}</section>
    <section class="activity"><h2>学习足迹</h2>${activity()}<button id="all-medals" class="plain"><h2>${badges.length?"最近成就":"待解锁成就"}</h2>${ico("ChevronRight",15)}</button>
    ${(badges.length?badges:ACHIEVEMENTS.slice(0,2)).map((a,i)=>`<div class="srow medal"><i>${ico(i?"ScanSearch":"Trophy",23)}</i><div><b>${esc(a.title)}</b><small>${esc(a.desc)}</small></div></div>`).join("")}</section></div>`;
  $("open-bank").onclick=()=>dashboard("bank");
  $("all-medals").onclick=()=>switchView("report");
  all("[data-open]").forEach(btn=>btn.onclick=()=>{loadExercise(btn.dataset.open);switchView("workbench")});
  all(".db-art svg > g").slice(-5).forEach(g=>{
    const t=CAMPUS_TABLES[g.querySelector("text").textContent];
    g.setAttribute("tabindex","0");g.setAttribute("role","button");g.setAttribute("aria-label",t.label);
    g.onclick=()=>{
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches)g.animate([{scale:1},{scale:.88},{scale:1.12},{scale:.98},{scale:1}],{duration:460});
      toast(`${t.label} · ${t.values.length} 行 · ${t.desc}`);
    };
    g.onkeydown=e=>{if([" ","Enter"].includes(e.key)){e.preventDefault();g.onclick()}};
  });
}
function dashboard(page){
  area=page;
  state.stageFilter=page==="notes"?"mistakes":"all";
  all("#stage-filters .filter-pill").forEach(b=>b.classList.toggle("active",b.dataset.stage===state.stageFilter));
  switchView("dashboard");
}
/* STUDIO */
const titles={home:"学习首页",bank:"练习题库",notes:"错题本",lab:"SQL 实验台",assistant:"AI 助教",report:"学习中心",workbench:"练习题库"};
function updateStudioTitle(){
  $("topbar-title").textContent=titles[document.body.dataset.page];
}
function showStudio(view){
  const page=view==="dashboard"?area:view;
  document.body.dataset.page=page;
  document.body.classList.toggle("compact",view==="workbench"||view==="lab");
  document.body.classList.remove("nav-open");
  all(".snav").forEach(el=>el.classList.toggle("chosen",el.dataset.go===(["workbench","notes"].includes(page)?"bank":page)));
  if(page!=="lab")document.body.classList.remove("focus-lab");
  if(view==="workbench")rememberQuestion();
  syncDock();
  if(view==="lab") requestAnimationFrame(()=>highlight("lab"));
  window.scrollTo(0,0);
}
function rememberQuestion(){
  lastExercise=state.currentExerciseId;
  store("recent",lastExercise);
}
function setupStudio(){
  const sidebar=one(".sidebar");
  one(".nav-list").hidden=true;
  one(".sidebar-brand").innerHTML=logo;
  sidebar.insertAdjacentHTML("beforeend",`<nav class="studio-links">${["home","bank","lab","assistant","notes","report"].map((p,i)=>`<button class="snav" data-go="${p}" title="${titles[p]}" aria-label="${titles[p]}">${ico(["House","BookOpen","Database","Bot","Bookmark","ChartNoAxesColumn"][i],19)}<span>${titles[p]}</span></button>`).join("")}</nav><button id="side-level"></button><button id="settings" class="snav" title="设置" aria-label="设置">${ico("Settings2",19)}<span>设置</span></button>`);
  all("[data-go]").forEach(b=>b.onclick=()=>{
    const page=b.dataset.go;
    if(["home","bank","notes"].includes(page))dashboard(page);
    else switchView(page);
  });
  $("settings").onclick=openApiModal;
  $("side-level").onclick=e=>{e.stopPropagation();$("topbar-level-chip").click()};
  $("view-dashboard").insertAdjacentHTML("afterbegin",`<div id="studio-home"></div>`);
  $("view-report").prepend(one(".achievement-strip"));
  one(".topbar").insertAdjacentHTML("afterbegin",`${iconBtn("toggle-nav","Menu","导航")}<button id="go-home" class="plain">${logo}</button>`);
  $("toggle-nav").onclick=()=>document.body.classList.toggle("nav-open");
  $("go-home").onclick=()=>dashboard("home");
  $("topbar-title").onclick=()=>{if(state.view==="workbench")dashboard("bank")};
  one(".streak-chip span").innerHTML=ico("Flame",18);
  document.addEventListener("click",e=>{
    if(!e.target.closest(".sidebar,#toggle-nav"))document.body.classList.remove("nav-open");
    if(!e.target.closest(".lab-options"))one(".lab-options").open=false;
  });
  document.addEventListener("keydown",e=>{if(e.key==="Escape"){document.body.classList.remove("nav-open");one(".lab-options").open=false}});
  setupQuestion();
  setupLab();
  setupWorkspace();
  setupSelectionHelp();
  setupTutor();
  showStudio("dashboard");
  updateStudioTitle();
}
function setupQuestion(){
  const left=one(".wb-left");
  left.insertAdjacentHTML("beforeend",`<section id="related"></section>`);
  one(".wb-right .editor-tools").insertAdjacentHTML("afterbegin",iconBtn("wb-format","ListFilter","格式化 SQL"));
  $("wb-clear-btn").innerHTML=ico("Eraser",15);$("wb-clear-btn").title="清空";
  $("wb-format").onclick=()=>{const el=$("wb-sql");el.value=formatLabSqlText(el.value);updateLineNumbers()};
  $("wb-run-btn").insertAdjacentHTML("afterend",`<button class="plain" id="show-dock" type="button">${ico("Sparkles",16)}<span>AI 助教</span></button>`);
  $("pane-compare").insertAdjacentHTML("afterbegin",`<div id="studio-diff"></div>`);
  for(const id of ["wb","lab"]){
    const el=$(id+"-sql");
    el.wrap="off";
    el.insertAdjacentHTML("beforebegin",`<pre class="syntax" aria-hidden="true" id="${id}-color"></pre>`);
    el.closest(".editor-card").insertAdjacentHTML("beforeend",`<div class="editor-meta"><span>SQLite</span><span id="${id}-pos"></span></div>`);
    el.addEventListener("scroll",()=>scrollSyntax(id));
    for(const type of ["click","keyup","select"])el.addEventListener(type,()=>cursor(id));
  }
}
function showAdvice(title,detail){
  if(!$("advice")||!title)return;
  $("advice").hidden=false;
  $("advice").innerHTML=`<small>本地排查</small><h3>${esc(title)}</h3><p>${esc(detail)}</p>`;
}
function paintQuestion(ex){
  $("studio-diff").replaceChildren();
  const pool=getAllExercises(), idx=pool.indexOf(ex);
  paintPrompt(ex,idx);
  for(const [id,delta] of [["prev-q",-1],["next-q",1]]){
    $(id).disabled=!pool[idx+delta];$(id).onclick=()=>loadExercise(pool[idx+delta].id);
  }
  setSchemaMode("data");
  if(state.view==="workbench"){rememberQuestion();queueMicrotask(syncDock)}
}
function renderExerciseTables(ex){
  const tables=fixturePreviews.get(ex) || ex.tables;
  paintTableLinks(tables);
  $("wb-table-tabs").replaceChildren(...tables.map(t=>{
    const btn=document.createElement("button");
    btn.type="button";
    btn.className="table-tab";
    btn.dataset.table=t.name;
    btn.textContent=t.name;
    btn.onclick=()=>renderFixtureTable(t.name);
    return btn;
  }));
  $("related").innerHTML=tables.length?`<h3>相关数据表 <small>${tables.length} 张表</small></h3>`+tables.map((t,i)=>`<div class="schema-box"><button data-preview="${i}">${ico("Table2",15)}${esc(t.name)}<small>${esc(t.label)}</small></button>${(t.fields || fields(t)).map(c=>`<button data-field="${esc(c.name)}" title="${esc(t.columnNotes?.[c.name]||c.name)}">${ico(c.pk?"KeyRound":"Columns2",13)}${esc(c.name)}<small>${esc(c.type)}</small></button>`).join("")}</div>`).join(""):"";
  all("#related [data-preview]").forEach(b=>b.onclick=()=>{setSchemaMode("data");renderFixtureTable(tables[b.dataset.preview].name)});
  all("#related [data-field]").forEach(b=>b.onclick=()=>insertAtCursor(b.dataset.field));
  renderFixtureTable(tables[0]?.name);
}
function paintComparison(expected,actual,cmp){
  const value=v=>v===null?"NULL":esc(v);
  const pairs=alignedRows(expected,actual,cmp);
  $("studio-diff").innerHTML=`<div class="srow diff-head">预期 ${cmp.expectedCount} 行 · 实际 ${cmp.actualCount} 行 <button class="plain" id="toggle-grid">完整数据 ${ico("ChevronDown",14)}</button></div><div class="pair-scroll"><table><thead><tr><th>行</th><th>预期结果</th><th>实际结果</th></tr></thead><tbody>${pairs.map(([i,k])=>{
    const a=actual.values[k],e=expected.values[i];
    const row=r=>r?r.map((v,j)=>cmp.diffCells[k]?.includes(j)?`<mark>${value(v)}</mark>`:value(v)).join(" · "):"缺失";
    return `<tr class="${!a||!e||cmp.diffCells[k]?"different":""}"><td>${i<0?"多出":i+1}</td><td>${row(e)}</td><td>${row(a)}</td></tr>`;
  }).join("")}</tbody></table></div>`;
  $("toggle-grid").onclick=()=>{const expanded=$("studio-diff").classList.toggle("expanded");$("toggle-grid").textContent=expanded?"并排对照":"完整数据"};
  $("studio-diff").classList.toggle("expanded",!cmp.columnMatch);
  if(!cmp.columnMatch)$("toggle-grid").textContent="并排对照";
  const first=one("#studio-diff tr.different");
  if(first)first.parentElement.prepend(first);
}
function cursor(id){
  const el=$(id+"-sql"),before=el.value.slice(0,el.selectionStart).split("\n");
  $(id+"-pos").textContent=`Ln ${before.length}, Col ${before.at(-1).length+1}  ·  UTF-8`;
}
function scrollSyntax(id){
  const el=$(id+"-sql"), layer=$(id+"-color");
  layer.scrollTop=el.scrollTop;layer.scrollLeft=el.scrollLeft;
}
function highlight(id){
  const el=$(id+"-sql"),layer=$(id+"-color");
  if(!layer)return;
  if(id==="wb"){
    drafts[state.currentExerciseId]=el.value;store("drafts",drafts);
  }else if(labReady)saveTabs();
  const enabled=el.value.length<60000&&window.CodeMirror?.runMode;
  el.classList.toggle("tinted",!!enabled);
  layer.replaceChildren();
  if(enabled){
    CodeMirror.runMode(el.value,"text/x-sql",layer,{tabSize:4});
    layer.append("\n");
  }
  cursor(id);scrollSyntax(id);
}
const tabsState=read("queries",{index:0,tabs:[
  {name:"学生查询",sql:"SELECT s.stu_name, s.stu_major, s.stu_college\nFROM student AS s\nORDER BY s.stu_id\nLIMIT 5;"},
  {name:"成绩统计",sql:"SELECT cs_id, ROUND(AVG(grade), 1) AS avg_grade\nFROM score\nGROUP BY cs_id;"}
]});
function resetLabBrowser(){
  state.labActiveTable=null;
  state.labBrowsePage=0;
  state.labBrowseSearch="";
  $("lab-browse-search").value="";
  $("table-filter").value="";
  $("lab-browse-bar").hidden=true;
  resetBrowseLayout();
  $("lab-browse-name").textContent="未选表";
  $("lab-browse-box").innerHTML='<div class="empty-box">尚未选择数据表</div>';
  $("lab-structure-box").innerHTML='<div class="empty-box">尚未选择数据表</div>';
  $("table-menu").hidden=true;
}
function updateLabSourceButtons(){
  for(const button of all("[data-lab-source]")){
    const key=button.dataset.labSource;
    button.setAttribute("aria-pressed",String(key===state.labSource));
    button.querySelector("small").textContent=labSources[key].count;
  }
  const name=labSources[state.labSource].name;
  $("lab-current-source").textContent=name;
  $("lab-reset-btn").textContent=`清空${name}`;
  $("lab-export-db-btn").textContent=`备份${name} .db`;
}
function selectLabSource(source){
  if(source===state.labSource)return;
  saveTabs();
  const idx=tabsState.tabs.findIndex(tab=>tab===labSources[source].lastTab);
  if(idx>=0)openQuery(idx);
  else newQuery("",labSources[source].name,source);
}
function saveTabs(){
  if(!labReady)return;
  tabsState.tabs[tabsState.index].sql=$("lab-sql").value;
  store("queries",tabsState);
}
function openQuery(idx){
  const tabs=tabsState.tabs;
  stashQuery();
  tabsState.index=idx;
  const source=tabs[idx].source || "campus";
  labSources[source].lastTab=tabs[idx];
  if(state.labSource!==source){
    state.labSource=source;
    state.labTables=[];
    resetLabBrowser();
    updateLabSourceButtons();
    refreshLabSchema();
  }
  $("lab-sql").value=tabs[idx].sql;
  restoreQuery(tabs[idx]);
  $("file-tabs").innerHTML=tabs.map((t,i)=>`<div class="sql-file ${i===idx?"current":""}"><button data-query="${i}" title="双击重命名">${ico("FileCode2",15)}${esc(t.name)}.sql</button>${iconBtn("close-file-"+i,"X","关闭查询")}</div>`).join("")+iconBtn("new-file","Plus","新建查询");
  all("[data-query]").forEach((button,i)=>{
    button.title=`${labSources[tabs[i].source].name} · 双击重命名`;
    button.onclick=()=>{if(idx!==i){saveTabs();openQuery(i);$("lab-sql").focus()}};
    button.ondblclick=()=>{const name=prompt("查询名称",tabs[i].name)?.trim();if(name){tabs[i].name=name.slice(0,35);openQuery(idx)}};
    $("close-file-"+i).onclick=async()=>{
      if(tabs[i].sql.trim()&&!await openConfirmDialog({title:"关闭查询",message:`关闭后将移除「${tabs[i].name}」的 SQL 草稿。`,confirmText:"关闭"}))return;
      tabs.splice(i,1);
      if(!tabs.length)tabs.push({name:"查询 1",sql:"",source:state.labSource});
      openQuery(Math.min(idx-(i<idx?1:0),tabs.length-1));
    };
  });
  $("new-file").onclick=()=>{
    saveTabs();
    let n=tabs.length+1;while(tabs.some(t=>t.name==="查询 "+n))n++;
    tabs.push({name:"查询 "+n,sql:"",source:state.labSource});openQuery(tabs.length-1);$("lab-sql").focus();
  };
  one(".sql-file.current").scrollIntoView({inline:"nearest",block:"nearest"});
  if(state.view==="lab" && dockViews.has("lab"))syncDock();
}
async function prepareLab(){
  for(const tab of tabsState.tabs){
    tab.source ??= "campus";
    labSources[tab.source].lastTab=tab;
  }
  labReady=true;
  openQuery(tabsState.index);
  await refreshLabSchema();
  $("lab-mount").inert=false;
  one(".lab-layout").inert=false;
}
function filterTables(){
  const term=$("table-filter").value.trim().toLowerCase();
  all(".lab-table-item").forEach((item,i)=>{
    const t=state.labTables[i], hit=t.name.toLowerCase().includes(term);
    item.hidden=!hit&&!t.columns.some(c=>c.name.toLowerCase().includes(term));
    item.classList.toggle("matched",!!term&&!item.hidden);
  });
  $("tree-empty").hidden=!term||!!one(".lab-table-item:not([hidden])");
}
function decorateTable(item,t){
  const head=item.querySelector(".lab-table-head");
  item.classList.toggle("unfold",t.name===state.labActiveTable);
  head.insertAdjacentHTML("afterbegin",`<button class="mini fold" title="展开或折叠字段">${ico("ChevronRight",14)}</button>${ico("Table2",15)}`);
  head.querySelector("button").onclick=e=>{e.stopPropagation();item.classList.toggle("unfold")};
  head.querySelector("span").tabIndex=0;
  head.querySelector("span").onkeydown=e=>{if(e.key==="Enter")browseLabTable(t.name)};
  tableActions(item,head,t);
  item.querySelectorAll(".lab-col-tag").forEach((b,i)=>{
    const c=t.columns[i];
    b.innerHTML=`${ico(c.pk?"KeyRound":"Columns2",13)}${esc(c.name)}<small>${esc(c.type)}</small>`;
  });
}
function setupLab(){
  one(".topbar").insertAdjacentHTML("beforeend",`<div id="lab-mount" inert><details class="lab-options"><summary title="更多数据库操作">${ico("Ellipsis",20)}</summary><div id="lab-menu"></div></details></div>`);
  const label=one(".lab-toolbar label");
  label.querySelector("span").innerHTML=ico("FolderInput")+"导入";
  label.tabIndex=0;label.onkeydown=e=>{if(e.key==="Enter")$("lab-file-input").click()};
  $("lab-ask-ai-btn").innerHTML=ico("Sparkles")+"AI 助教";
  $("lab-export-db-btn").innerHTML=ico("Download")+"导出 .db";
  $("lab-mount").prepend(label,$("lab-export-db-btn"),$("lab-ask-ai-btn"));
  $("lab-menu").append($("lab-load-school-btn"),$("lab-export-sql-btn"),$("lab-gen-ex-btn"),$("lab-reset-btn"));
  $("lab-menu").onclick=()=>one(".lab-options").open=false;
  $("lab-new-table-btn").innerHTML=ico("Plus",15)+"新建表";
  one(".lab-schema-card").append($("lab-new-table-btn"));
  one(".lab-schema-card .card-title").textContent="数据库对象";
  $("lab-table-list").insertAdjacentHTML("beforebegin",`<div class="lab-sources" role="group" aria-label="切换数据库">
    <button type="button" data-lab-source="mine">${ico("FolderInput",15)}我的库<small>0</small></button>
    <button type="button" data-lab-source="campus">${ico("GraduationCap",16)}内置库<small>0</small></button>
    </div><label class="table-search">${ico("Search",15)}<input id="table-filter" type="search" placeholder="搜索表或字段"></label><div id="tree-empty" hidden>没有匹配的表或字段</div>`);
  for(const button of all("[data-lab-source]"))button.onclick=()=>selectLabSource(button.dataset.labSource);
  $("lab-load-school-btn").textContent="恢复内置教务表";
  one(".lab-main").insertAdjacentHTML("afterbegin",`<div id="file-tabs"></div>`);
  one(".lab-layout").inert=true;
  $("table-filter").oninput=filterTables;
  $("lab-format-btn").innerHTML=ico("ListFilter",16)+"格式化";
  $("lab-clear-btn").innerHTML=ico("Eraser",15);$("lab-clear-btn").title="清空";
  one(".lab-main .editor-card .card-header").prepend($("lab-snippets"));
  one(".lab-main .editor-meta").prepend($("lab-persist-badge"));
  $("lab-persist-badge").insertAdjacentHTML("beforebegin",'<b id="lab-current-source"></b>');
  $("lab-snippets").innerHTML=["SELECT","WHERE","LEFT JOIN","GROUP BY","ORDER BY","CREATE TABLE","INSERT","UPDATE","DELETE","ALTER TABLE","CREATE VIEW","DROP TABLE"].map(k=>`<button>${k}</button>`).join("");
  all(".lab-tab").forEach((b,i)=>b.firstChild.textContent=["查询结果","表数据","表结构","执行历史"][i]);
  $("lab-sql").placeholder="编写 SQL…";
}

  function init() {
    setupStudio();
    // 填充题目下拉框
    syncExerciseSelects();

    // 导航切换
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // 筛选胶囊
    $("clear-custom-bank").innerHTML = ico("Trash2", 15) + "清空自建题库";
    $("clear-custom-bank").onclick = () => deleteCustomExercises();
    document.querySelectorAll("#stage-filters .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.stageFilter = btn.dataset.stage;
        area = state.stageFilter === "mistakes" ? "notes" : "bank";
        showStudio("dashboard");updateStudioTitle();
        document.querySelectorAll("#stage-filters .filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderDashboard();
      });
    });

    // 开始练习（自动跳到第一道未通关的题）
    $("hero-start-btn").addEventListener("click", () => {
      const nextTodo = EXERCISES.find((ex) => !state.progress.exercises[ex.id]?.passed) || EXERCISES[0];
      loadExercise(nextTodo.id);
      switchView("workbench");
    });
    $("hero-report-btn").addEventListener("click", () => switchView("report"));

    // 首页教务 5 表星图气泡弹性交互
    const schemaOrbit = $("schema-orbit");
    if (schemaOrbit) {
      const spawnOrbitRipple = (x, y) => {
        const ripple = document.createElement("span");
        ripple.className = "orbit-ripple";
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
        schemaOrbit.append(ripple);
        setTimeout(() => ripple.remove(), 680);
      };

      const triggerBoing = (el) => {
        el.classList.remove("is-boing");
        void el.offsetWidth;
        el.classList.add("is-boing");
      };

      const tableNotes = {
        student: "student（学生表）：10 行 · 含 2 条空年龄边界测试数据",
        score: "score（选课成绩表）：13 行 · 故意留有未选课学生做外连接对比",
        course: "course（课程表）：9 行 · 注意 cs_depart 为学院简称",
        teacher: "teacher（教师表）：5 行 · 含工号主键与职称/电话",
        teaching: "teaching（授课安排表）：6 行 · 连接 teacher 与 course 的桥梁"
      };

      schemaOrbit.querySelectorAll(".schema-node").forEach((node) => {
        node.addEventListener("click", () => {
          const tableName = node.dataset.table;
          triggerBoing(node);
          const rect = schemaOrbit.getBoundingClientRect();
          const nRect = node.getBoundingClientRect();
          spawnOrbitRipple(nRect.left - rect.left + nRect.width / 2, nRect.top - rect.top + nRect.height / 2);

          schemaOrbit.querySelectorAll(".schema-node").forEach((n) => n.classList.toggle("active-node", n === node));
          schemaOrbit.querySelectorAll(".orbit-link").forEach((lnk) => {
            lnk.classList.toggle("active", lnk.dataset.node === tableName);
          });
          if ($("orbit-center-sub")) {
            $("orbit-center-sub").textContent = `${tableName} 表`;
          }
          if (tableNotes[tableName]) toast(tableNotes[tableName]);
        });
      });

      const centerBtn = $("orbit-center-btn");
      if (centerBtn) {
        centerBtn.addEventListener("click", () => {
          triggerBoing(centerBtn);
          const rect = schemaOrbit.getBoundingClientRect();
          const cRect = centerBtn.getBoundingClientRect();
          spawnOrbitRipple(cRect.left - rect.left + cRect.width / 2, cRect.top - rect.top + cRect.height / 2);
          schemaOrbit.querySelectorAll(".schema-node").forEach((n, idx) => {
            n.classList.remove("active-node");
            setTimeout(() => triggerBoing(n), idx * 55);
          });
          schemaOrbit.querySelectorAll(".orbit-link").forEach((lnk) => lnk.classList.remove("active"));
          if ($("orbit-center-sub")) $("orbit-center-sub").textContent = "5 张教务表";
        });
      }
    }

    // 工作台事件
    $("wb-toggle-mistake-btn").addEventListener("click", () => {
      const ex = getExercise();
      const added = toggleNotebook(ex.id);
      refreshBookmark();
      toast(added ? "已收藏到错题本" : "已取消收藏");
    });
    $("wb-run-btn").addEventListener("click", runCurrentSql);
    $("wb-jump-diag-btn").addEventListener("click", () => switchResultTab("diagnose"));
    $("wb-next-ex-btn").addEventListener("click", () => {
      const allList = getAllExercises();
      const idx = allList.findIndex((item) => item.id === state.currentExerciseId);
      if (idx >= 0 && idx < allList.length - 1) {
        const nextEx = allList[idx + 1];
        loadExercise(nextEx.id);
        toast(`已切换到 ${nextEx.isCustom ? "[自建] " : "#" + nextEx.code + " "}${nextEx.title}`);
      }
    });
    $("wb-reset-btn").addEventListener("click", () => {
      const ex = getExercise();
      $("wb-sql").value = ex.starter;
      updateLineNumbers();
      toast("已恢复本题初始 SQL");
    });
    $("wb-clear-btn").addEventListener("click", () => {
      $("wb-sql").value = "";
      updateLineNumbers();
      $("wb-sql").focus();
    });
    practiceCompletion = attachSqlCompletion($("wb-sql"), $("wb-completions"), () => exerciseTables, {queryOnly:true});
    $("wb-sql").addEventListener("input", () => {
      updateLineNumbers();
      const rec = getExProgress(state.currentExerciseId);
      if (rec.runs > 0 && !rec.passed) {
        updateStepper(4);
      }
    });
    $("wb-sql").addEventListener("scroll", () => {
      $("wb-line-nums").scrollTop = $("wb-sql").scrollTop;
    });
    $("wb-sql").addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229 || practiceCompletion.handleKey(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        runCurrentSql();
      } else if (e.key === "Tab") {
        e.preventDefault();
        insertAtCursor("    ");
      }
    });
    document.querySelectorAll("#wb-snippets button").forEach((btn) => {
      btn.addEventListener("click", () => insertAtCursor(btn.dataset.snippet));
    });
    document.querySelectorAll(".res-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchResultTab(btn.dataset.tab));
    });
    $("wb-next-hint-btn").addEventListener("click", () => {
      const ex = getExercise();
      if (state.hintLevel < ex.hints.length) {
        state.hintLevel += 1;
        const rec=getExProgress(ex.id);
        if(!rec.passed && !rec.usedHint){rec.usedHint=true;saveProgress();}
        renderHints(ex);
        const content=$("hint-content");
        content.scrollTop=content.scrollHeight;
      }
    });
    $("wb-show-solution-btn").addEventListener("click", () => {
      const ex = getExercise();
      if(state.hintLevel<ex.hints.length)return;
      const panel=$("wb-answer-revealed");
      panel.hidden=!panel.hidden;
      $("wb-show-solution-btn").textContent=panel.hidden?"查看参考答案":"收起参考答案";
      if(panel.hidden)return;
      const rec = getExProgress(ex.id);
      if (!rec.passed) {
        rec.usedSolution = true;
        saveProgress();
      }
      $("wb-answer-code").textContent=referenceSql(ex);
      const content=$("hint-content");
      content.scrollTop+=panel.getBoundingClientRect().top-content.getBoundingClientRect().top-36;
    });
    $("wb-copy-answer-btn")?.addEventListener("click", async () => {
      const text = $("wb-answer-code").textContent;
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        toast("已复制参考 SQL 到剪贴板");
      } catch (_) {
        toast("复制失败，请手动选中复制");
      }
    });
    $("wb-apply-answer-btn")?.addEventListener("click", () => {
      const text = $("wb-answer-code").textContent;
      if (!text) return;
      $("wb-sql").value = text;
      updateLineNumbers();
      $("wb-sql").focus();
    });

    // 从当前题目直接进入 AI 助教
    $("wb-help-btn").addEventListener("click", () => {
      setHintsOpen(true);
      if(!state.hintLevel)$("wb-next-hint-btn").click();
      $("hint-content").scrollTop=0;
    });
    $("wb-ask-ai-btn").addEventListener("click", () => openDock(true));

    // AI 助教事件
    $("ai-new-thread-btn").addEventListener("click", () => {
      startNewAiThread({ exerciseId: "", mode: "chat" });
      setAiRuntimeStatus({ phase: "idle" });
      toast("已创建新的自由对话会话");
    });
    $("ai-rename-active-btn").addEventListener("click", () => {
      renameAiThread(getActiveThread().id);
    });
    $("ai-open-history-btn").addEventListener("click", openAiHistoryModal);
    $("close-ai-history-modal").addEventListener("click", () => ($("ai-history-modal").hidden = true));
    $("done-ai-history-modal").addEventListener("click", () => ($("ai-history-modal").hidden = true));
    $("ai-history-modal").addEventListener("click", (e) => {
      if (e.target === $("ai-history-modal")) $("ai-history-modal").hidden = true;
    });
    $("ai-history-modal").addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      $("ai-history-modal").hidden = true;
      $(dockViews.has(state.view) ? "dock-history" : "ai-open-history-btn").focus();
    });
    $("ai-history-search").addEventListener("input", renderHistoryModalList);
    $("ai-history-new-btn").addEventListener("click", () => {
      if (dockViews.has(state.view)) return newDockThread();
      startNewAiThread({ exerciseId: "", mode: "chat" });
      setAiRuntimeStatus({ phase: "idle" });
      $("ai-history-modal").hidden = true;
      toast("已新建自由对话会话");
    });
    $("ai-history-clear-all-btn").addEventListener("click", async () => {
      const ok = await openConfirmDialog({
        title: "确认清空全部会话",
        message: `确定清空本机保存的全部 ${state.aiThreads.length} 个 AI 历史会话吗？清空后无法恢复。`,
        confirmText: "全部清空"
      });
      if (!ok) return;
      const fresh = createAiThread("", "chat", "自由对话 1");
      state.aiThreads = [fresh];
      state.activeThreadId = fresh.id;
      state.aiMode = "chat";
      saveAiThreads();
      renderAssistantContext();
      renderHistoryModalList();
      toast("已清空全部历史会话");
    });

    // 二次确认弹窗 & 中央 XP 结算动效交互
    $("close-confirm-modal")?.addEventListener("click", () => closeConfirmDialog(false));
    $("confirm-modal-cancel")?.addEventListener("click", () => closeConfirmDialog(false));
    $("confirm-modal-ok")?.addEventListener("click", () => closeConfirmDialog(true));
    $("confirm-modal")?.addEventListener("click", (e) => {
      if (e.target === $("confirm-modal")) closeConfirmDialog(false);
    });

    $("xp-celebration-layer")?.addEventListener("click", (e) => {
      if (e.target.closest("#xp-cel-next-btn")) return;
      dismissXpCelebration();
    });
    $("xp-cel-next-btn")?.addEventListener("click", () => {
      dismissXpCelebration();
      const allList = getAllExercises();
      const idx = allList.findIndex((item) => item.id === state.currentExerciseId);
      if (idx >= 0 && idx < allList.length - 1) {
        const nextEx = allList[idx + 1];
        loadExercise(nextEx.id);
        toast(`已切换到 ${nextEx.isCustom ? "[自建] " : "#" + nextEx.code + " "}${nextEx.title}`);
      }
    });

    // 右上角等级胶囊交互：点击展开/收起段位进度浮层
    $("topbar-level-chip")?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleLevelPopover();
    });
    document.addEventListener("click", (e) => {
      const wrap = $("level-menu-wrap");
      const pop = $("level-popover");
      if (pop && !pop.hidden && wrap && !wrap.contains(e.target)) {
        toggleLevelPopover(false);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("xp-celebration-layer") && !$("xp-celebration-layer").hidden) {
          dismissXpCelebration();
        } else if ($("confirm-modal") && !$("confirm-modal").hidden) {
          closeConfirmDialog(false);
        } else if ($("level-popover") && !$("level-popover").hidden) {
          toggleLevelPopover(false);
        }
      }
    });
    document.querySelectorAll("#ai-mode-list .ai-mode-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.aiMode = btn.dataset.mode;
        const thread = getActiveThread();
        thread.mode = state.aiMode;
        if (state.aiMode === "chat" && thread.exerciseId) {
          thread.exerciseId = "";
          const welcome = makeWelcomeMessage(null);
          if (thread.messages.length && thread.messages[thread.messages.length - 1].meta === "系统提示") {
            thread.messages[thread.messages.length - 1] = welcome;
          } else {
            thread.messages.push(welcome);
          }
        }
        saveAiThreads();
        document.querySelectorAll("#ai-mode-list .ai-mode-card").forEach((b) => b.classList.toggle("active", b === btn));
        renderAssistantContext();
      });
    });
    $("ai-exercise-select").addEventListener("change", (e) => {
      const pickedId = e.target.value;
      const thread = getActiveThread();
      thread.exerciseId = pickedId;
      const ex = getThreadExercise(thread);
      if (ex && thread.mode === "chat") {
        thread.mode = "tutor";
        state.aiMode = "tutor";
      } else if (!ex && thread.mode !== "chat" && thread.mode !== "generate") {
        thread.mode = "chat";
        state.aiMode = "chat";
      }
      const welcome = makeWelcomeMessage(ex);
      if (thread.messages.length && thread.messages[thread.messages.length - 1].meta === "系统提示") {
        thread.messages[thread.messages.length - 1] = welcome;
      } else {
        thread.messages.push(welcome);
      }
      saveAiThreads();
      renderAssistantContext();
      toast(ex ? `已关联题目：${ex.title}` : "已切换为不绑定题目的开放式对话");
    });
    $("ai-back-wb-btn").addEventListener("click", () => {
      const ex = getThreadExercise(getActiveThread());
      if (!ex) {
        toast("当前为自由对话，尚未关联具体题目");
        return;
      }
      loadExercise(ex.id);
      switchView("workbench");
    });
    $("ai-copy-ctx-btn").addEventListener("click", async () => {
      const ex = getThreadExercise(getActiveThread());
      if (!ex) {
        toast("当前为自由对话，尚未关联题目上下文");
        return;
      }
      const rec = getExProgress(ex.id);
      const text = [
        `【题目】${ex.isCustom ? "[自建]" : "#" + ex.code} ${ex.title}`,
        `【要求】${ex.requirement}`,
        `【当前SQL】\n${exerciseChatSql(ex)}`,
        `【最近验收】${rec.lastRun ? rec.lastRun.statusText : "尚未运行"}${rec.lastRun?.error ? "：" + rec.lastRun.error : ""}`
      ].join("\n");
      try {
        await navigator.clipboard.writeText(text);
        toast("已复制本题完整上下文，可直接粘贴给外部 AI 讨论");
      } catch (_) {
        toast("当前浏览器限制了剪贴板写入");
      }
    });
    $("ai-form").addEventListener("submit", handleAiSubmit);
    $("ai-stop-btn")?.addEventListener("click", () => {
      stopActiveAiGeneration();
    });
    $("ai-file-input").addEventListener("change", async (e) => {
      const files = [...(e.target.files || [])];
      if (!files.length) return;
      const attachments = state.aiAttachments;
      e.target.value = "";
      let addedCount = 0;
      for (const file of files) {
        const sizeLabel = file.size < 1024 * 1024
          ? `${Math.max(1, Math.round(file.size / 1024))} KB`
          : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
        const isImage = /^image\//i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
        let item = null;
        if (isImage) {
          const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => resolve("");
            reader.readAsDataURL(file);
          });
          if (dataUrl) item = { name: file.name, kind: "image", sizeLabel, dataUrl };
        } else {
          const txt = await file.text();
          item = { name: file.name, kind: "text", sizeLabel, textContent: txt };
        }
        if (item) {
          const existIdx = attachments.findIndex((a) => a.name === item.name && a.sizeLabel === item.sizeLabel);
          if (existIdx >= 0) attachments[existIdx] = item;
          else attachments.push(item);
          addedCount += 1;
        }
      }
      if (attachments !== state.aiAttachments) return;
      renderAttachmentBar();
      if (addedCount > 0) {
        toast(addedCount === 1 ? `已附加作业文件：${files[0].name}` : `已添加 ${addedCount} 个作业文件，当前共 ${state.aiAttachments.length} 个`);
      }
    });
    $("ai-clear-file-btn").addEventListener("click", () => {
      state.aiAttachments = [];
      renderAttachmentBar();
      toast("已移除全部附件");
    });
    $("ai-gen-from-file-btn").addEventListener("click", () => {
      state.aiMode = "generate";
      const thread = getActiveThread();
      thread.mode = "generate";
      saveAiThreads();
      document.querySelectorAll("#ai-mode-list .ai-mode-card").forEach((b) => {
        b.classList.toggle("active", b.dataset.mode === "generate");
      });
      renderAssistantContext();
      $("ai-input").value = "请阅读我上传的作业文件，提取核心 SQL 考点并用校园教务表（或自建测试表）生成一道类似的练习题，方便我存入自建题库练习。";
      $("ai-form").requestSubmit();
    });
    $("ai-input").addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (isAiStreaming) return;
        $("ai-form").requestSubmit();
      }
      if (e.key === "Escape" && isAiStreaming) {
        e.preventDefault();
        stopActiveAiGeneration();
      }
    });

    // 报告页事件
    $("export-html-report-btn").addEventListener("click", exportHtmlReport);
    $("copy-md-report-btn").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(buildMarkdownReport());
        toast("已复制 Markdown 学习报告到剪贴板");
      } catch (_) {
        toast("复制失败，请使用「导出学习报告 HTML」");
      }
    });
    $("clear-progress-btn").addEventListener("click", () => {
      if (!confirm("确定清空本机保存的所有实训进度和错题记录吗？")) return;
      state.progress = { exercises: {}, totalRuns: 0, pitfalls: {}, xp: 0, streak: 0, bestStreak: 0, achievements: [], notebook: [] };
      for (const key of Object.keys(days)) delete days[key];
      for (const key of Object.keys(drafts)) delete drafts[key];
      store("days",days);store("drafts",drafts);store("recent","");lastExercise="";
      saveProgress();
      renderReport();
      renderDashboard();
      toast("已清空本地进度");
    });

    // API 弹窗事件
    ["open-api-modal-top", "open-api-modal-chat", "ai-quick-cfg-btn"].forEach((id) => {
      $(id)?.addEventListener("click", openApiModal);
    });
    $("ai-model-select").addEventListener("change", (e) => {
      const cfg = AIService.loadConfig();
      cfg.model = e.target.value;
      if (!AIService.saveConfig(cfg)) return toast("无法切换模型，请检查浏览器存储权限");
      if (e.target.value) toast(`已切换对话模型为：${e.target.value}`);
    });
    $("cfg-fetch-models-btn").addEventListener("click", async () => {
      const btn = $("cfg-fetch-models-btn");
      btn.disabled = true;
      btn.textContent = "拉取中...";
      try {
        const models = await AIService.fetchUpstreamModels($("cfg-endpoint").value, $("cfg-key").value);
        state.modalAllModels = models;
        if (!state.modalSelectedModels.size && models.length) {
          models.slice(0, 6).forEach((m) => state.modalSelectedModels.add(m));
        }
        if (!$("cfg-model").value.trim() && models.length) {
          $("cfg-model").value = models[0];
        }
        $("cfg-mode").value = "api";
        renderModalModelList();
        toast(`成功从上游拉取 ${models.length} 个可用模型`);
      } catch (err) {
        $("cfg-fetch-status").textContent = "拉取失败";
        toast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "一键拉取上游模型";
      }
    });
    $("cfg-model-search").addEventListener("input", renderModalModelList);
    $("cfg-select-filtered-btn").addEventListener("click", () => {
      const kw = $("cfg-model-search").value.trim().toLowerCase();
      const filtered = kw
        ? state.modalAllModels.filter((m) => m.toLowerCase().includes(kw))
        : state.modalAllModels;
      filtered.forEach((m) => state.modalSelectedModels.add(m));
      if (!$("cfg-model").value.trim() && filtered.length) $("cfg-model").value = filtered[0];
      renderModalModelList();
    });
    $("cfg-clear-models-btn").addEventListener("click", () => {
      state.modalSelectedModels.clear();
      renderModalModelList();
    });
    $("close-api-modal").addEventListener("click", closeApiModal);
    $("cancel-api-modal").addEventListener("click", closeApiModal);
    $("api-modal").addEventListener("click", (e) => {
      if (e.target === $("api-modal")) closeApiModal();
    });
    $("api-config-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const selected = [...state.modalSelectedModels];
      const typedModel = $("cfg-model").value.trim() || selected[0] || "";
      const ok = AIService.saveConfig({
        mode: $("cfg-mode").value,
        endpoint: $("cfg-endpoint").value.trim(),
        model: typedModel,
        apiKey: $("cfg-key").value.trim(),
        rememberKey: $("cfg-remember").checked,
        allModels: state.modalAllModels,
        selectedModels: selected
      });
      if (!ok) return toast("配置未完整保存，请检查浏览器存储权限");
      closeApiModal();
      updateGlobalBadges();
      if (state.view === "assistant") renderAssistantContext();
      if (dockViews.has(state.view)) syncDock();
      toast("接口配置已保存");
    });

    // 实验台事件
    state.labHistory = loadLabHistory();
    renderLabHistory();
    const completion = attachSqlCompletion($("lab-sql"), $("lab-completions"), () => state.labTables);
    $("lab-sql").addEventListener("input", () => {
      updateLabLineNumbers();
      updateLabRunButtonLabel();
    });
    ["mouseup", "keyup", "select"].forEach((evt) => {
      $("lab-sql").addEventListener(evt, updateLabRunButtonLabel);
    });
    $("lab-sql").addEventListener("scroll", () => {
      $("lab-line-nums").scrollTop = $("lab-sql").scrollTop;
    });
    $("lab-sql").addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229 || completion.handleKey(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        runLabSql(e.shiftKey?$("lab-sql").value:null);
      } else if (e.key === "Tab") {
        e.preventDefault();
        const el = $("lab-sql");
        const s = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? el.value.length;
        el.value = el.value.slice(0, s) + "    " + el.value.slice(end);
        el.selectionStart = el.selectionEnd = s + 4;
        updateLabLineNumbers();
      }
    });
    document.querySelectorAll("#lab-snippets button").forEach((btn) => {
      btn.addEventListener("click", () => insertIntoLabEditor(btn.textContent.trim()));
    });
    document.querySelectorAll(".lab-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchLabTab(btn.dataset.tab));
    });
    $("lab-run-btn").addEventListener("click", () => runLabSql());
    $("lab-format-btn").addEventListener("click", () => {
      const el = $("lab-sql");
      if (!el.value.trim()) {
        toast("编辑器里还没有 SQL");
        return;
      }
      el.value = formatLabSqlText(el.value);
      updateLabLineNumbers();
      updateLabRunButtonLabel();
      toast("已格式化当前 SQL");
    });
    $("lab-clear-btn").addEventListener("click", () => {
      $("lab-sql").value = "";
      updateLabLineNumbers();
      updateLabRunButtonLabel();
      $("lab-sql").focus();
    });
    $("lab-load-school-btn").addEventListener("click", loadCampusIntoLab);
    $("lab-gen-ex-btn").addEventListener("click", () => {
      if (!state.labTables.length) {
        toast("请先导入 .sql/.db 文件或载入教务 5 表，再基于库表出题");
        return;
      }
      startNewAiThread({ mode: "generate", title: "实验台库表出题" });
      switchView("assistant");
      state.aiAttachments.push(labContextAttachment());
      renderAttachmentBar();
      $("ai-input").value = "请根据我附带的 SQL 实验台全部表结构，出一道难度适中的综合 SQL 练习题（附带标准建表/测试数据 setupSql 和参考答案），方便我一键存入自建题库做题。";
      $("ai-input").focus();
    });
    $("lab-export-sql-btn").addEventListener("click", async () => {
      try {
        const dump = await state.labDb.exportSqlDump({ includeData: true });
        const blob = new Blob(["\uFEFF" + dump], { type: "text/sql;charset=utf-8;" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `lab-export-${new Date().toISOString().slice(0, 10)}.sql`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast("已导出当前实验台完整 .sql 脚本（含表结构与数据）");
      } catch (err) {
        toast(err.message);
      }
    });
    $("lab-browse-search").addEventListener("input", async (e) => {
      state.labBrowseSearch = e.target.value;
      state.labBrowsePage = 0;
      await loadLabBrowsePage();
    });
    $("lab-browse-search-clear").addEventListener("click", async () => {
      state.labBrowseSearch = "";
      $("lab-browse-search").value = "";
      state.labBrowsePage = 0;
      await loadLabBrowsePage();
    });
    $("lab-browse-prev").addEventListener("click", async () => {
      if (state.labBrowsePage > 0) {
        state.labBrowsePage -= 1;
        await loadLabBrowsePage();
      }
    });
    $("lab-browse-next").addEventListener("click", async () => {
      if ((state.labBrowsePage + 1) * state.labBrowsePageSize < state.labBrowseTotal) {
        state.labBrowsePage += 1;
        await loadLabBrowsePage();
      }
    });
    $("lab-browse-csv").addEventListener("click", async () => {
      if (!state.labActiveTable) return;
      try {
        const data = await state.labDb.previewTable(state.labActiveTable, 5000, 0, state.labBrowseSearch);
        exportCsvFile(data.columns, data.values, `${state.labActiveTable}.csv`);
        toast(`已导出 ${state.labActiveTable}.csv（${data.values.length} 行）`);
      } catch (err) {
        toast(`导出失败：${err.message}`);
      }
    });
    $("lab-reset-btn").addEventListener("click", async () => {
      if (state.labTables.length) {
        const ok = await openConfirmDialog({
          title: `确认清空${labSources[state.labSource].name}`,
          message: `将删除「${labSources[state.labSource].name}」中的 ${state.labTables.length} 张表，另一个库不受影响。此操作无法撤销。`,
          confirmText: "确认清空"
        });
        if (!ok) return;
      }
      await state.labDb.resetEmpty();
      await persistLabSnapshot();
      resetLabBrowser();
      state.labActiveTable = null;
      state.labLastError = null;
      $("lab-browse-name").textContent = "未选表";
      $("lab-browse-bar").hidden = true;
      resetBrowseLayout();
      $("lab-browse-box").innerHTML = `<div class="empty-box">数据库已清空重建。</div>`;
      $("lab-structure-box").innerHTML = `<div class="empty-box">点击左侧任意一张表名查看字段结构与建表 DDL。</div>`;
      $("lab-output-box").innerHTML = `<div class="empty-box">已重建空库，等待运行 SQL。</div>`;
      $("lab-status-pill").className = "status-pill waiting";
      $("lab-status-pill").textContent = "空库待操作";
      await refreshLabSchema();
      toast("已清空并重建空库");
    });
    $("lab-export-db-btn").addEventListener("click", () => {
      try {
        const bytes = state.labDb.exportBinary();
        const blob = new Blob([bytes], { type: "application/octet-stream" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `lab-database-${new Date().toISOString().slice(0, 10)}.db`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast("已导出 SQLite .db 数据库文件");
      } catch (err) {
        toast(err.message);
      }
    });
    $("lab-file-input").addEventListener("change", async (e) => {
      const files = e.target.files;
      if (!files || !files.length) return;
      try {
        await importLabFiles(files);
      } finally {
        e.target.value = "";
      }
    });

    // SQL 实验台拖拽导入多个 .sql / .db 文件
    const labView = $("view-lab");
    const labDropOverlay = $("lab-drop-overlay");
    let labDragDepth = 0;
    const hasDraggedFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");

    labView.addEventListener("dragenter", (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      labDragDepth += 1;
      labDropOverlay.hidden = false;
    });
    labView.addEventListener("dragover", (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    labView.addEventListener("dragleave", (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      labDragDepth = Math.max(0, labDragDepth - 1);
      if (labDragDepth === 0) labDropOverlay.hidden = true;
    });
    labView.addEventListener("drop", async (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      labDragDepth = 0;
      labDropOverlay.hidden = true;
      if (e.dataTransfer?.files?.length) {
        await importLabFiles(e.dataTransfer.files);
      }
    });

    // 快速建表向导
    $("lab-new-table-btn").addEventListener("click", () => {
      $("ct-table-name").value = "";
      $("ct-columns-wrap").replaceChildren();
      addCreateTableRow("id", "INTEGER", true);
      addCreateTableRow("name", "TEXT", false);
      $("create-table-modal").hidden = false;
    });
    $("ct-add-col-btn").addEventListener("click", () => addCreateTableRow("", "TEXT", false));
    $("close-ct-modal").addEventListener("click", () => ($("create-table-modal").hidden = true));
    $("cancel-ct-modal").addEventListener("click", () => ($("create-table-modal").hidden = true));
    $("create-table-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const tName = $("ct-table-name").value.trim();
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tName)) {
        toast("表名只能包含英文字母、数字和下划线，且不能以数字开头");
        return;
      }
      const rows = [...$("ct-columns-wrap").querySelectorAll(".ct-col-row")];
      const defs = [];
      for (const r of rows) {
        const cName = r.querySelector(".ct-col-name").value.trim();
        const cType = r.querySelector(".ct-col-type").value;
        const isPk = r.querySelector(".ct-col-pk").checked;
        if (!cName) continue;
        defs.push(`${cName} ${cType}${isPk ? " PRIMARY KEY" : ""}`);
      }
      if (!defs.length) {
        toast("请至少定义一个有效字段");
        return;
      }
      const createSql = `CREATE TABLE ${tName} (\n    ${defs.join(",\n    ")}\n);`;
      $("create-table-modal").hidden = true;
      newQuery(createSql,tName);
      await runLabSql(createSql);
    });

    loadExercise(getExercise(lastExercise).id);
    setAiRuntimeStatus({ phase: "idle" });
    renderDashboard();
    restoreLabSnapshot().then(prepareLab).catch(err=>toast(`实验台初始化失败：${err.message}`));
  }

  document.addEventListener("DOMContentLoaded", init);
})();

