
"use strict";

const SQL_TIMEOUT_MS = 4000;

function sqliteWorker() {
  const engine = bundledSqlite()();

  function firstKeyword(sql) {
    return sql.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, "");
  }

  function runQuery(database, sql) {
    if (!/^(SELECT|WITH)\b/i.test(firstKeyword(sql))) {
      throw new Error("请输入一条 SELECT 或 WITH 查询。");
    }

    const iterator = database.iterateStatements(sql);
    let statement;
    try {
      statement = iterator.next().value;
      if (!statement) throw new Error("请输入 SQL。");
      const columns = statement.getColumnNames();
      const values = [];
      while (statement.step()) {
        if (values.length === 200) throw new Error("结果超过 200 行，请检查查询条件。");
        values.push(statement.get());
      }
      if (!iterator.next().done) throw new Error("每次只能运行一条查询。");
      return { columns, values };
    } finally {
      statement?.free();
    }
  }

  self.onmessage = async ({ data: { tables, sql, setup, checks } }) => {
    let database;
    let stage = "setup";
    try {
      const SQL = await engine;
      database = new SQL.Database();
      for (const { name, schema, columns, values } of tables) {
        database.run(`CREATE TABLE ${name} (${schema});`);
        const placeholders = columns.map(() => "?").join(", ");
        const insert = database.prepare(`INSERT INTO ${name} VALUES (${placeholders});`);
        try {
          for (const row of values) insert.run(row);
        } finally {
          insert.free();
        }
      }
      if (setup) {
        for (const statement of database.iterateStatements(setup)) {
          try {
            if (!/^(?:CREATE\s+TABLE\b|INSERT\s+INTO\b)/i.test(firstKeyword(statement.getSQL()))) {
              throw new Error("测试数据区域接受 CREATE TABLE 和 INSERT INTO 语句。");
            }
            statement.run();
          } finally {
            statement.free();
          }
        }
      }
      database.run("PRAGMA query_only = ON;");
      stage = "query";
      const result = runQuery(database, sql);
      if (checks) {
        result.tests=[];
        for (const test of checks) {
          database.close();
          database = new SQL.Database();
          for(const t of test.tables){
            database.run(`CREATE TABLE ${t.name} (${t.schema})`);
            const insert=database.prepare(`INSERT INTO ${t.name} VALUES (${t.columns.map(()=>'?')})`);
            try { for(const row of t.values)insert.run(row); } finally { insert.free(); }
          }
          database.run("PRAGMA query_only = ON");
          const expected=runQuery(database,test.solution);
          try { result.tests.push({expected,actual:runQuery(database,sql)}); }
          catch(err){result.tests.push({expected,error:err.message});}
        }
      }
      self.postMessage({ result });
    } catch (error) {
      self.postMessage({ error: String(error.message || error), stage });
    } finally {
      database?.close();
    }
  };
}

async function executeSql(tables, sql, { setup = "", checks } = {}) {
  if (typeof bundledSqlite !== "function") {
    throw new Error("找不到 SQLite 文件。请解压整个文件夹后重新打开 index.html。");
  }
  const source = `${bundledSqlite.toString()}\n(${sqliteWorker.toString()})();`;
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  let worker;
  let timer;
  try {
    worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("查询超过 4 秒，已停止。请检查循环或连接条件。")), SQL_TIMEOUT_MS);
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Object.assign(new Error(data.error), { stage: data.stage }));
        else resolve(data.result);
      };
      worker.onerror = () => reject(new Error("SQLite 启动失败。请用新版 Edge 或 Chrome 打开。"));
      worker.postMessage({ tables, sql, setup, checks });
    });
  } finally {
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}

/**
 * 自由实验台数据库会话：
 * 在内存中持久化一个真实可写 SQLite 实例，支持建表、增删改查、导入 .sql/.db 和导出 .db。
 */
