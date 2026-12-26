
"use strict";

/**
 * 校园教务实训数据库（基于 school 真实 5 张表结构精简挑选，便于肉眼核对与边界排查）
 */
const CAMPUS_TABLES = {
  student: {
    name: "student",
    label: "学生表",
    desc: "记录学生学号、姓名、性别、年龄、专业与所在学院",
    pk: "stu_id",
    columns: ["stu_id", "stu_name", "stu_sex", "stu_age", "stu_major", "stu_college"],
    columnNotes: {
      stu_id: "学号(主键)",
      stu_name: "姓名",
      stu_sex: "性别",
      stu_age: "年龄(含空值)",
      stu_major: "专业",
      stu_college: "学院"
    },
    schema: "stu_id TEXT PRIMARY KEY, stu_name TEXT, stu_sex TEXT, stu_age INTEGER, stu_major TEXT, stu_college TEXT",
    values: [
      ["S001", "周书言", "女", 17, "大数据", "信工学院"],
      ["S002", "林晓夏", "男", 20, "大数据", "信工学院"],
      ["S003", "陈晨", "男", 21, "大数据", "信工学院"],
      ["S004", "许嘉禾", "男", 19, "计科", "信工学院"],
      ["S005", "方小满", "女", null, "计科", "信工学院"],
      ["S006", "李文秋", "男", 18, "软工", "信工学院"],
      ["S007", "沈星遥", "女", null, "软工", "信工学院"],
      ["S008", "余安", "男", 19, "会计学", "经管学院"],
      ["S009", "赵小禾", "女", 20, "金融学", "经管学院"],
      ["S010", "宋青", "男", 18, "英语", "外语学院"]
    ]
  },
  course: {
    name: "course",
    label: "课程表",
    desc: "记录课程号、课程名、学分、课程类型、开课单位与先修课号",
    pk: "cs_id",
    columns: ["cs_id", "cs_name", "cs_credit", "cs_type", "cs_depart", "cs_cpid"],
    columnNotes: {
      cs_id: "课程号(主键)",
      cs_name: "课程名称",
      cs_credit: "学分",
      cs_type: "课程类型",
      cs_depart: "开课单位",
      cs_cpid: "先修课程号"
    },
    schema: "cs_id TEXT PRIMARY KEY, cs_name TEXT, cs_credit INTEGER, cs_type TEXT, cs_depart TEXT, cs_cpid TEXT",
    values: [
      ["05200313", "数据库原理及应用", 4, "专业核心", "信工", "05203314"],
      ["05203314", "计算机导论", 4, "通识教育", "信工", null],
      ["05219314", "数据结构", 5, "专业核心", "信工", "05203314"],
      ["05223013", "大学物理", 3, "专业基础", "信工", null],
      ["05240101", "Python程序设计", 3, "专业基础", "信工", null],
      ["05250902", "综合项目实训", 2, "集中实践", "信工", "05200313"],
      ["06101201", "财务数据分析实训", 2, "集中实践", "经管", null],
      ["06102205", "宏观经济学", 3, "专业基础", "经管", null],
      ["07100501", "跨文化交际实训", 1, "集中实践", "外语", null]
    ]
  },
  score: {
    name: "score",
    label: "选课成绩表",
    desc: "记录学生选修课程及对应成绩（注意：部分学生尚未选课）",
    pk: "stu_id + cs_id",
    columns: ["stu_id", "cs_id", "grade"],
    columnNotes: {
      stu_id: "学号(外键)",
      cs_id: "课程号(外键)",
      grade: "成绩"
    },
    schema: "stu_id TEXT, cs_id TEXT, grade INTEGER, PRIMARY KEY (stu_id, cs_id)",
    values: [
      ["S001", "05200313", 96],
      ["S001", "05203314", 90],
      ["S001", "05219314", 84],
      ["S002", "05200313", 82],
      ["S002", "05240101", 86],
      ["S003", "05200313", 74],
      ["S004", "05200313", 91],
      ["S004", "05219314", 88],
      ["S005", "05203314", 79],
      ["S006", "05200313", 72],
      ["S006", "05240101", 76],
      ["S008", "06102205", 85],
      ["S009", "06102205", 77]
    ]
  },
  teacher: {
    name: "teacher",
    label: "教师表",
    desc: "记录教师工号、姓名、性别、电话、教研室与职称",
    pk: "tea_id",
    columns: ["tea_id", "tea_name", "tea_sex", "tea_tel", "tea_office", "tea_zc"],
    columnNotes: {
      tea_id: "工号(主键)",
      tea_name: "教师姓名",
      tea_sex: "性别",
      tea_tel: "联系电话",
      tea_office: "教研室",
      tea_zc: "职称"
    },
    schema: "tea_id TEXT PRIMARY KEY, tea_name TEXT, tea_sex TEXT, tea_tel TEXT, tea_office TEXT, tea_zc TEXT",
    values: [
      ["T002", "叶晴", "女", "分机 801", "大数据", "教授"],
      ["T001", "贺秋", "女", null, "电信", "副教授"],
      ["T003", "杜平", "男", "分机 803", "软工", "副教授"],
      ["T004", "简明", "男", "分机 804", "软工", "助教"],
      ["T005", "梁松", "男", "分机 805", "经管", "教授"]
    ]
  },
  teaching: {
    name: "teaching",
    label: "授课安排表",
    desc: "记录哪位老师讲授哪门课、授课方式与周学时",
    pk: "tea_id + cs_id",
    columns: ["tea_id", "cs_id", "tea_type", "cs_wcount"],
    columnNotes: {
      tea_id: "工号(外键)",
      cs_id: "课程号(外键)",
      tea_type: "授课方式",
      cs_wcount: "周学时"
    },
    schema: "tea_id TEXT, cs_id TEXT, tea_type TEXT, cs_wcount INTEGER, PRIMARY KEY (tea_id, cs_id)",
    values: [
      ["T002", "05200313", "面授", 4],
      ["T002", "05203314", "网课", 2],
      ["T001", "05219314", "面授", 4],
      ["T003", "05223013", "面授", 2],
      ["T004", "05240101", "面授", 3],
      ["T005", "06102205", "面授", 3]
    ]
  }
};

