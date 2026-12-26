
function attachSqlCompletion(editor, menu, getTables, {queryOnly=false}={}) {
  const dialect = CodeMirror.resolveMode("text/x-sqlite");
  const functions = new Set([
    "COUNT", "SUM", "AVG", "MIN", "MAX", "ROUND", "COALESCE", "IFNULL", "NULLIF",
    "ABS", "LENGTH", "SUBSTR", "REPLACE", "LOWER", "UPPER", "TRIM", "GROUP_CONCAT",
    "DATE", "TIME", "DATETIME", "STRFTIME", "ROW_NUMBER", "RANK", "DENSE_RANK", "LAG", "LEAD",
    ...queryOnly ? [] : ["YEAR","MONTH","DAY","DATEDIFF","CURDATE","NOW","CHAR_LENGTH"]
  ]);
  const keywords = new Set([
    "SELECT", "FROM", "WHERE", "LEFT JOIN", "INNER JOIN", "JOIN", "GROUP BY", "ORDER BY",
    "HAVING", "LIMIT", "DISTINCT", "INSERT INTO", "UPDATE", "DELETE FROM", "CREATE TABLE",
    "ALTER TABLE", "DROP TABLE", "CREATE VIEW", "PRIMARY KEY", "FOREIGN KEY", "NOT NULL",
    "IS NULL", "IS NOT NULL", "UNION ALL", "PARTITION BY", "OVER", "RETURNING", "WINDOW",
    ...Object.keys(dialect.keywords).map(k => k.toUpperCase())
  ]);
  const types = Object.keys(dialect.builtin).map(t => t.toUpperCase());
  const suggestions = queryOnly ? [
    "SELECT","FROM","WHERE","LEFT JOIN","INNER JOIN","JOIN","GROUP BY","ORDER BY",
    "HAVING","LIMIT","DISTINCT","AS","ON","AND","OR","NOT","IN","BETWEEN","LIKE",
    "IS NULL","IS NOT NULL","NULL","ASC","DESC","WITH","EXISTS","CASE","WHEN","THEN",
    "ELSE","END","UNION","UNION ALL","EXCEPT","INTERSECT","CROSS JOIN","RIGHT JOIN",
    "FULL JOIN","USING","OFFSET","CAST","OVER","PARTITION BY","WINDOW","WITH RECURSIVE"
  ] : keywords;
  const signature={
    COUNT:"字段或 *", SUM:"数值", AVG:"数值", MIN:"表达式", MAX:"表达式",
    ROUND:"数值, 小数位数", COALESCE:"值1, 值2, …", IFNULL:"值, 替代值",NULLIF:"值1, 值2",
    SUBSTR:"文本, 起点, 长度", REPLACE:"文本, 查找, 替换", GROUP_CONCAT:"字段, 分隔符",
    STRFTIME:"格式, 时间",LAG:"字段, 偏移量",LEAD:"字段, 偏移量", RANK:"",DENSE_RANK:"",ROW_NUMBER:"",
    YEAR:"日期",MONTH:"日期",DAY:"日期",DATEDIFF:"结束日期, 开始日期",CURDATE:"",NOW:"",CHAR_LENGTH:"文本"
  };
  const functionHint=fn=>`${fn}(${signature[fn]??"表达式"})`;
  let items = [];
  let active = 0;
  let range;
  let inserting = false;

  function identifier(name) {
    return /^[\p{L}_][\p{L}\p{N}_$]*$/u.test(name) && !keywords.has(name.toUpperCase())
      ? name : `"${name.replace(/"/g, '""')}"`;
  }

  function unquote(name) {
    return name.replace(/^["`\[]|["`\]]$/g, "").replace(/""/g, '"').replace(/``/g, "`").toLowerCase();
  }

  // Use the SQLite lexer so quoted values, comments and other statements can't supply aliases.
  function statementAt(sql, pos) {
    let masked = "";
    let blocked = false;
    CodeMirror.runMode(sql, dialect, (token, style) => {
      const skip = style === "string" || style === "comment";
      if (masked.length < pos && pos <= masked.length + token.length &&
          (skip || /^["`]/.test(token))) blocked = true;
      masked += skip ? " ".repeat(token.length) : token;
    });
    if (blocked) return null;
    const before = masked.slice(0, pos);
    const left = before.slice(before.lastIndexOf(";") + 1);
    const right = masked.slice(pos).split(";", 1)[0];
    return { left, sql: left + right };
  }

  function suggest(explicit) {
    close();
    const pos = editor.selectionStart;
    if (pos !== editor.selectionEnd || editor !== document.activeElement) return;
    const sql = editor.value;
    const prefix = sql.slice(0, pos).match(/[\p{L}\p{N}_$]+$/u)?.[0] || "";
    if (/^\d/.test(prefix) || (!explicit && !prefix && !/[.\s]/.test(sql[pos - 1] || ""))) return;
    const context = statementAt(sql, pos);
    if (!context) return;
    const prior = context.left.slice(0, context.left.length - prefix.length);
    const qualifier = prior.match(/("[^"]+"|`[^`]+`|\[[^\]]+\]|[\p{L}\p{N}_$]+)\s*\.\s*$/u)?.[1];
    const tablePosition = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|REFERENCES)\s+$/i.test(prior);
    if (!explicit && !prefix && !qualifier && !tablePosition) return;
    const tables = getTables();
    const byName = new Map(tables.map(t => [t.name.toLowerCase(), t]));
    const aliases = new Map();
    const sources = new Set();
    const tokens = context.sql.match(/"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]+\]|[\p{L}\p{N}_$]+|[(),.]/gu) || [];
    for (let i = 0; i < tokens.length; i++) {
      if (!/^(FROM|JOIN|UPDATE|INTO)$/i.test(tokens[i])) continue;
      const table = byName.get(unquote(tokens[i + 1] || ""));
      if (!table) continue;
      sources.add(table);
      const alias = tokens[i + (/^AS$/i.test(tokens[i + 2]) ? 3 : 2)];
      if (alias && !keywords.has(alias.toUpperCase()) && !/^[(),.]$/.test(alias)) {
        aliases.set(unquote(alias), table);
      }
    }

    const search = prefix.toLowerCase();
    const seen = new Set();
    function add(label, detail, insert = label, isFunction = false) {
      if (items.length >= 60) return;
      const key = label.toLowerCase();
      if (!key.startsWith(search) || seen.has(key) || (!explicit && prefix === insert)) return;
      seen.add(key);
      items.push({ label, detail, insert, isFunction });
    }

    function columns(table) {
      for (const column of table.columns) {
        if (items.length >= 60) break;
        const note=table.columnNotes?.[column.name];
        add(column.name, [table.name,column.type,note].filter(Boolean).join(" · "), identifier(column.name));
      }
    }

    if (qualifier) {
      const name = unquote(qualifier);
      const table = aliases.get(name) || byName.get(name);
      if (table) columns(table);
    } else if (tablePosition) {
      for (const t of tables) add(t.name, t.label || "表", identifier(t.name));
    } else {
      for (const t of sources) columns(t);
      const expression = /(?:\b(?:SELECT|DISTINCT|WHERE|HAVING|AND|OR|BY|ON)|[(,=])\s*$/i.test(prior);
      if (expression) {
        for (const fn of functions) add(fn, functionHint(fn), fn + "()", true);
        if (!sources.size) tables.forEach(columns);
      }
      for (const keyword of suggestions) {
        if (!functions.has(keyword)) add(keyword, "关键字");
      }
      if (!expression) {
        for (const fn of functions) add(fn, functionHint(fn), fn + "()", true);
      }
      for (const t of tables) add(t.name, t.label || "表", identifier(t.name));
      if (!expression && !sources.size) tables.forEach(columns);
      for (const type of types) add(type, "数据类型");
    }
    if (!items.length) return;
    const suffix = sql.slice(pos).match(/^[\p{L}\p{N}_$]+/u)?.[0] || "";
    range = { start: pos - prefix.length, end: pos + suffix.length, pos };
    menu.replaceChildren(...items.map((item, index) => {
      const option = document.createElement("div");
      option.id = `${menu.id}-option-${index}`;
      option.setAttribute("role", "option");
      const name = document.createElement("span");
      name.textContent = item.isFunction ? item.insert : item.label;
      const detail = document.createElement("small");
      detail.textContent = item.detail;
      option.title = `${name.textContent} · ${item.detail}`;
      option.append(name, detail);
      option.addEventListener("mousemove", () => select(index));
      option.addEventListener("click", () => accept(index));
      return option;
    }));
    menu.hidden = false;
    menu.scrollTop = 0;
    position();
    select(0);
  }

  function position() {
    if (menu.hidden) return;
    const rect = editor.getBoundingClientRect();
    const caret = getCaretCoordinates(editor, range.pos);
    const top = rect.top + caret.top - editor.scrollTop;
    if (top + caret.height < rect.top || top > rect.bottom || top < 0 || top > innerHeight) return close();
    const below = innerHeight - top - caret.height - 12;
    const above = top - 12;
    const flip = below < 170 && above > below;
    menu.style.maxHeight = `${Math.min(234, flip ? above : below)}px`;
    const left = rect.left + caret.left - editor.scrollLeft;
    menu.style.left = `${Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${flip ? top - menu.offsetHeight - 4 : top + caret.height + 4}px`;
  }

  function close() {
    menu.hidden = true;
    editor.removeAttribute("aria-activedescendant");
    items = [];
    active = 0;
  }

  function select(index) {
    if (menu.hidden) return;
    menu.children[active].setAttribute("aria-selected", "false");
    active = (index + items.length) % items.length;
    const option = menu.children[active];
    option.setAttribute("aria-selected", "true");
    editor.setAttribute("aria-activedescendant", option.id);
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
    }
  }

  function accept(index) {
    const item = items[index];
    close();
    if (!item || editor.selectionStart !== range.pos || editor.selectionEnd !== range.pos) return;
    const hasParen = item.isFunction && /^\s*\(/.test(editor.value.slice(range.end));
    const text = hasParen ? item.label : item.insert;
    inserting = true;
    try {
      editor.setSelectionRange(range.start, range.end);
      // Native insertion keeps Ctrl+Z available in browsers that support it.
      if (!document.execCommand?.("insertText", false, text)) {
        editor.setRangeText(text, range.start, range.end, "end");
        editor.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const pos = range.start + text.length - (item.isFunction && !hasParen ? 1 : 0);
      editor.setSelectionRange(pos, pos);
    } finally {
      inserting = false;
    }
  }

  function handleKey(event) {
    const key = event.key;
    if ((event.ctrlKey || event.metaKey) && key === " ") {
      event.preventDefault();
      suggest(true);
      return true;
    }
    if (menu.hidden) return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      close();
      return false;
    }
    if (key === "ArrowDown" || key === "ArrowUp") select(active + (key === "ArrowDown" ? 1 : -1));
    else if (key === "Tab" || key === "Enter") accept(active);
    else if (key === "Escape") close();
    else {
      if (["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(key)) close();
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  editor.addEventListener("input", event => {
    if (!inserting && !event.isComposing) suggest(false);
  });
  editor.addEventListener("compositionstart", close);
  editor.addEventListener("compositionend", () => suggest(false));
  editor.addEventListener("blur", close);
  editor.addEventListener("pointerdown", close);
  menu.addEventListener("mousedown", event => event.preventDefault());
  window.addEventListener("resize", close);
  window.addEventListener("scroll", event => {
    if (!menu.hidden && event.target !== menu) position();
  }, true);
  return { handleKey, close };
}

