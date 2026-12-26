/* Each example is an independent edit to the original campus database. */
const change = (name, table, row, column, value) => ({name, table, row, column, value});
const course = (n, r, c, v) => change(n, 'course', r, c, v);
const student = (n, r, c, v) => change(n, 'student', r, c, v);
const grade = (n, r, v) => change(n, 'score', r, 'grade', v);
const insert = (name, table, values) => ({name, table, values});
const lessons = [
  ['信工开设的课程', '筛选条件',
    ["cs_depart = '信工'", "cs_id LIKE '05%'"],
    '课程号的前缀与开课单位只是碰巧对应。课程转到其他学院时，课程号可以保留。',
    course('课程转院', 0, 'cs_depart', '经管'), course('新增单位', 5, 'cs_depart', '设计'), course('跨院开课', 7, 'cs_depart', '信工')],
  ['筛选 2 到 4 学分的课程', '区间查询',
    ['BETWEEN 2 AND 4', 'IN (2, 3, 4)'],
    '区间内也可能出现半学分。枚举三个整数会漏掉 2.5 学分的课程。',
    course('半学分课', 2, 'cs_credit', 2.5), course('超过上限', 0, 'cs_credit', 5), course('恰好两分', 1, 'cs_credit', 2)],
  ['信工学院开设的专业', '去重',
    ["stu_college = '信工学院'", "stu_id <= 'S007'"],
    '转专业或转学院后，学号不一定变化。筛选条件应该依据学生所属学院。',
    student('跨院转入', 8, 'stu_college', '信工学院'), student('专业更名', 1, 'stu_major', '人工智能'), student('同名专业', 9, 'stu_major', '大数据')],
  ['年龄缺失的学生', '空值判断',
    ['stu_age IS NULL', "stu_age IS NULL AND stu_sex = '女'"],
    '原来两位缺失年龄的学生恰好都是女生。学生的性别不应该影响空值判断。',
    student('新增空值', 1, 'stu_age', null), student('恰满十八', 0, 'stu_age', 18), student('补录年龄', 4, 'stu_age', 20)],
  ['其他学院的集中实践课', '组合条件',
    ["cs_depart <> '信工'", "cs_depart IN ('经管', '外语')"],
    '列出已知的两个学院会漏掉新学院。题目排除的只有信工。',
    course('新增学院', 6, 'cs_depart', '建工'), course('转为实践', 7, 'cs_type', '集中实践'), course('转入信工', 8, 'cs_depart', '信工')],
  ['叶晴老师的授课清单', '多表连接',
    ["t.tea_name = '叶晴'", "t.tea_id = 'T002'"],
    '姓名与工号的对应关系可能发生变化，同名教师也可能同时授课。题目给定的筛选依据是姓名。',
    change('同名教师', 'teacher', 1, 'tea_name', '叶晴'), change('姓名更正', 'teacher', 0, 'tea_name', '叶清'), insert('新增授课', 'teaching', ['T002', '05250902', '面授', 3])],
  ['每位学生的平均成绩', '外连接',
    ['COALESCE(AVG(sc.grade), 0)', 'AVG(COALESCE(sc.grade, 0))'],
    'AVG 会跳过空成绩。先补 0 会让未出分的课程参与分母，应该在算完平均分之后再处理空结果。',
    grade('暂未出分', 1, null), grade('真实零分', 2, 0), insert('首次选课', 'score', ['S007', '05200313', 90])],
  ['平均成绩达标的专业', '分组过滤',
    ['AVG(sc.grade) >= 80', 'AVG(sc.grade) > 80'],
    '“80 分及以上”包含刚好 80 分的专业。分组完成之后再判断未取整的平均值。',
    grade('恰好达标', 11, 80), grade('低于阈值', 11, 79), grade('高于阈值', 12, 81)],
  ['名称含“数据”的课程', '模糊查询',
    ["LIKE '%数据%'", "LIKE '%数据_%'"],
    '下划线要求匹配一个字符。课程名以“数据”结尾时，后面没有字符，只有百分号允许匹配空串。',
    course('末尾命中', 3, 'cs_name', '科学数据'), course('开头命中', 4, 'cs_name', '数据工程'), course('仅关键词', 7, 'cs_name', '数据')],
  ['课程与先修课', '自连接',
    ['ON c.cs_cpid = p.cs_id', "ON c.cs_cpid = p.cs_id\n    AND p.cs_depart = c.cs_depart"],
    '先修课可以由其他学院开设。用先修课号关联课程号即可，不需要两门课是同一开课单位。',
    course('跨院先修', 7, 'cs_cpid', '05203314'), course('取消先修', 0, 'cs_cpid', null), course('更换先修', 2, 'cs_cpid', '05200313')],
  ['还没有选课的学生', '反连接',
    ['sc.stu_id IS NULL', 'sc.grade IS NULL'],
    '选课后可能还没有成绩。用右表的学号判断是否有匹配记录，才能区分未选课与未出分。',
    grade('成绩待录', 0, null), insert('选课待考', 'score', ['S007', '05219314', null]), insert('首次选课', 'score', ['S010', '06102205', 85])],
  ['课程人数与最高成绩', '聚合统计',
    ['COUNT(sc.stu_id)', 'COUNT(sc.grade)'],
    'COUNT(grade) 会跳过未录入的成绩。统计人数时应统计已匹配的选课人学号。',
    grade('成绩待录', 0, null), insert('选课待考', 'score', ['S007', '05223013', null]), grade('真实零分', 2, 0)],
  ['各学院的选课优秀率', '条件聚合',
    ['sc.grade >= 85', 'sc.grade > 84'],
    'SQLite 的 INTEGER 亲和性仍可存入带小数的成绩。84.5 大于 84，却没有达到 85 分。',
    grade('小数成绩', 2, 84.5), grade('刚好优秀', 3, 85), grade('满分成绩', 6, 100)],
  ['高于全校平均分的成绩', '子查询',
    ['(SELECT AVG(grade) FROM score)', '83'],
    '当前数据恰好让固定阈值和平均值选中了同一批人。成绩更新后，需要在子查询里重新计算全校均分。',
    grade('均值下降', 0, 40), grade('均值上升', 9, 100), grade('补录成绩', 8, 83)],
  ['高于平均课时的教师', '公用表表达式',
    ['LEFT JOIN teaching', 'JOIN teaching'],
    '零课时教师也属于计算平均值的总体。内连接会删去尚未排课的教师，让平均课时变高。',
    change('转交课程', 'teaching', 3, 'tea_id', 'T002'), insert('新教师', 'teacher', ['T006', '周芮', '女', null, '软件', '助教']), insert('新增课程', 'teaching', ['T001', '05250902', '面授', 4])],
  ['每门课程的前 2 名', '窗口函数',
    ['RANK()', 'ROW_NUMBER()'],
    'ROW_NUMBER() 给每行不同的序号。RANK() 让同分者共享名次，并列第一后下一名是第三。',
    grade('并列第二', 9, 91), grade('并列第一', 9, 96), grade('独占第二', 9, 93)]
];