const ER_RELATIONS = [
  { from: "student.stu_id", to: "score.stu_id", label: "学生选课" },
  { from: "course.cs_id", to: "score.cs_id", label: "课程成绩" },
  { from: "teacher.tea_id", to: "teaching.tea_id", label: "教师授课" },
  { from: "course.cs_id", to: "teaching.cs_id", label: "授课课程" }
];

const LEVELS = [
  { level: 1, title: "查询萌新", minXp: 0 },
  { level: 2, title: "筛选达人", minXp: 250 },
  { level: 3, title: "空值侦探", minXp: 550 },
  { level: 4, title: "多表猎手", minXp: 900 },
  { level: 5, title: "聚合能手", minXp: 1400 },
  { level: 6, title: "嵌套破壁者", minXp: 2100 },
  { level: 7, title: "教务库宗师", minXp: 3000 }
];

const ACHIEVEMENTS = [
  { id: "first_blood", icon: "🎯", title: "初出茅庐", desc: "完成第 1 道 SQL 练习题" },
  { id: "one_shot", icon: "⚡", title: "一发入魂", desc: "任意题目首次运行即通过" },
  { id: "no_hint_hero", icon: "👀", title: "火眼金睛", desc: "不看提示与答案独立通过 1 道题" },
  { id: "null_buster", icon: "🧲", title: "空值克星", desc: "攻克 #04 空值排查陷阱" },
  { id: "join_master", icon: "🔗", title: "多表高手", desc: "同时通关 #06 与 #07 多表连接题" },
  { id: "streak_5", icon: "🔥", title: "五连暴击", desc: "连续通过 5 道题不失手" },
  { id: "no_hint_5", icon: "🧠", title: "独立思考者", desc: "累计 5 道题无提示且不看答案独立通关" },
  { id: "self_join_pro", icon: "🪞", title: "镜像与排查", desc: "同时通关 #10 自连接与 #11 反连接题" },
  { id: "subquery_ace", icon: "🧩", title: "嵌套破局", desc: "通关全部「子查询与CTE」进阶题" },
  { id: "scratch_master", icon: "✍️", title: "裸写大神", desc: "通关全部「自主编写」高阶挑战（含窗口函数）" },
  { id: "lab_explorer", icon: "🧪", title: "实验台探索家", desc: "在 SQL 实验台成功执行查询或导入脚本" },
  { id: "custom_author", icon: "🛠️", title: "出题架构师", desc: "累计自建 3 道及以上专属练习题" },
  { id: "notebook_keeper", icon: "📒", title: "复盘整理师", desc: "将 3 道及以上题目加入错题本沉淀复盘" },
  { id: "all_clear", icon: "🏆", title: "全勤通关", desc: "完成全部 16 道校园教务实训题" }
];

const MODE_LABELS = {
  fix: "纠错入门",
  fill: "补全进阶",
  scratch: "自主编写"
};