class LabDatabase {
  // Course exercises use ISO dates. sql.js reopens the connection on export.
  registerCourseFunctions(){
    const parts=value=>{
      const m=String(value).match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[ T])/);
      if(!m)return null;
      const [y,mo,d]=m.slice(1).map(Number);
      const time=Date.UTC(y,mo-1,d);
      const date=new Date(time);
      return date.getUTCFullYear()===y&&date.getUTCMonth()===mo-1&&date.getUTCDate()===d?[y,mo,d,time]:null;
    };
    for(const [i,name] of ["YEAR","MONTH","DAY"].entries()){
      this.db.create_function(name,v=>parts(v)?.[i]??null);
    }
    this.db.create_function("DATEDIFF",(a,b)=>{
      const x=parts(a),y=parts(b);
      return x&&y?(x[3]-y[3])/86400000:null;
    });
    this.db.create_function("CHAR_LENGTH",s=>s==null?null:Array.from(String(s)).length);
    const local=()=>{
      const d=new Date();
      return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString();
    };
    this.db.create_function("CURDATE",()=>local().slice(0,10));
    this.db.create_function("NOW",()=>local().slice(0,19).replace("T"," "));
  }

  constructor() {
    this.db = null;
    this.SQL = null;
  }

  async ensureReady() {
    if (this.db) return this.db;
    if (typeof bundledSqlite !== "function") {
      throw new Error("找不到 SQLite 文件。请解压整个文件夹后重新打开 index.html。");
    }
    this.SQL = await bundledSqlite()();
    this.db = new this.SQL.Database();
    this.registerCourseFunctions();
    return this.db;
  }

  async resetEmpty() {
    const SQL = this.SQL || (await bundledSqlite()());
    this.SQL = SQL;
    this.db?.close();
    this.db = new SQL.Database();
    this.registerCourseFunctions();
  }

  async loadBinary(uint8Array) {
    const SQL = this.SQL || (await bundledSqlite()());
    this.SQL = SQL;
    const nextDb = new SQL.Database(uint8Array);
    // 校验文件确实是合法 SQLite 库
    nextDb.exec("SELECT name FROM sqlite_master WHERE type='table' LIMIT 1;");
    this.db?.close();
    this.db = nextDb;
    this.registerCourseFunctions();
  }

  exportBinary() {
    if (!this.db) throw new Error("数据库尚未初始化。");
    const buffer=this.db.export();
    this.registerCourseFunctions();
    return buffer;
  }

  /**
   * 把 MySQL/Navicat 导出的常见 .sql 语法自动清洗为 SQLite 可执行语句
   * 返回清洗后的 SQL 文本和跳过/兼容转换说明，方便界面给出透明反馈。
   */
  static preprocessMysqlScript(rawSql) {
    const notices = [];
    const addNotice = (msg) => {
      if (msg && !notices.includes(msg)) notices.push(msg);
    };

    let text = String(rawSql || "")
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n");

    // 1. 移除 DELIMITER 切换及其包裹的 MySQL 触发器 / 存储过程 / 函数 / 事件块
    const rawLines = text.split("\n");
    const keptLines = [];
    let customDelimiter = ";";
    let delimiterBlockBuffer = [];

    const flushCustomBlock = () => {
      const snippet = delimiterBlockBuffer.join("\n").trim();
      delimiterBlockBuffer = [];
      if (!snippet) return;
      const match = snippet.match(/\bCREATE\s+(?:DEFINER\s*=\s*\S+\s+)?(TRIGGER|PROCEDURE|FUNCTION|EVENT)\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?([^`"\]\s(]+)[`"\]]?/i);
      if (match) {
        addNotice(`已跳过 MySQL ${match[1].toUpperCase()}「${match[2]}」（SQLite 不兼容 MySQL 触发器/过程语法）`);
      } else {
        addNotice("已跳过 DELIMITER 自定义分隔符代码块（常见于 MySQL 触发器或存储过程）");
      }
    };

    for (const line of rawLines) {
      const delimMatch = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
      if (delimMatch) {
        if (customDelimiter !== ";") flushCustomBlock();
        customDelimiter = delimMatch[1];
        continue;
      }
      if (customDelimiter !== ";") {
        const trimmed = line.trim();
        if (trimmed === customDelimiter) {
          flushCustomBlock();
        } else if (trimmed.endsWith(customDelimiter)) {
          delimiterBlockBuffer.push(line.slice(0, line.lastIndexOf(customDelimiter)));
          flushCustomBlock();
        } else {
          delimiterBlockBuffer.push(line);
        }
        continue;
      }
      keptLines.push(line);
    }
    if (customDelimiter !== ";") flushCustomBlock();
    text = keptLines.join("\n");

    // 2. 移除块注释（含 /*!40101 ... */ MySQL 条件注释）与单行注释
    text = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*--[^\n]*$/gm, "")
      .replace(/^\s*#[^\n]*$/gm, "");

    // 3. 移除常见的 MySQL 环境设置 / 会话控制 / 库级语句
    const stripPatterns = [
      [/^\s*SET\s+(?:NAMES|CHARACTER\s+SET|FOREIGN_KEY_CHECKS|SQL_MODE|TIME_ZONE|UNIQUE_CHECKS|AUTOCOMMIT|SQL_NOTES|@[\w]+)\b[^;]*;\s*$/gim, "已自动忽略 MySQL 会话设置语句（如 SET NAMES / FOREIGN_KEY_CHECKS）"],
      [/^\s*USE\s+[`"]?[\w-]+[`"]?\s*;\s*$/gim, "已自动忽略 USE 数据库切换语句"],
      [/^\s*CREATE\s+DATABASE\b[\s\S]*?;\s*$/gim, "已自动忽略 CREATE DATABASE 语句（已在当前实验库中执行）"],
      [/^\s*DROP\s+DATABASE\b[\s\S]*?;\s*$/gim, "已自动忽略 DROP DATABASE 语句"],
      [/^\s*LOCK\s+TABLES\b[\s\S]*?;\s*$/gim, "已自动忽略 LOCK TABLES 锁表语句"],
      [/^\s*UNLOCK\s+TABLES\s*;\s*$/gim, "已自动忽略 UNLOCK TABLES 解锁语句"],
      [/^\s*DROP\s+(?:TRIGGER|PROCEDURE|FUNCTION|EVENT)\b[^;]*;\s*$/gim, "已跳过 DROP TRIGGER / PROCEDURE 等 MySQL 过程对象语句"]
    ];
    for (const [regex, notice] of stripPatterns) {
      if (regex.test(text)) {
        addNotice(notice);
        text = text.replace(regex, "");
      }
    }

    // 4. 按字符串安全的方式清理 CREATE TABLE 内部 MySQL 专属语法
    const cleanCreateTable = (stmt) => {
      let converted = stmt;
      const hadEngine = /\)\s*(?:ENGINE|DEFAULT\s+CHARSET|CHARSET|COLLATE|AUTO_INCREMENT|ROW_FORMAT|COMMENT)\s*=?\s*[^;]*;?\s*$/i.test(converted);
      // 去掉表尾 ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ...
      converted = converted.replace(/\)\s*(?:(?:ENGINE|DEFAULT\s+CHARSET|CHARSET|DEFAULT\s+COLLATE|COLLATE|AUTO_INCREMENT|ROW_FORMAT|COMMENT|STATS_PERSISTENT|PACK_KEYS)\s*=?\s*(?:'[^']*'|\S+)\s*)+;?\s*$/i, ");");
      if (hadEngine) addNotice("已将 MySQL 表尾选项（ENGINE / CHARSET / COLLATE 等）适配为 SQLite");

      // 去掉字段级 MySQL 修饰语
      converted = converted
        .replace(/\bCHARACTER\s+SET\s+[\w-]+/gi, "")
        .replace(/\bCOLLATE\s+[\w-]+/gi, "")
        .replace(/\bCOMMENT\s+'(?:''|\\'|[^'])*'/gi, "")
        .replace(/\bON\s+UPDATE\s+CURRENT_TIMESTAMP(?:\(\d*\))?/gi, "")
        .replace(/\bUNSIGNED\b/gi, "")
        .replace(/\bZEROFILL\b/gi, "")
        .replace(/\bAUTO_INCREMENT\b/gi, "")
        .replace(/\bUSING\s+(?:BTREE|HASH)\b/gi, "");

      // 去掉表内单独声明的 KEY / INDEX / FULLTEXT KEY / SPATIAL KEY / CONSTRAINT ... FOREIGN KEY
      const hadIndexOrFk = /,\s*\n?\s*(?:(?:UNIQUE|FULLTEXT|SPATIAL)\s+)?(?:KEY|INDEX)\s+|,\s*\n?\s*CONSTRAINT\s+/i.test(converted);
      const lines = converted.split("\n");
      const filtered = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (/^(?:(?:UNIQUE|FULLTEXT|SPATIAL)\s+)?(?:KEY|INDEX)\s+[`"\[]?[^`"\[\s(]+[`"\]]?\s*\(/i.test(trimmed)) {
          continue;
        }
        if (/^CONSTRAINT\s+[`"\[]?[^`"\[\s]+[`"\]]?\s+FOREIGN\s+KEY\b/i.test(trimmed)) {
          continue;
        }
        if (/^FOREIGN\s+KEY\s*\(/i.test(trimmed)) {
          continue;
        }
        filtered.push(line);
      }
      converted = filtered.join("\n");
      if (hadIndexOrFk) {
        addNotice("已移除建表语句中的 MySQL 二级索引 / 外键约束子句，避免分表导入顺序冲突");
      }

      // 兼容常见 MySQL 数据类型
      converted = converted
        .replace(/\b(?:tiny|small|medium|big)?int(?:\(\d+\))?/gi, "INTEGER")
        .replace(/\b(?:var)?char\(\d+\)/gi, "TEXT")
        .replace(/\b(?:tiny|medium|long)?text\b/gi, "TEXT")
        .replace(/\b(?:date|datetime|timestamp|time|year)(?:\(\d+\))?/gi, "TEXT")
        .replace(/\b(?:decimal|numeric|float|double)(?:\(\d+(?:\s*,\s*\d+)?\))?/gi, "REAL")
        .replace(/\benum\s*\([^)]*\)/gi, "TEXT")
        .replace(/\bset\s*\([^)]*\)/gi, "TEXT")
        .replace(/\b(?:tiny|medium|long)?blob\b/gi, "BLOB")
        .replace(/\b(?:var)?binary\(\d+\)/gi, "BLOB");

      // 修复因删除索引/外键行导致右括号前的多余逗号
      converted = converted.replace(/,(\s*\)\s*;?\s*)$/, "$1");
      return converted;
    };

    // 5. 按引号安全的方式切分 SQL 语句，避免字符串内的分号或 \' 被误拆
    const splitStatements = (sql) => {
      const stmts = [];
      let current = "";
      let inSingle = false;
      let inDouble = false;
      let inBacktick = false;
      for (let i = 0; i < sql.length; i += 1) {
        const ch = sql[i];
        const next = sql[i + 1];
        if (inSingle) {
          if (ch === "\\" && next === "'") {
            current += "''";
            i += 1;
            continue;
          }
          if (ch === "'" && next === "'") {
            current += "''";
            i += 1;
            continue;
          }
          if (ch === "'") inSingle = false;
          current += ch;
          continue;
        }
        if (inDouble) {
          if (ch === "\\" && next === '"') {
            current += '""';
            i += 1;
            continue;
          }
          if (ch === '"') inDouble = false;
          current += ch;
          continue;
        }
        if (inBacktick) {
          if (ch === "`") inBacktick = false;
          current += ch;
          continue;
        }
        if (ch === "'") {
          inSingle = true;
          current += ch;
        } else if (ch === '"') {
          inDouble = true;
          current += ch;
        } else if (ch === "`") {
          inBacktick = true;
          current += ch;
        } else if (ch === ";") {
          const trimmed = current.trim();
          if (trimmed) stmts.push(`${trimmed};`);
          current = "";
        } else {
          current += ch;
        }
      }
      const tail = current.trim();
      if (tail) stmts.push(`${tail};`);
      return stmts;
    };

    const rawStatements = splitStatements(text);
    const cleanedStatements = [];
    for (let stmt of rawStatements) {
      if (/^CREATE\s+(?:TEMPORARY\s+)?TABLE\b/i.test(stmt)) {
        stmt = cleanCreateTable(stmt);
      } else if (/^INSERT\s+IGNORE\s+INTO\b/i.test(stmt)) {
        stmt = stmt.replace(/^INSERT\s+IGNORE\s+INTO\b/i, "INSERT OR IGNORE INTO");
        addNotice("已将 INSERT IGNORE 转换为 SQLite 的 INSERT OR IGNORE");
      } else if (/^CREATE\s+(?:DEFINER\s*=\s*\S+\s+)?(?:TRIGGER|PROCEDURE|FUNCTION|EVENT)\b/i.test(stmt)) {
        addNotice("已跳过不兼容的 MySQL 触发器 / 存储过程语句");
        continue;
      } else if (/^(?:START\s+TRANSACTION|BEGIN(?:\s+(?:DEFERRED|IMMEDIATE|EXCLUSIVE))?(?:\s+TRANSACTION)?|COMMIT(?:\s+TRANSACTION)?|END(?:\s+TRANSACTION)?|ROLLBACK(?:\s+TRANSACTION)?)\s*;?$/i.test(stmt)) {
        addNotice("已由导入事务统一接管脚本内 BEGIN / COMMIT 语句");
        continue;
      }
      cleanedStatements.push(stmt);
    }

    return {
      cleanedSql: cleanedStatements.join("\n"),
      statements: cleanedStatements,
      notices
    };
  }

  static convertMysqlToSqlite(rawSql) {
    return LabDatabase.preprocessMysqlScript(rawSql).cleanedSql;
  }

  /**
   * 批量导入单个 SQL 脚本（专为导入 .sql 文件优化）：
   * - 自动清洗 MySQL / Navicat 方言与 DELIMITER 触发器块
   * - 自动关闭外键顺序限制并包在事务里提速
   * - 容错执行：单条非兼容语句不会导致前面已成功建表和导数据全部丢失，并返回结构化导入报告
   */
  async importSqlScript(rawSql, { fileName = "script.sql", mysqlCompat = true } = {}) {
    const db = await this.ensureReady();
    const prep = mysqlCompat
      ? LabDatabase.preprocessMysqlScript(rawSql)
      : {
          cleanedSql: String(rawSql || "").trim(),
          statements: String(rawSql || "")
            .split(";")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => `${s};`),
          notices: []
        };

    if (!prep.statements.length) {
      return {
        fileName,
        totalStatements: 0,
        executedCount: 0,
        insertedRows: 0,
        createdTables: [],
        droppedTables: [],
        queryResults: [],
        notices: prep.notices,
        errors: [{ index: 0, sql: "", message: "文件中未检测到可执行的 SQL 语句。" }],
        cleanedSql: prep.cleanedSql
      };
    }

    let executedCount = 0;
    let insertedRows = 0;
    const createdTables = [];
    const droppedTables = [];
    const queryResults = [];
    const errors = [];

    db.run("PRAGMA foreign_keys = OFF;");
    db.run("BEGIN TRANSACTION;");
    try {
      for (let i = 0; i < prep.statements.length; i += 1) {
        const sql = prep.statements[i];
        try {
          const iterator = db.iterateStatements(sql);
          for (const stmt of iterator) {
            try {
              const raw = stmt.getSQL().trim();
              if (!raw) continue;
              const columns = stmt.getColumnNames();
              if (columns && columns.length > 0) {
                const values = [];
                while (stmt.step()) {
                  if (values.length >= 200) break;
                  values.push(stmt.get());
                }
                queryResults.push({ sql: raw, columns, values });
              } else {
                stmt.step();
                const changes = db.getRowsModified();
                if (/^(?:INSERT|REPLACE)\b/i.test(raw)) {
                  insertedRows += changes;
                }
              }
              executedCount += 1;

              const createMatch = raw.match(/^CREATE\s+(?:TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"\[]?([^`"\[\s(]+)[`"\]]?/i);
              if (createMatch && !createdTables.includes(createMatch[1])) {
                createdTables.push(createMatch[1]);
              }
              const dropMatch = raw.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?[`"\[]?([^`"\[\s;]+)[`"\]]?/i);
              if (dropMatch && !droppedTables.includes(dropMatch[1])) {
                droppedTables.push(dropMatch[1]);
              }
            } finally {
              stmt.free();
            }
          }
        } catch (err) {
          errors.push({
            index: i + 1,
            sql: sql.length > 180 ? `${sql.slice(0, 180)}...` : sql,
            message: String(err.message || err)
          });
        }
      }
      db.run("COMMIT;");
    } catch (txErr) {
      try {
        db.run("ROLLBACK;");
      } catch (_) {}
      throw txErr;
    } finally {
      try {
        db.run("PRAGMA foreign_keys = ON;");
      } catch (_) {}
    }

    return {
      fileName,
      totalStatements: prep.statements.length,
      executedCount,
      insertedRows,
      createdTables,
      droppedTables,
      queryResults,
      notices: prep.notices,
      errors,
      cleanedSql: prep.cleanedSql
    };
  }

  async runStatements(sqlText, { mysqlCompat = false } = {}) {
    const db = await this.ensureReady();
    const cleaned = mysqlCompat ? LabDatabase.convertMysqlToSqlite(sqlText) : String(sqlText || "");
    const trimmed = cleaned.trim();
    if (!trimmed) throw new Error("请输入至少一条 SQL 语句。");

    const results = [];
    const iterator = db.iterateStatements(cleaned);
    let count = 0;
    for (const stmt of iterator) {
      count += 1;
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      try {
        const raw = stmt.getSQL().trim();
        if (!raw) continue;
        const columns = stmt.getColumnNames();
        if (columns && columns.length > 0) {
          const values = [];
          let truncated = false;
          while (stmt.step()) {
            if (values.length >= 500) {
              truncated = true;
              break;
            }
            values.push(stmt.get());
          }
          const durationMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0).toFixed(2));
          results.push({ type: "query", sql: raw, columns, values, truncated, durationMs });
        } else {
          stmt.step();
          const changes = db.getRowsModified();
          const durationMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0).toFixed(2));
          results.push({ type: "exec", sql: raw, changes, durationMs });
        }
      } finally {
        stmt.free();
      }
    }
    if (!count) throw new Error("未检测到有效 SQL 语句。");
    return results;
  }

  async removeLegacySamples(samples) {
    const db=await this.ensureReady();
    const schema=db.exec("SELECT name,sql FROM sqlite_master WHERE sql IS NOT NULL")[0]?.values || [];
    const removable=[];
    for(const {name,schema:columns,values} of samples){
      const ddl=`CREATE TABLE ${name} (${columns})`;
      if(!schema.some(([n,sql])=>n===name && sql===ddl))continue;
      // Keep samples referenced by a user-defined view, index, trigger or foreign key.
      if(schema.some(([n,sql])=>n!==name && new RegExp(`\\b${name}\\b`,"i").test(sql)))continue;
      const rows=db.exec(`SELECT * FROM "${name}" ORDER BY rowid LIMIT ${values.length+1}`)[0]?.values;
      if(JSON.stringify(rows)===JSON.stringify(values))removable.push(name);
    }
    for(const name of removable)db.run(`DROP TABLE "${name}"`);
  }

  async listTables() {
    const db = await this.ensureReady();
    const res = db.exec(
      "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
    );
    if (!res.length) return [];
    return res[0].values.map(([name, createSql]) => {
      let rowCount = 0;
      let columns = [];
      try {
        const cntRes = db.exec(`SELECT COUNT(*) FROM "${String(name).replace(/"/g, '""')}";`);
        rowCount = cntRes?.[0]?.values?.[0]?.[0] || 0;
        const infoRes = db.exec(`PRAGMA table_info("${String(name).replace(/"/g, '""')}");`);
        columns = (infoRes?.[0]?.values || []).map((r) => ({
          name: r[1],
          type: r[2] || "TEXT",
          notnull: Boolean(r[3]),
          dflt_value: r[4],
          pk: Boolean(r[5])
        }));
      } catch (_) {}
      return { name, createSql, rowCount, columns };
    });
  }

  async previewTable(tableName, limit = 50, offset = 0, search = "") {
    const db = await this.ensureReady();
    const safeName = `"${String(tableName).replace(/"/g, '""')}"`;
    const infoRes = db.exec(`PRAGMA table_info(${safeName});`);
    const colInfos = (infoRes?.[0]?.values || []).map((r) => ({
      name: r[1],
      type: r[2] || "TEXT",
      notnull: Boolean(r[3]),
      dflt_value: r[4],
      pk: Boolean(r[5])
    }));
    const colNames = colInfos.map((c) => c.name);

    const safeLimit = Math.max(1, Number(limit) || 50);
    const safeOffset = Math.max(0, Number(offset) || 0);
    const kw = String(search || "").trim();

    let whereSql = "";
    let params = [];
    if (kw && colNames.length) {
      const likeVal = `%${kw}%`;
      whereSql = " WHERE " + colNames.map((c) => `CAST("${String(c).replace(/"/g, '""')}" AS TEXT) LIKE ?`).join(" OR ");
      params = colNames.map(() => likeVal);
    }

    let totalRows = 0;
    const countStmt = db.prepare(`SELECT COUNT(*) FROM ${safeName}${whereSql};`);
    try {
      if (params.length) countStmt.bind(params);
      if (countStmt.step()) totalRows = Number(countStmt.get()[0] || 0);
    } finally {
      countStmt.free();
    }

    const rows = [];
    const dataStmt = db.prepare(`SELECT * FROM ${safeName}${whereSql} LIMIT ${safeLimit} OFFSET ${safeOffset};`);
    try {
      if (params.length) dataStmt.bind(params);
      while (dataStmt.step()) {
        rows.push(dataStmt.get());
      }
    } finally {
      dataStmt.free();
    }

    return {
      columns: colNames,
      values: rows,
      totalRows,
      limit: safeLimit,
      offset: safeOffset
    };
  }

  async getTableSchema(tableName) {
    const db = await this.ensureReady();
    const safeName = `"${String(tableName).replace(/"/g, '""')}"`;
    const ddlStmt = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name = ?;");
    let createSql = "";
    try {
      ddlStmt.bind([tableName]);
      if (ddlStmt.step()) createSql = String(ddlStmt.get()[0] || "");
    } finally {
      ddlStmt.free();
    }
    const infoRes = db.exec(`PRAGMA table_info(${safeName});`);
    const columns = (infoRes?.[0]?.values || []).map((r) => ({
      cid: r[0],
      name: r[1],
      type: r[2] || "TEXT",
      notnull: Boolean(r[3]),
      dflt_value: r[4],
      pk: Boolean(r[5])
    }));
    const cntRes = db.exec(`SELECT COUNT(*) FROM ${safeName};`);
    const rowCount = Number(cntRes?.[0]?.values?.[0]?.[0] || 0);
    return { name: tableName, createSql, columns, rowCount };
  }

  async exportSqlDump({ includeData = true } = {}) {
    const tables = await this.listTables();
    if (!tables.length) throw new Error("当前实验台为空库，没有可导出的表。");
    const db = await this.ensureReady();
    const lines = [
      "-- SQL 智练工坊 · SQL 实验台导出脚本",
      `-- 导出时间：${new Date().toLocaleString("zh-CN")}`,
      `-- 共包含 ${tables.length} 张表`,
      "",
      "PRAGMA foreign_keys = OFF;",
      "BEGIN TRANSACTION;",
      ""
    ];

    const formatVal = (val) => {
      if (val === null || val === undefined) return "NULL";
      if (typeof val === "number") return Number.isFinite(val) ? String(val) : "NULL";
      if (val instanceof Uint8Array) {
        const hex = Array.from(val, (b) => b.toString(16).padStart(2, "0")).join("");
        return `X'${hex}'`;
      }
      return `'${String(val).replace(/'/g, "''")}'`;
    };

    for (const t of tables) {
      const safeName = `"${String(t.name).replace(/"/g, '""')}"`;
      lines.push(`-- ----------------------------`);
      lines.push(`-- Table structure for ${t.name}`);
      lines.push(`-- ----------------------------`);
      lines.push(`DROP TABLE IF EXISTS ${safeName};`);
      lines.push(`${(t.createSql || "").trim().replace(/;$/, "")};`);
      lines.push("");

      if (includeData) {
        const res = db.exec(`SELECT * FROM ${safeName};`);
        if (res.length && res[0].values.length) {
          lines.push(`-- Records of ${t.name} (${res[0].values.length} rows)`);
          const colList = res[0].columns.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(", ");
          for (const row of res[0].values) {
            lines.push(`INSERT INTO ${safeName} (${colList}) VALUES (${row.map(formatVal).join(", ")});`);
          }
          lines.push("");
        }
      }
    }
    lines.push("COMMIT;");
    lines.push("PRAGMA foreign_keys = ON;");
    return lines.join("\n");
  }
}