const topTwo = `WITH ranked AS (
  SELECT c.cs_id, c.cs_name, s.stu_name,
         sc.grade,
         RANK() OVER (
           PARTITION BY c.cs_id
           ORDER BY sc.grade DESC
         ) AS course_rank
  FROM score AS sc
  JOIN student AS s ON sc.stu_id = s.stu_id
  JOIN course AS c ON sc.cs_id = c.cs_id
)
SELECT cs_name, stu_name, grade, course_rank
FROM ranked
WHERE course_rank <= 2
ORDER BY cs_id, course_rank, stu_name;`;

function lessonAt(index) {
  const ex = EXERCISES[index];
  const [title, topic, [find, replace], insight, ...variants] = lessons[index];
  const solution = index === 15 ? topTwo : ex.solution.replaceAll('    ', '  ');
  return {...ex, title, topic, insight, solution, demo:solution.replaceAll(find,replace),
    cases:[{name:'原始数据'}, ...variants]};
}

function modified(tables, edit) {
  return tables.map(t => {
    if (t.name !== edit.table) return t;
    const values = t.values.slice();
    if (edit.values) values.push(edit.values);
    else {
      values[edit.row] = values[edit.row].slice();
      values[edit.row][t.columns.indexOf(edit.column)] = edit.value;
    }
    return {...t,values};
  });
}