const EXERCISES = [
  {
    id: "ex-01-depart-course",
    code: "01",
    stage: "入门筛选",
    category: "条件筛选",
    difficulty: 1,
    writeMode: "fix",
    xp: 100,
    title: "查询信工开设的全部课程",
    subtitle: "核对开课单位条件，注意表中实际存储值",
    requirement: "查询开课单位为“信工”的课程号、课程名称和学分，结果按课程号升序排列。",
    checkpoints: [
      "数据表：course",
      "注意 cs_depart 字段里存的是 '信工' 而不是 '信工学院'",
      "输出列：cs_id、cs_name、cs_credit，按 cs_id 升序"
    ],
    tables: [CAMPUS_TABLES.course],
    starter: `SELECT
    cs_id,
    cs_name,
    cs_credit
FROM course
WHERE cs_depart = '信工学院'
ORDER BY cs_id;`,
    expected: {
      columns: ["cs_id", "cs_name", "cs_credit"],
      values: [
        ["05200313", "数据库原理及应用", 4],
        ["05203314", "计算机导论", 4],
        ["05219314", "数据结构", 5],
        ["05223013", "大学物理", 3],
        ["05240101", "Python程序设计", 3],
        ["05250902", "综合项目实训", 2]
      ]
    },
    hints: [
      "思路方向：当查询返回 0 行但表里明明有数据时，第一步先去左侧「教务表数据」核对筛选列的真实存值。",
      "细节定位：student 表存的是全称 '信工学院'，而 course 表的 cs_depart 存的是简称 '信工'，按实际枚举值修改 WHERE 条件即可。"
    ],
    pitfallTag: "字段枚举值核对",
    solution: `SELECT
    cs_id,
    cs_name,
    cs_credit
FROM course
WHERE cs_depart = '信工'
ORDER BY cs_id;`
  },
  {
    id: "ex-02-credit-range",
    code: "02",
    stage: "入门筛选",
    category: "范围与排序",
    difficulty: 1,
    writeMode: "fix",
    xp: 100,
    title: "查询学分在 2 到 4 之间的课程",
    subtitle: "区分闭区间 BETWEEN 与开区间 >/<，掌握多列排序",
    requirement: "查询学分在 2 到 4 之间（含 2 和 4）的课程号、课程名称和学分，按学分降序排列，学分相同时按课程号升序排列。",
    checkpoints: [
      "包含边界值 2 和 4，可用 BETWEEN 2 AND 4 或 >= 2 AND <= 4",
      "排序规则：cs_credit DESC, cs_id ASC",
      "输出列：cs_id、cs_name、cs_credit"
    ],
    tables: [CAMPUS_TABLES.course],
    starter: `SELECT
    cs_id,
    cs_name,
    cs_credit
FROM course
WHERE cs_credit > 2 AND cs_credit < 4
ORDER BY cs_credit DESC;`,
    expected: {
      columns: ["cs_id", "cs_name", "cs_credit"],
      values: [
        ["05200313", "数据库原理及应用", 4],
        ["05203314", "计算机导论", 4],
        ["05223013", "大学物理", 3],
        ["05240101", "Python程序设计", 3],
        ["06102205", "宏观经济学", 3],
        ["05250902", "综合项目实训", 2],
        ["06101201", "财务数据分析实训", 2]
      ]
    },
    hints: [
      "思路方向：核对区间是否包含端点值（2 和 4），以及学分相同时结果的先后顺序是否稳定。",
      "细节定位：把 > 2 AND < 4 改为闭区间 BETWEEN 2 AND 4（或 >= 2 AND <= 4），并在 ORDER BY 后面补上第二排序列 cs_id ASC。"
    ],
    pitfallTag: "区间边界与次级排序",
    solution: `SELECT
    cs_id,
    cs_name,
    cs_credit
FROM course
WHERE cs_credit BETWEEN 2 AND 4
ORDER BY cs_credit DESC, cs_id ASC;`
  },
  {
    id: "ex-03-distinct-major",
    code: "03",
    stage: "去重与空值",
    category: "去重查询",
    difficulty: 1,
    writeMode: "fix",
    xp: 120,
    title: "查询信工学院开设了哪些专业",
    subtitle: "避免同一专业名重复出现多行",
    requirement: "查询信工学院下所有不重复的专业名称（stu_major），按专业名称升序排列。",
    checkpoints: [
      "数据表：student，筛选条件 stu_college = '信工学院'",
      "必须去重，每个专业只保留一行",
      "输出列：stu_major，按 stu_major 升序"
    ],
    tables: [CAMPUS_TABLES.student],
    starter: `SELECT
    stu_major
FROM student
WHERE stu_college = '信工学院'
ORDER BY stu_major;`,
    expected: {
      columns: ["stu_major"],
      values: [["大数据"], ["计科"], ["软工"]]
    },
    hints: [
      "思路方向：表里每一行代表一名学生，直接查专业列会按学生人数返回重复值，需要先去重。",
      "细节定位：在 SELECT 后紧跟 DISTINCT 关键字（SELECT DISTINCT stu_major），再配合 WHERE 与 ORDER BY 排序。"
    ],
    pitfallTag: "漏写 DISTINCT 去重",
    solution: `SELECT DISTINCT
    stu_major
FROM student
WHERE stu_college = '信工学院'
ORDER BY stu_major;`
  },
  {
    id: "ex-04-null-age",
    code: "04",
    stage: "去重与空值",
    category: "空值处理",
    difficulty: 2,
    writeMode: "fill",
    xp: 150,
    title: "排查年龄为空的学生信息",
    subtitle: "补全空值判断条件，避开 = NULL 经典陷阱",
    requirement: "查询年龄（stu_age）为空值的学生学号、姓名和专业，按学号升序排列。",
    checkpoints: [
      "在 SQL 中不能用 = NULL 判断空值",
      "输出列：stu_id、stu_name、stu_major",
      "按 stu_id 升序排列"
    ],
    tables: [CAMPUS_TABLES.student],
    starter: `SELECT
    stu_id,
    stu_name,
    stu_major
FROM student
-- TODO: 请在下方补全“年龄为空”的筛选条件

ORDER BY stu_id;`,
    expected: {
      columns: ["stu_id", "stu_name", "stu_major"],
      values: [
        ["S005", "方小满", "计科"],
        ["S007", "沈星遥", "软工"]
      ]
    },
    hints: [
      "思路方向：在 SQL 的三值逻辑里，NULL 代表“未知”，不能用 =、!= 或 <> 与 NULL 比较。",
      "细节定位：在 WHERE 子句中写 stu_age IS NULL，即可筛出方小满、沈星遥两位年龄为空的同学。"
    ],
    pitfallTag: "NULL 误用等号比较",
    solution: `SELECT
    stu_id,
    stu_name,
    stu_major
FROM student
WHERE stu_age IS NULL
ORDER BY stu_id;`
  },
  {
    id: "ex-05-non-xg-practice",
    code: "05",
    stage: "去重与空值",
    category: "复合条件",
    difficulty: 2,
    writeMode: "fill",
    xp: 150,
    title: "非信工开设的集中实践课",
    subtitle: "补全双条件 WHERE 子句，正确组合否定与逻辑与",
    requirement: "查询开课单位不是“信工”且课程类型为“集中实践”的课程号、课程名称和开课单位，按课程号升序排列。",
    checkpoints: [
      "两个条件必须同时满足，注意 AND 与 OR 的区别",
      "否定条件可用 cs_depart <> '信工' 或 cs_depart != '信工'",
      "输出列：cs_id、cs_name、cs_depart"
    ],
    tables: [CAMPUS_TABLES.course],
    starter: `SELECT
    cs_id,
    cs_name,
    cs_depart
FROM course
-- TODO: 补全 WHERE 条件（非信工 且 为集中实践课）

ORDER BY cs_id;`,
    expected: {
      columns: ["cs_id", "cs_name", "cs_depart"],
      values: [
        ["06101201", "财务数据分析实训", "经管"],
        ["07100501", "跨文化交际实训", "外语"]
      ]
    },
    hints: [
      "思路方向：拆解题目里的两个约束——“开课单位不是信工”和“课程类型为集中实践”必须同时成立。",
      "细节定位：用 AND 连接两个条件，即 WHERE cs_depart <> '信工' AND cs_type = '集中实践'（不要误写成 OR）。"
    ],
    pitfallTag: "AND / OR 逻辑混用",
    solution: `SELECT
    cs_id,
    cs_name,
    cs_depart
FROM course
WHERE cs_depart <> '信工'
  AND cs_type = '集中实践'
ORDER BY cs_id;`
  },
  {
    id: "ex-06-teacher-course",
    code: "06",
    stage: "多表连接",
    category: "三表关联",
    difficulty: 2,
    writeMode: "fill",
    xp: 180,
    title: "查询叶晴老师讲授的课程",
    subtitle: "补全三表 JOIN 关联条件，串起教师、授课与课程表",
    requirement: "查询“叶晴”老师讲授的课程名称（cs_name）、课程类型（cs_type）和授课方式（tea_type），按课程号升序排列。",
    checkpoints: [
      "teacher 通过 tea_id 关联 teaching，teaching 通过 cs_id 关联 course",
      "注意关联条件是否漏写，避免笛卡尔积",
      "输出列：cs_name、cs_type、tea_type，按 c.cs_id 升序"
    ],
    tables: [CAMPUS_TABLES.teacher, CAMPUS_TABLES.teaching, CAMPUS_TABLES.course],
    starter: `SELECT
    c.cs_name,
    c.cs_type,
    tc.tea_type
FROM teacher AS t
-- TODO: 补全 teaching (别名 tc) 与 course (别名 c) 的两段 JOIN ... ON
-- TODO: 补全筛选“叶晴”老师的 WHERE 条件

ORDER BY c.cs_id;`,
    expected: {
      columns: ["cs_name", "cs_type", "tea_type"],
      values: [
        ["数据库原理及应用", "专业核心", "面授"],
        ["计算机导论", "通识教育", "网课"]
      ]
    },
    hints: [
      "思路方向：三张表串联时，每增加一个 JOIN 都必须明确写出对应的 ON 关联键，否则会产生笛卡尔积让行数暴涨。",
      "细节定位：按 teacher(t) -> teaching(tc) -> course(c) 串起，分别补全 ON t.tea_id = tc.tea_id 和 ON tc.cs_id = c.cs_id，再筛选 t.tea_name = '叶晴'。"
    ],
    pitfallTag: "多表连接漏写 ON 条件",
    solution: `SELECT
    c.cs_name,
    c.cs_type,
    tc.tea_type
FROM teacher AS t
JOIN teaching AS tc ON t.tea_id = tc.tea_id
JOIN course AS c ON tc.cs_id = c.cs_id
WHERE t.tea_name = '叶晴'
ORDER BY c.cs_id;`
  },
  {
    id: "ex-07-left-join-avg",
    code: "07",
    stage: "多表连接",
    category: "外连接与空值",
    difficulty: 3,
    writeMode: "scratch",
    xp: 240,
    title: "统计每位学生的平均成绩（含未选课学生）",
    subtitle: "自主编写挑战：用 LEFT JOIN 留住未选课学生并把空值转 0",
    requirement: "统计信工学院每位学生的选课平均分（保留 1 位小数，命名为 avg_grade）。尚未选课的学生也要出现在结果中，平均分记为 0，按学号升序排列。",
    checkpoints: [
      "主表是 student（信工学院共 7 人），其中沈星遥尚未选课",
      "使用 LEFT JOIN 保留未选课学生，并用 COALESCE(..., 0) 把 NULL 转为 0",
      "输出列：stu_id、stu_name、avg_grade，使用 ROUND(..., 1)"
    ],
    tables: [CAMPUS_TABLES.student, CAMPUS_TABLES.score],
    starter: `-- 自主编写挑战：请写出完整 SELECT 查询
-- 输出列：stu_id, stu_name, avg_grade（保留 1 位小数，未选课记 0，按 stu_id 升序）
`,
    expected: {
      columns: ["stu_id", "stu_name", "avg_grade"],
      values: [
        ["S001", "周书言", 90],
        ["S002", "林晓夏", 84],
        ["S003", "陈晨", 74],
        ["S004", "许嘉禾", 89.5],
        ["S005", "方小满", 79],
        ["S006", "李文秋", 74],
        ["S007", "沈星遥", 0]
      ]
    },
    hints: [
      "思路方向：这题要按“保留左表全部学生 -> 分组求平均 -> 空值转 0”三步来写；如果用普通 INNER JOIN，未选课的沈星遥会被丢掉。",
      "细节定位：以 student 为主表 LEFT JOIN score，按 s.stu_id, s.stu_name 分组，并用 ROUND(COALESCE(AVG(sc.grade), 0), 1) AS avg_grade 处理小数位和空值。"
    ],
    pitfallTag: "INNER JOIN 丢失无记录对象",
    solution: `SELECT
    s.stu_id,
    s.stu_name,
    ROUND(COALESCE(AVG(sc.grade), 0), 1) AS avg_grade
FROM student AS s
LEFT JOIN score AS sc ON s.stu_id = sc.stu_id
WHERE s.stu_college = '信工学院'
GROUP BY s.stu_id, s.stu_name
ORDER BY s.stu_id;`
  },
  {
    id: "ex-08-major-having",
    code: "08",
    stage: "分组聚合",
    category: "GROUP BY + HAVING",
    difficulty: 3,
    writeMode: "scratch",
    xp: 260,
    title: "筛选平均分 80 分以上的专业",
    subtitle: "自主编写挑战：区分 WHERE 与 HAVING 完成分组统计",
    requirement: "按学生专业（stu_major）统计选课总人次（course_cnt）和平均成绩（avg_grade，保留 1 位小数），仅保留平均成绩在 80 分及以上的专业，按平均成绩降序排列。",
    checkpoints: [
      "先关联 student 与 score，再按 stu_major 分组",
      "对聚合函数 AVG(sc.grade) 的筛选必须写在 HAVING 里，不能写在 WHERE 里",
      "输出列：stu_major、course_cnt、avg_grade"
    ],
    tables: [CAMPUS_TABLES.student, CAMPUS_TABLES.score],
    starter: `-- 自主编写挑战：请写出完整 SELECT 查询
-- 输出列：stu_major, course_cnt, avg_grade（仅保留平均分 >= 80 的专业，按 avg_grade 降序）
`,
    expected: {
      columns: ["stu_major", "course_cnt", "avg_grade"],
      values: [
        ["计科", 3, 86],
        ["大数据", 6, 85.3],
        ["会计学", 1, 85]
      ]
    },
    hints: [
      "思路方向：记住 SQL 的执行顺序——先 FROM/JOIN、再 WHERE 过滤行、再 GROUP BY 分组，最后才算 AVG/COUNT，因此聚合条件不能写在 WHERE 里。",
      "细节定位：关联 student 与 score 后按 s.stu_major 分组，用 COUNT(*) 统计人次、ROUND(AVG(sc.grade), 1) 算平均分，并把 >= 80 的条件写在 GROUP BY 之后的 HAVING AVG(sc.grade) >= 80。"
    ],
    pitfallTag: "WHERE 中误用聚合函数",
    solution: `SELECT
    s.stu_major,
    COUNT(sc.cs_id) AS course_cnt,
    ROUND(AVG(sc.grade), 1) AS avg_grade
FROM student AS s
JOIN score AS sc ON s.stu_id = sc.stu_id
GROUP BY s.stu_major
HAVING AVG(sc.grade) >= 80
ORDER BY avg_grade DESC;`
  },
  {
    id: "ex-09-like-course",
    code: "09",
    stage: "入门筛选",
    category: "模糊匹配 LIKE",
    difficulty: 1,
    writeMode: "fix",
    xp: 110,
    title: "查找名称含“数据”的全部课程",
    subtitle: "修正 LIKE 通配符位置，避免漏掉中间带关键词的课程",
    requirement: "查询课程名称（cs_name）中包含“数据”二字的课程号、课程名称、开课单位和学分，按课程号升序排列。",
    checkpoints: [
      "数据表：course",
      "任意位置包含关键词应使用 '%数据%'，而不是只匹配开头的 '数据%'",
      "输出列：cs_id、cs_name、cs_depart、cs_credit，按 cs_id 升序"
    ],
    tables: [CAMPUS_TABLES.course],
    starter: `SELECT
    cs_id,
    cs_name,
    cs_depart,
    cs_credit
FROM course
WHERE cs_name LIKE '数据%'
ORDER BY cs_id;`,
    expected: {
      columns: ["cs_id", "cs_name", "cs_depart", "cs_credit"],
      values: [
        ["05200313", "数据库原理及应用", "信工", 4],
        ["05219314", "数据结构", "信工", 5],
        ["06101201", "财务数据分析实训", "经管", 2]
      ]
    },
    hints: [
      "思路方向：'数据%' 只能匹配以“数据”开头的课程名，像“财务数据分析实训”这种关键词在中间的记录会被漏掉。",
      "细节定位：在关键词前后都加上百分号通配符，即 WHERE cs_name LIKE '%数据%'。"
    ],
    pitfallTag: "LIKE 通配符遗漏前缀",
    solution: `SELECT
    cs_id,
    cs_name,
    cs_depart,
    cs_credit
FROM course
WHERE cs_name LIKE '%数据%'
ORDER BY cs_id;`
  },
  {
    id: "ex-10-course-prereq",
    code: "10",
    stage: "多表连接",
    category: "自连接 Self-JOIN",
    difficulty: 2,
    writeMode: "fill",
    xp: 200,
    title: "查询课程及其先修课程名称",
    subtitle: "用自连接把 course 表的先修课号 cs_cpid 翻译成课程名",
    requirement: "查询所有设置了先修课的课程号（cs_id）、课程名称（cs_name）及其先修课程名称（命名为 pre_cs_name），按课程号升序排列。",
    checkpoints: [
      "先修课程号 cs_cpid 指向同一张 course 表的 cs_id，需要把 course 表自连接两次并分别起别名",
      "只保留确实有先修课的课程（共 3 门），使用 INNER JOIN 即可自动排除 cs_cpid 为 NULL 的课程",
      "输出列：cs_id、cs_name、pre_cs_name，按 c.cs_id 升序"
    ],
    tables: [CAMPUS_TABLES.course],
    starter: `SELECT
    c.cs_id,
    c.cs_name,
    p.cs_name AS pre_cs_name
FROM course AS c
-- TODO: 将 course 自连接为别名 p，用 c.cs_cpid 关联 p.cs_id

ORDER BY c.cs_id;`,
    expected: {
      columns: ["cs_id", "cs_name", "pre_cs_name"],
      values: [
        ["05200313", "数据库原理及应用", "计算机导论"],
        ["05219314", "数据结构", "计算机导论"],
        ["05250902", "综合项目实训", "数据库原理及应用"]
      ]
    },
    hints: [
      "思路方向：同一张表里既有当前课程也有先修课程时，把 course 想像成两张表：c 代表当前课，p 代表它的先修课。",
      "细节定位：补上 JOIN course AS p ON c.cs_cpid = p.cs_id，切勿把等号两边写反成 c.cs_id = p.cs_cpid。"
    ],
    pitfallTag: "自连接别名或关联方向错误",
    solution: `SELECT
    c.cs_id,
    c.cs_name,
    p.cs_name AS pre_cs_name
FROM course AS c
JOIN course AS p ON c.cs_cpid = p.cs_id
ORDER BY c.cs_id;`
  },
  {
    id: "ex-11-unselected-students",
    code: "11",
    stage: "多表连接",
    category: "反连接 Anti-JOIN",
    difficulty: 2,
    writeMode: "fill",
    xp: 200,
    title: "找出尚未选修任何课程的学生",
    subtitle: "掌握 LEFT JOIN + IS NULL 经典反连接排查写法",
    requirement: "查询在选课成绩表（score）中没有任何选课记录的学生学号、姓名和专业，按学号升序排列。",
    checkpoints: [
      "以 student 为主表 LEFT JOIN score，未选课学生的右表列全部为 NULL",
      "在 WHERE 中用右表连接键 sc.stu_id IS NULL 筛出无记录学生",
      "输出列：stu_id、stu_name、stu_major，按 s.stu_id 升序"
    ],
    tables: [CAMPUS_TABLES.student, CAMPUS_TABLES.score],
    starter: `SELECT
    s.stu_id,
    s.stu_name,
    s.stu_major
FROM student AS s
LEFT JOIN score AS sc ON s.stu_id = sc.stu_id
-- TODO: 补全筛出“在 score 表中没有匹配行”的 WHERE 条件

ORDER BY s.stu_id;`,
    expected: {
      columns: ["stu_id", "stu_name", "stu_major"],
      values: [
        ["S007", "沈星遥", "软工"],
        ["S010", "宋青", "英语"]
      ]
    },
    hints: [
      "思路方向：LEFT JOIN 会保留全部学生，没选课的学生拼过来的 score 列全是 NULL，抓住这一特征就能筛出“差集”。",
      "细节定位：添加 WHERE sc.stu_id IS NULL（也可以用 NOT EXISTS，但别在 NOT IN 里踩 NULL 坑）。"
    ],
    pitfallTag: "反连接漏写 IS NULL 条件",
    solution: `SELECT
    s.stu_id,
    s.stu_name,
    s.stu_major
FROM student AS s
LEFT JOIN score AS sc ON s.stu_id = sc.stu_id
WHERE sc.stu_id IS NULL
ORDER BY s.stu_id;`
  },
  {
    id: "ex-12-course-enrollment",
    code: "12",
    stage: "分组聚合",
    category: "外连接计数陷阱",
    difficulty: 2,
    writeMode: "fill",
    xp: 220,
    title: "统计信工各课程选课人数与最高分",
    subtitle: "避开 COUNT(*) 把零选课算成 1 人的经典聚合陷阱",
    requirement: "统计开课单位为“信工”的每门课程的选课人数（stu_cnt）和最高成绩（max_grade，无人选课时记为 0），按选课人数降序排列，人数相同时按课程号升序排列。",
    checkpoints: [
      "信工共有 6 门课，其中《大学物理》《综合项目实训》目前无人选课，必须保留在结果里",
      "对 LEFT JOIN 后的右表计数必须用 COUNT(sc.stu_id)，不能用 COUNT(*)",
      "输出列：cs_id、cs_name、stu_cnt、max_grade"
    ],
    tables: [CAMPUS_TABLES.course, CAMPUS_TABLES.score],
    starter: `SELECT
    c.cs_id,
    c.cs_name,
    -- TODO: 补全选课人数 stu_cnt（注意不能用 COUNT(*)）与最高分 max_grade（空值转 0）
FROM course AS c
LEFT JOIN score AS sc ON c.cs_id = sc.cs_id
WHERE c.cs_depart = '信工'
GROUP BY c.cs_id, c.cs_name
ORDER BY stu_cnt DESC, c.cs_id ASC;`,
    expected: {
      columns: ["cs_id", "cs_name", "stu_cnt", "max_grade"],
      values: [
        ["05200313", "数据库原理及应用", 5, 96],
        ["05203314", "计算机导论", 2, 90],
        ["05219314", "数据结构", 2, 88],
        ["05240101", "Python程序设计", 2, 86],
        ["05223013", "大学物理", 0, 0],
        ["05250902", "综合项目实训", 0, 0]
      ]
    },
    hints: [
      "思路方向：LEFT JOIN 保留了没人选的课程，这一行本身存在，只是右表字段全为 NULL。COUNT(*) 统计行数会算成 1，而 COUNT(右表列) 会忽略 NULL 正确算成 0。",
      "细节定位：补全 COUNT(sc.stu_id) AS stu_cnt 和 COALESCE(MAX(sc.grade), 0) AS max_grade。"
    ],
    pitfallTag: "LEFT JOIN 后误用 COUNT(*)",
    solution: `SELECT
    c.cs_id,
    c.cs_name,
    COUNT(sc.stu_id) AS stu_cnt,
    COALESCE(MAX(sc.grade), 0) AS max_grade
FROM course AS c
LEFT JOIN score AS sc ON c.cs_id = sc.cs_id
WHERE c.cs_depart = '信工'
GROUP BY c.cs_id, c.cs_name
ORDER BY stu_cnt DESC, c.cs_id ASC;`
  },
  {
    id: "ex-13-college-high-rate",
    code: "13",
    stage: "分组聚合",
    category: "条件聚合 CASE WHEN",
    difficulty: 3,
    writeMode: "scratch",
    xp: 280,
    title: "统计各学院选课优秀率（85 分及以上）",
    subtitle: "自主编写挑战：用 SUM(CASE WHEN ...) 与浮点除法算出百分比",
    requirement: "按学生所属学院（stu_college）统计选课总人次（total_cnt）、85 分及以上的优秀人次（high_cnt）以及优秀率（high_rate，按百分比保留 1 位小数，如 45.5），按优秀率降序、学院升序排列。",
    checkpoints: [
      "关联 student 与 score，按 s.stu_college 分组（仅统计有选课记录的学院）",
      "使用 SUM(CASE WHEN sc.grade >= 85 THEN 1 ELSE 0 END) 计算优秀人次",
      "SQLite 中整数相除会截断为 0，计算百分比时务必先乘以 100.0 再除以 COUNT(sc.cs_id)"
    ],
    tables: [CAMPUS_TABLES.student, CAMPUS_TABLES.score],
    starter: [
      "-- 自主编写挑战：请写出完整 SELECT 查询",
      "-- 输出列：stu_college, total_cnt, high_cnt, high_rate（百分比保留 1 位小数，按 high_rate 降序、stu_college 升序）",
      ""
    ].join("\n"),
    expected: {
      columns: ["stu_college", "total_cnt", "high_cnt", "high_rate"],
      values: [
        ["经管学院", 2, 1, 50],
        ["信工学院", 11, 5, 45.5]
      ]
    },
    hints: [
      "思路方向：同一份分组结果里同时统计“总数”和“满足条件的子集数”，最通用的写法就是 SUM(CASE WHEN 条件 THEN 1 ELSE 0 END)。",
      "细节定位：优秀率写作 ROUND(100.0 * SUM(CASE WHEN sc.grade >= 85 THEN 1 ELSE 0 END) / COUNT(sc.cs_id), 1) AS high_rate，注意 100.0 避免整数除法变 0。"
    ],
    pitfallTag: "整数除法截断或漏写条件聚合",
    solution: `SELECT
    s.stu_college,
    COUNT(sc.cs_id) AS total_cnt,
    SUM(CASE WHEN sc.grade >= 85 THEN 1 ELSE 0 END) AS high_cnt,
    ROUND(100.0 * SUM(CASE WHEN sc.grade >= 85 THEN 1 ELSE 0 END) / COUNT(sc.cs_id), 1) AS high_rate
FROM student AS s
JOIN score AS sc ON s.stu_id = sc.stu_id
GROUP BY s.stu_college
ORDER BY high_rate DESC, s.stu_college ASC;`
  },
  {
    id: "ex-14-above-avg-score",
    code: "14",
    stage: "子查询与CTE",
    category: "标量子查询",
    difficulty: 2,
    writeMode: "fill",
    xp: 240,
    title: "找出高于全校平均分的选课记录",
    subtitle: "用标量子查询动态拿到全校均分，不再手写死数值",
    requirement: "查询成绩（grade）严格高于全校所有选课平均成绩的记录，输出学生姓名（stu_name）、课程名称（cs_name）和成绩（grade），按成绩降序排列；成绩相同时按学号升序、课程号升序排列。",
    checkpoints: [
      "全校选课平均分需通过子查询 (SELECT AVG(grade) FROM score) 动态计算",
      "需要关联 student、score、course 三张表拿学生姓名与课程名称",
      "输出列：stu_name、cs_name、grade"
    ],
    tables: [CAMPUS_TABLES.student, CAMPUS_TABLES.course, CAMPUS_TABLES.score],
    starter: `SELECT
    s.stu_name,
    c.cs_name,
    sc.grade
FROM score AS sc
JOIN student AS s ON sc.stu_id = s.stu_id
JOIN course AS c ON sc.cs_id = c.cs_id
-- TODO: 补全 WHERE 条件，筛选成绩严格大于全校平均分（用标量子查询）

ORDER BY sc.grade DESC, s.stu_id ASC, c.cs_id ASC;`,
    expected: {
      columns: ["stu_name", "cs_name", "grade"],
      values: [
        ["周书言", "数据库原理及应用", 96],
        ["许嘉禾", "数据库原理及应用", 91],
        ["周书言", "计算机导论", 90],
        ["许嘉禾", "数据结构", 88],
        ["林晓夏", "Python程序设计", 86],
        ["余安", "宏观经济学", 85],
        ["周书言", "数据结构", 84]
      ]
    },
    hints: [
      "思路方向：WHERE 里不能直接写 AVG(sc.grade)，但可以把算平均分的操作包进一层括号子查询里，返回一个标量值用来比较。",
      "细节定位：补全 WHERE sc.grade > (SELECT AVG(grade) FROM score)。"
    ],
    pitfallTag: "WHERE 中直接写聚合函数未用子查询",
    solution: `SELECT
    s.stu_name,
    c.cs_name,
    sc.grade
FROM score AS sc
JOIN student AS s ON sc.stu_id = s.stu_id
JOIN course AS c ON sc.cs_id = c.cs_id
WHERE sc.grade > (SELECT AVG(grade) FROM score)
ORDER BY sc.grade DESC, s.stu_id ASC, c.cs_id ASC;`
  },
  {
    id: "ex-15-cte-teacher-workload",
    code: "15",
    stage: "子查询与CTE",
    category: "WITH CTE 聚合对比",
    difficulty: 3,
    writeMode: "scratch",
    xp: 300,
    title: "找出周学时高于全院平均的教师",
    subtitle: "自主编写挑战：用 WITH CTE 先汇总每位教师工作量，再与均值对比",
    requirement: "先统计每位教师（含暂无授课的教师）的授课门数（course_cnt）和总周学时（total_hours），再筛选出总周学时严格高于所有教师平均总周学时的教师，输出 tea_id、tea_name、tea_zc、course_cnt、total_hours，按总周学时降序、工号升序排列。",
    checkpoints: [
      "使用 WITH 定义临时结果集（如 tea_load），先按 teacher LEFT JOIN teaching 汇总每位教师的 course_cnt 和 total_hours",
      "外层查询从 CTE 中筛选 total_hours > (SELECT AVG(total_hours) FROM tea_load)",
      "输出列：tea_id、tea_name、tea_zc、course_cnt、total_hours"
    ],
    tables: [CAMPUS_TABLES.teacher, CAMPUS_TABLES.teaching],
    starter: [
      "-- 自主编写挑战：推荐使用 WITH CTE 分两步完成",
      "-- 输出列：tea_id, tea_name, tea_zc, course_cnt, total_hours（按 total_hours 降序、tea_id 升序）",
      ""
    ].join("\n"),
    expected: {
      columns: ["tea_id", "tea_name", "tea_zc", "course_cnt", "total_hours"],
      values: [
        ["T002", "叶晴", "教授", 2, 6],
        ["T001", "贺秋", "副教授", 1, 4]
      ]
    },
    hints: [
      "思路方向：这题分两层聚合——第一层先算出每位老师的授课门数和总周学时（用 WITH CTE 存成临时表），第二层再求这批总周学时的均值并过滤。",
      "细节定位：WITH tea_load AS (SELECT t.tea_id, t.tea_name, t.tea_zc, COUNT(tc.cs_id) AS course_cnt, COALESCE(SUM(tc.cs_wcount), 0) AS total_hours FROM teacher t LEFT JOIN teaching tc ON t.tea_id = tc.tea_id GROUP BY t.tea_id, t.tea_name, t.tea_zc)，外层再 WHERE total_hours > (SELECT AVG(total_hours) FROM tea_load)。"
    ],
    pitfallTag: "多层聚合未拆分为 CTE 或子查询",
    solution: `WITH tea_load AS (
    SELECT
        t.tea_id,
        t.tea_name,
        t.tea_zc,
        COUNT(tc.cs_id) AS course_cnt,
        COALESCE(SUM(tc.cs_wcount), 0) AS total_hours
    FROM teacher AS t
    LEFT JOIN teaching AS tc ON t.tea_id = tc.tea_id
    GROUP BY t.tea_id, t.tea_name, t.tea_zc
)
SELECT
    tea_id,
    tea_name,
    tea_zc,
    course_cnt,
    total_hours
FROM tea_load
WHERE total_hours > (SELECT AVG(total_hours) FROM tea_load)
ORDER BY total_hours DESC, tea_id ASC;`
  },
  {
    id: "ex-16-window-top2-course",
    code: "16",
    stage: "窗口与综合",
    category: "窗口函数 RANK() OVER",
    difficulty: 3,
    writeMode: "scratch",
    xp: 350,
    title: "查询每门课程成绩排名前 2 的学生",
    subtitle: "自主编写挑战：经典分组 Top-N 面试题，用 RANK() OVER + CTE 优雅拿下",
    requirement: "统计每门有选课记录的课程中成绩排名前 2 名的学生（允许并列），输出课程名称（cs_name）、学生姓名（stu_name）、成绩（grade）和课程内排名（course_rank），按课程号升序、排名升序、学生姓名升序排列。",
    checkpoints: [
      "在 CTE 或子查询中使用 RANK() OVER (PARTITION BY c.cs_id ORDER BY sc.grade DESC) AS course_rank 计算组内排名",
      "窗口函数不能直接写在 WHERE 里，需在外层查询筛选 course_rank <= 2",
      "输出列：cs_name、stu_name、grade、course_rank（注意保留 c.cs_id 用于外层排序）"
    ],
    tables: [CAMPUS_TABLES.student, CAMPUS_TABLES.course, CAMPUS_TABLES.score],
    starter: [
      "-- 自主编写挑战：经典 Top-N 分组排名题（推荐使用 WITH + RANK() OVER）",
      "-- 输出列：cs_name, stu_name, grade, course_rank（按 cs_id 升序、course_rank 升序、stu_name 升序）",
      ""
    ].join("\n"),
    expected: {
      columns: ["cs_name", "stu_name", "grade", "course_rank"],
      values: [
        ["数据库原理及应用", "周书言", 96, 1],
        ["数据库原理及应用", "许嘉禾", 91, 2],
        ["计算机导论", "周书言", 90, 1],
        ["计算机导论", "方小满", 79, 2],
        ["数据结构", "许嘉禾", 88, 1],
        ["数据结构", "周书言", 84, 2],
        ["Python程序设计", "林晓夏", 86, 1],
        ["Python程序设计", "李文秋", 76, 2],
        ["宏观经济学", "余安", 85, 1],
        ["宏观经济学", "赵小禾", 77, 2]
      ]
    },
    hints: [
      "思路方向：想按课程分组取前 2 名（Top-N），先用 WITH 建一个带排名的中间表，使用 RANK() OVER (PARTITION BY c.cs_id ORDER BY sc.grade DESC)，再到外层 WHERE course_rank <= 2 过滤。",
      "细节定位：内层保留 c.cs_id, c.cs_name, s.stu_name, sc.grade 及 course_rank；外层 SELECT cs_name, stu_name, grade, course_rank FROM ranked WHERE course_rank <= 2 ORDER BY cs_id ASC, course_rank ASC, stu_name ASC。"
    ],
    pitfallTag: "WHERE 中直接使用窗口函数或漏写 PARTITION BY",
    solution: `WITH ranked AS (
    SELECT
        c.cs_id,
        c.cs_name,
        s.stu_name,
        sc.grade,
        RANK() OVER (PARTITION BY c.cs_id ORDER BY sc.grade DESC) AS course_rank
    FROM score AS sc
    JOIN student AS s ON sc.stu_id = s.stu_id
    JOIN course AS c ON sc.cs_id = c.cs_id
)
SELECT
    cs_name,
    stu_name,
    grade,
    course_rank
FROM ranked
WHERE course_rank <= 2
ORDER BY cs_id ASC, course_rank ASC, stu_name ASC;`
  }
];

