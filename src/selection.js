function setupSelectionHelp() {
  const bar = document.createElement("div");
  bar.id = "sql-selection-help";
  bar.hidden = true;
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "向 AI 助教询问选中的 SQL");
  bar.innerHTML = ico("Sparkles", 15);
  document.body.append(bar);
  let editor = null;
  let dragging = false;

  function hide() {
    bar.hidden = true;
    editor = null;
  }

  function show(el) {
    if (dragging || document.activeElement !== el) return;
    const {selectionStart:start, selectionEnd:end} = el;
    if (start === end || !el.value.slice(start, end).trim()) return hide();
    const rect = el.getBoundingClientRect();
    const caret = getCaretCoordinates(el, el.selectionDirection === "backward" ? start : end);
    const y = Math.max(rect.top, Math.min(rect.bottom - caret.height, rect.top + caret.top - el.scrollTop));
    if (!rect.width || y < 0 || y > innerHeight) return hide();
    editor = el;
    bar.hidden = false;
    const w = bar.offsetWidth, h = bar.offsetHeight;
    const x = rect.left + caret.left - el.scrollLeft;
    const left = Math.max(6, Math.min(x - w / 2, innerWidth - w - 6));
    const below = y + caret.height + 5;
    bar.style.left = `${left}px`;
    bar.style.top = `${below + h < innerHeight - 6 ? below : Math.max(6, y - h - 5)}px`;
  }

  for (const [name, request] of [
    ["解释", "请用简单的话解释这段 SQL 的作用。"],
    ["检查", "请检查这段 SQL，指出需要注意的地方和原因。"],
    ["优化", "请在保持查询含义不变的前提下，给出这段 SQL 的优化建议。"]
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.title = `请 AI ${name}选中的 SQL`;
    button.onclick = () => {
      if (!editor || !editor.closest(".view.active")) return hide();
      const sql = editor.value.slice(editor.selectionStart, editor.selectionEnd);
      hide();
      if (!sql.trim()) return;
      // Open the right conversation before appending to its unsent draft.
      openDock(true);
      const input = $("ai-input");
      input.value += `${input.value ? "\n\n" : ""}${request}\n\`\`\`sql\n${sql}\n\`\`\``;
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.scrollTop = input.scrollHeight;
    };
    bar.append(button);
  }
  bar.addEventListener("mousedown", e => e.preventDefault());
  document.addEventListener("pointerdown", e => {
    if (bar.contains(e.target)) return;
    hide();
    dragging = e.button === 0 && e.target.matches("#lab-sql,#wb-sql");
  });
  document.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    const active = document.activeElement;
    if (active?.matches("#lab-sql,#wb-sql")) show(active);
  });
  document.addEventListener("pointercancel", () => { dragging = false; });
  for (const el of [$("lab-sql"), $("wb-sql")]) {
    el.addEventListener("select", () => show(el));
    el.addEventListener("input", hide);
    el.addEventListener("keydown", e => {
      if (e.altKey && e.key === "ArrowDown" && editor === el) {
        e.preventDefault();
        bar.querySelector("button").focus({preventScroll:true});
      } else if (!["Escape", "Alt", "Shift", "Control", "Meta"].includes(e.key)) hide();
    });
  }
  document.addEventListener("keydown", e => {
    if (!editor || e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    if (bar.contains(e.target)) editor.focus({preventScroll:true});
    hide();
  }, true);
  document.addEventListener("focusin", e => {
    if (e.target !== editor && !bar.contains(e.target)) hide();
  });
  document.addEventListener("contextmenu", hide);
  window.addEventListener("resize", hide);
  window.addEventListener("scroll", e => {
    if (editor && e.target.contains?.(editor)) hide();
  }, true);
  window.addEventListener("blur", () => { dragging = false; hide(); });
}

function enhanceReplyCode(body) {
  for (const pre of body.querySelectorAll("pre.md-code")) {
    if (pre.parentElement.classList.contains("reply-code")) continue;
    const code = pre.querySelector("code");
    if (!code) continue;
    const raw = code.textContent;
    const lang = pre.dataset.lang || "SQL / 代码";
    const sql = /^(?:sql|sqlite\d*|mysql|postgresql|pgsql|tsql|sql\s*\/\s*代码)$/i.test(lang);
    if (sql && window.CodeMirror?.runMode && raw.length < 60000) {
      CodeMirror.runMode(raw, "text/x-sql", code, {tabSize:4});
    }
    const block = document.createElement("div");
    block.className = "reply-code";
    const header = document.createElement("div");
    header.className = "reply-code-head";
    const label = document.createElement("span");
    label.textContent = sql ? "SQL" : lang;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "mini";
    copy.title = sql ? "复制 SQL" : "复制代码";
    copy.setAttribute("aria-label", copy.title);
    copy.innerHTML = ico("Copy", 15);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(raw);
        copy.innerHTML = ico("Check", 15);
        setTimeout(() => { copy.innerHTML = ico("Copy", 15); }, 1400);
      } catch {
        window.getSelection().selectAllChildren(code);
        toast("浏览器未允许复制，已选中代码");
      }
    };
    pre.before(block);
    header.append(label, copy);
    block.append(header, pre);
  }
}
