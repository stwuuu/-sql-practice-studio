
"use strict";

/**
 * 结果比对与离线规则排查引擎（纯本地确定性规则，不伪装 AI）
 */
const Diagnostics = (() => {
  function normalizeCell(value) {
    if (value === null || value === undefined) return "__NULL__";
    if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
    const str = String(value).trim();
    if (/^-?\d+(\.\d+)?$/.test(str)) {
      const num = Number(str);
      return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(4)));
    }
    return str;
  }

  function compareResults(expected, actual) {
    const expCols = expected.columns.map((c) => c.toLowerCase());
    const actCols = actual.columns.map((c) => c.toLowerCase());

    const columnMatch =
      expCols.length === actCols.length && expCols.every((c, i) => c === actCols[i]);

    const diffCells = {};
    const extraRowIndexes = [];
    const missingRowIndexes = [];

    const maxRows = Math.max(expected.values.length, actual.values.length);
    let mismatchCount = 0;

    for (let r = 0; r < maxRows; r++) {
      const expRow = expected.values[r];
      const actRow = actual.values[r];
      if (!expRow) {
        extraRowIndexes.push(r);
        mismatchCount++;
        continue;
      }
      if (!actRow) {
        missingRowIndexes.push(r);
        mismatchCount++;
        continue;
      }
      const rowDiffs = [];
      for (let c = 0; c < Math.max(expRow.length, actRow.length); c++) {
        if (normalizeCell(expRow[c]) !== normalizeCell(actRow[c])) {
          rowDiffs.push(c);
        }
      }
      if (rowDiffs.length) {
        diffCells[r] = rowDiffs;
        mismatchCount++;
      }
    }

    // 检查是否是“内容相同但排序不对”
    let orderOnlyIssue = false;
    if (columnMatch && expected.values.length === actual.values.length && mismatchCount > 0) {
      const serialize = (rows) =>
        rows.map((row) => row.map(normalizeCell).join("\u0001")).sort();
      const sExp = serialize(expected.values);
      const sAct = serialize(actual.values);
      if (sExp.every((row, i) => row === sAct[i])) {
        orderOnlyIssue = true;
      }
    }

    const passed = columnMatch && mismatchCount === 0;
    return {
      passed,
      columnMatch,
      orderOnlyIssue,
      diffCells,
      extraRowIndexes,
      missingRowIndexes,
      expectedCount: expected.values.length,
      actualCount: actual.values.length
    };
  }

  function translateSqlError(rawError, { scene = "workbench" } = {}) {
    const msg = String(rawError || "");
    const isLab = scene === "lab";
    if (/misuse of aggregate/i.test(msg)) {
      return {
        tag: "WHERE 中误用聚合函数",
        summary: "聚合函数（如 AVG / SUM / COUNT）不能直接写在 WHERE 里。",
        detail: "SQL 执行顺序是先 WHERE 过滤行，再 GROUP BY 分组，最后才计算聚合值。请把聚合条件移到 GROUP BY 之后的 HAVING 子句中。"
      };
    }
    if (/no such column:\s*([^\s]+)/i.test(msg)) {
      const col = msg.match(/no such column:\s*([^\s]+)/i)[1];
      return {
        tag: "字段名拼写或表别名错误",
        summary: `找不到字段 ${col}。`,
        detail: isLab
          ? "请对照左侧「当前数据库对象」核对字段名拼写，或在多表连接时检查表别名是否写对。点击左侧字段芯片可直接插入光标处。"
          : "请对照左侧“教务表数据”确认字段拼写，或在多表连接时检查表别名是否写对。点击左侧字段名可直接插入。"
      };
    }
    if (/no such table:\s*([^\s]+)/i.test(msg)) {
      const tbl = msg.match(/no such table:\s*([^\s]+)/i)[1];
      return {
        tag: "表名不存在",
        summary: isLab
          ? `当前实验台数据库中没有名为 ${tbl} 的表。`
          : `当前题目环境中没有名为 ${tbl} 的表。`,
        detail: isLab
          ? "请核对左侧「当前数据库对象」里的实际表名，或先导入 .sql/.db 文件 / 建表后再查询。"
          : "请核对左侧列出的本题数据表名称（注意全部为小写英文）。"
      };
    }
    if (/ambiguous column name:\s*([^\s]+)/i.test(msg)) {
      const col = msg.match(/ambiguous column name:\s*([^\s]+)/i)[1];
      return {
        tag: "多表同名字段冲突",
        summary: `字段 ${col} 同时存在于多张表中，数据库无法判断你要取哪张表的。`,
        detail: `请加上表别名限定，例如 s.${col} 或 sc.${col}。`
      };
    }
    if (/incomplete input/i.test(msg)) {
      return {
        tag: "SQL 语句未写完整",
        summary: "语句在结束前突然中断，缺少必需的子句、数值或闭合符号。",
        detail: "常见原因包括：LIMIT / WHERE / ON 后面漏写参数（如 LIMIT 后面需要写数字）、单引号或括号没有成对闭合，或者仅选中了一半语句就按了执行。"
      };
    }
    if (/already exists/i.test(msg)) {
      return {
        tag: "对象已存在",
        summary: "同名的表或视图已经存在于当前数据库中。",
        detail: "如果希望覆盖重建，可在前面加上 DROP TABLE IF EXISTS 表名;，或改用 CREATE TABLE IF NOT EXISTS。"
      };
    }
    if (/UNIQUE constraint failed/i.test(msg)) {
      return {
        tag: "主键或唯一约束冲突",
        summary: "写入的数据与表中已有的主键或唯一键重复。",
        detail: "请检查主键值是否已存在；如果希望跳过重复记录或覆盖更新，可改用 INSERT OR IGNORE / INSERT OR REPLACE。"
      };
    }
    if (/NOT NULL constraint failed/i.test(msg)) {
      return {
        tag: "非空字段缺少值",
        summary: "有声明为 NOT NULL 的必填字段被写入了空值（NULL）。",
        detail: isLab
          ? "可切到「表结构 / DDL」查看哪些列为 NOT NULL，并在 INSERT 语句中补全对应值。"
          : "请检查 INSERT 语句是否遗漏了必填字段。"
      };
    }
    if (/syntax error/i.test(msg)) {
      return {
        tag: "SQL 语法错误",
        summary: "SQL 存在语法拼写或标点问题。",
        detail: "重点检查是否漏写逗号、引号未闭合、关键字拼错，或者在子句顺序上写反了（标准顺序：SELECT -> FROM -> JOIN -> WHERE -> GROUP BY -> HAVING -> ORDER BY）。"
      };
    }
    return {
      tag: "执行报错",
      summary: msg || "SQL 执行失败，请检查语句结构。",
      detail: isLab
        ? "请结合下方 SQLite 原始报错检查语句拼写、参数完整性或约束条件，也可以直接点下方按钮带着表结构向 AI 助教排查。"
        : "可以展开下方 SQLite 原始报错定位出错位置，或点击「做题提示与 AI 辅导」查看思路。"
    };
  }

  function analyzeMismatch(exercise, sqlText, comparison) {
    const findings = [];
    const cleanSql = sqlText.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ");

    if (/=\s*null\b|!=\s*null\b|<>\s*null\b/i.test(cleanSql)) {
      findings.push({
        tag: "NULL 误用等号比较",
        title: "检测到用 = 或 != 直接比较 NULL",
        advice: "在 SQL 三值逻辑里，任何字段 = NULL 的结果都不是 TRUE。判断空值必须写 IS NULL 或 IS NOT NULL。"
      });
    }

    if (!comparison.columnMatch) {
      findings.push({
        tag: "输出列名或顺序不符",
        title: "返回列结构与验收要求不一致",
        advice: `预期输出列为：${exercise.expected.columns.join("、")}。请核对 SELECT 后的字段名、顺序及 AS 别名。`
      });
    }

    if (comparison.orderOnlyIssue) {
      findings.push({
        tag: "排序规则偏差",
        title: "查出的记录集合完全正确，但排序顺序与预期不一致",
        advice: "请核对题目要求的 ORDER BY 字段以及 ASC（升序）/ DESC（降序），尤其是同值时的第二排序字段。"
      });
    }

    if (
      comparison.actualCount > comparison.expectedCount &&
      /\bselect\b/i.test(cleanSql) &&
      !/\bdistinct\b/i.test(cleanSql) &&
      exercise.id === "ex-03-distinct-major"
    ) {
      findings.push({
        tag: "漏写 DISTINCT 去重",
        title: `实际返回 ${comparison.actualCount} 行，比预期多出重复记录`,
        advice: "同一专业对应多名学生，需要在 SELECT 后增加 DISTINCT 对结果去重。"
      });
    }

    if (
      /\bjoin\b/i.test(cleanSql) &&
      !/\bon\b/i.test(cleanSql.slice(cleanSql.toLowerCase().lastIndexOf("join"))) &&
      comparison.actualCount > comparison.expectedCount
    ) {
      findings.push({
        tag: "多表连接漏写 ON 条件",
        title: "结果行数异常放大，疑似发生笛卡尔积",
        advice: "检查每个 JOIN 后面是否都写全了 ON 关联条件（如 ON tc.cs_id = c.cs_id）。"
      });
    }

    if (
      comparison.actualCount < comparison.expectedCount &&
      /\bjoin\b/i.test(cleanSql) &&
      !/\bleft\s+(outer\s+)?join\b/i.test(cleanSql) &&
      exercise.id === "ex-07-left-join-avg"
    ) {
      findings.push({
        tag: "INNER JOIN 丢失无记录对象",
        title: `少了 ${comparison.expectedCount - comparison.actualCount} 名未选课学生`,
        advice: "普通 JOIN 只保留两张表都能匹配上的记录。要保留没有选课的学生，请将 JOIN 改为 LEFT JOIN。"
      });
    }

    if (/\bor\b/i.test(cleanSql) && comparison.actualCount > comparison.expectedCount && exercise.id === "ex-05-non-xg-practice") {
      findings.push({
        tag: "AND / OR 逻辑混用",
        title: "返回了不满足全部条件的多余课程",
        advice: "题目要求同时满足两个条件，使用 OR 会放宽成“满足其一即可”，请确认是否应改为 AND。"
      });
    }

    if (comparison.actualCount === 0 && comparison.expectedCount > 0 && !findings.length) {
      findings.push({
        tag: "筛选条件过严或枚举值不匹配",
        title: "查询返回了 0 行数据",
        advice: "请对照左侧“教务表数据”核对 WHERE 条件中的中文值、引号或数字边界是否与表中实际值完全一致。"
      });
    }

    if (!findings.length) {
      const diffDesc =
        comparison.actualCount !== comparison.expectedCount
          ? `预期 ${comparison.expectedCount} 行，实际返回 ${comparison.actualCount} 行。`
          : "行数一致，但部分单元格数值或文本与预期存在差异。";
      findings.push({
        tag: exercise.pitfallTag || "结果差异排查",
        title: diffDesc,
        advice: "请先观察“结果对照”中琥珀色高亮单元格，再结合下方阶梯提示定位条件或聚合写法。"
      });
    }

    return findings;
  }

  return {
    compareResults,
    translateSqlError,
    analyzeMismatch
  };
})();

