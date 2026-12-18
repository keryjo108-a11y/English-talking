/**
 * courses.js
 * 三大题目板块定义 + 16 课内置题库聚合 + 自定义课程导入验证器
 */

window.EchoCourses = (function () {
  const COURSE_CATEGORIES = [
    {
      id: "phonetics",
      indexLabel: "板块一",
      name: "发音与音变磨耳",
      rangeLabel: "P1 – P3",
      icon: "🎙️",
      theme: "phonetics",
      description: "元音最小对立、中文缺失难点辅音、多音节重音，以及连读、失爆、央化与句子节奏语调颗粒度模仿。"
    },
    {
      id: "tense-verb",
      indexLabel: "板块二",
      name: "时态与核心动词",
      rangeLabel: "01 – 07 课",
      icon: "⏱️",
      theme: "tense",
      description: "一般现在时三单、一般 vs. 进行、过去一般 vs. 现在完成、完成进行、过去完成与将来对比，以及高频动词与“7只手”画面感训练。"
    },
    {
      id: "prepositions",
      indexLabel: "板块三",
      name: "介词画面感实验室",
      rangeLabel: "08 – 11 课",
      icon: "🧭",
      theme: "prep",
      description: "in/on/at 空间与抽象状态、in↔out of / on↔off 开关切换、to/from/for/of、up↔down / over↔under / beyond 及 around / through / across / against。"
    },
    {
      id: "noun-event",
      indexLabel: "板块四",
      name: "人、物与事件打包",
      rangeLabel: "12 – 16 课",
      icon: "📦",
      theme: "noun",
      description: "动词主导转英文名词主导（-er/-ee）、事件名词化、动名词 -ing 与 to do 辨析、It 形式主语、that/if/whether 与 8W+1H 语序还原打包。"
    },
    {
      id: "adj-make",
      indexLabel: "板块五",
      name: "形容词造词大法",
      rangeLabel: "17 – 22 课",
      icon: "🧩",
      theme: "adj-make",
      description: "主动变被动、v.-ed 变形容词、get/have done、情感词 -ed/-ing 与复合 -ing 造词，以及过去分词与现在分词作“肥肥的形容词”。"
    },
    {
      id: "adj-clause",
      indexLabel: "板块六",
      name: "形容词块 · 从句",
      rangeLabel: "23 – 28 课",
      icon: "🔗",
      theme: "adj-clause",
      description: "to do 不定式定语/同位语，以及 that / which / who / whose / where / when / why 全系列“肥肥的形容词块”全场景盲听输出。"
    },
    {
      id: "scenarios",
      indexLabel: "板块七",
      name: "高频生活情境实战",
      rangeLabel: "S1 – S3",
      icon: "🌍",
      theme: "scenario",
      description: "海外餐厅预约点餐结账、Small Talk 破冰、机场与酒店全流程、服饰购物退换、失物招领描述与旅行体验三段式表达。"
    },
    {
      id: "custom",
      indexLabel: "扩展板块",
      name: "自定义导入课程",
      rangeLabel: "自定义",
      icon: "✨",
      theme: "custom",
      description: "通过快捷文本模板或标准 JSON 扩展导入的个人专属语音练习课程。"
    }
  ];

  const DEFAULT_UI_LABELS = {
    step1: "听第一句（原句）",
    step2: "听提示关键词",
    step3: "盲听复述完整句",
    sourceTag: "第一句 · 原句",
    promptTag: "语音提示",
    targetTag: "第二句 · 标准答案",
    focusLabel: "核心考点变化",
    blindHint: "严格还原盲听要求：全程隐藏文本，先听第一句建立画面，再听提示词完成盲听复述。",
    shadowHint: "先听“原句 → 目标句”对比跟读，感受核心结构与发音节奏，熟悉后再切回盲听挑战。",
    selfCheckPrompt: "请在脑海中呈现场景画面并大声说出完整第二句，随后点击揭晓核对。",
    flowDesc: "听第一句建立画面 ➔ 听转换提示或关键词 ➔ 纯靠耳朵与画面感复述完整第二句。"
  };

  const packs = window.EchoCoursePacks || {};
  const BUILTIN_COURSES = [
    ...(packs.phonetics || []),
    ...(packs.tense || []),
    ...(packs.prepositions || []),
    ...(packs.nounEvent || []),
    ...(packs.adjMake || []),
    ...(packs.adjClause || []),
    ...(packs.scenarios || [])
  ];

  function getCategoryById(categoryId) {
    return COURSE_CATEGORIES.find((c) => c.id === categoryId) || COURSE_CATEGORIES[COURSE_CATEGORIES.length - 1];
  }

  function getUiLabels(course) {
    return Object.assign({}, DEFAULT_UI_LABELS, (course && course.uiLabels) || {});
  }

  // 供用户参考或下载的扩展课程模板（例如未来添加 17 课等新文档）
  const COURSE_TEMPLATE = {
    id: "course-17-where-when-sample",
    categoryId: "custom",
    code: "17",
    shortTitle: "6·where/when 示例",
    title: "形容词块 6 · where / when 引导定语从句（扩展示例）",
    subtitle: "听原句 → 听替换关键词 → 盲听复述 where / when 关系副词从句",
    level: "扩展示例",
    grammarType: "custom",
    description:
      "这是一个可自定义的扩展课程模板。您可以复制并修改下面的 JSON，轻松导入 17、18 等后续练习设置文档内容。",
    subjectExamples: ["where I grew up", "when we first met", "the city where", "the day when"],
    rules: [
      {
        title: "关系副词 where / when",
        detail: "先行词为地点且从句缺地点状语时用 where；先行词为时间且从句缺时间状语时用 when。",
        examples: ["the town where I grew up", "the day when we first met"]
      }
    ],
    tips: ["同样保持纯盲听、脑海想象画面场景的方式进行口语输出。"],
    groups: [{ id: "g1", name: "基础示例", desc: "2 道示例题目，展示自定义扩展格式" }],
    items: [
      {
        id: "c17-01",
        groupId: "g1",
        sceneIcon: "🏡",
        sceneHint: "童年小镇 · 这是我长大的城市",
        sourceSentence: "This is the town where I grew up",
        promptSubject: "the city",
        targetSentence: "This is the city where I grew up",
        baseVerb: "the town",
        targetVerb: "where I grew up",
        phoneticTag: "where 地点从句",
        explanation: "where 引导定语从句修饰地点先行词 the city。"
      },
      {
        id: "c17-02",
        groupId: "g1",
        sceneIcon: "📅",
        sceneHint: "难忘那天 · 我永远记得我们初次见面的那一年",
        sourceSentence: "I still remember the day when we first met",
        promptSubject: "the year",
        targetSentence: "I still remember the year when we first met",
        baseVerb: "the day",
        targetVerb: "when we first met",
        phoneticTag: "when 时间从句",
        explanation: "when 引导定语从句修饰时间先行词 the year。"
      }
    ]
  };

  /**
   * 简易文本批量解析器：允许用户用极简行格式快速导入题目
   * 每行格式：第一句 | 提示词 | 完整答案 | 原结构>目标结构 | 画面提示(可选)
   */
  function parseQuickTextToCourse(title, rawText, categoryId = "custom") {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));

    if (lines.length === 0) {
      throw new Error("未检测到有效题目行，请按示例格式填写。");
    }

    const items = [];
    lines.forEach((line, idx) => {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length < 3) {
        throw new Error(`第 ${idx + 1} 行格式不足 3 列（需要：第一句 | 提示词 | 标准答案）`);
      }
      const [sourceSentence, promptSubject, targetSentence, verbPair = "", sceneHint = ""] = parts;
      let baseVerb = "";
      let targetVerb = "";
      if (verbPair.includes(">")) {
        const vp = verbPair.split(">").map((s) => s.trim());
        baseVerb = vp[0] || "";
        targetVerb = vp[1] || "";
      } else if (verbPair.includes("->")) {
        const vp = verbPair.split("->").map((s) => s.trim());
        baseVerb = vp[0] || "";
        targetVerb = vp[1] || "";
      }

      items.push({
        id: `custom-${Date.now()}-${idx + 1}`,
        groupId: "custom-g1",
        sceneIcon: "🎧",
        sceneHint: sceneHint || "闭眼想象动作画面",
        sourceSentence,
        promptSubject,
        targetSentence,
        baseVerb,
        targetVerb,
        phoneticTag: targetVerb ? `${baseVerb || "原结构"} → ${targetVerb}` : "自定义考点",
        explanation:
          baseVerb && targetVerb
            ? `核心变化：${baseVerb} → ${targetVerb}。`
            : "核对目标句核心结构是否准确完整。"
      });
    });

    const timestamp = Date.now();
    const cleanTitle = title.trim() || "自定义语音练习课程";
    return {
      id: `custom-course-${timestamp}`,
      categoryId: categoryId || "custom",
      code: "NEW",
      shortTitle: cleanTitle.slice(0, 12),
      title: cleanTitle,
      subtitle: `自定义导入 · 共 ${items.length} 道听觉复述题`,
      level: "自定义课程",
      grammarType: "custom",
      description: "通过快捷文本模板导入的自定义盲听复述课程。",
      subjectExamples: [],
      rules: [
        {
          title: "自定义听觉复述",
          detail: "先听第一句，再听第二句提示，纯盲听完成复述。",
          examples: items.slice(0, 2).map((i) => `${i.baseVerb || "原句"} → ${i.targetVerb || "目标句"}`)
        }
      ],
      tips: ["坚持盲听复述，必要时先切换跟读模式熟悉节奏。"],
      groups: [{ id: "custom-g1", name: "全部题目", desc: `共 ${items.length} 题` }],
      items,
      isCustom: true
    };
  }

  function validateCourseJson(obj) {
    if (!obj || typeof obj !== "object") {
      throw new Error("JSON 根节点必须是对象。");
    }
    if (!obj.title || typeof obj.title !== "string") {
      throw new Error("缺少课程标题字段 title。");
    }
    if (!Array.isArray(obj.items) || obj.items.length === 0) {
      throw new Error("缺少题目列表 items 或列表为空。");
    }
    const normalized = {
      id: obj.id || `custom-course-${Date.now()}`,
      categoryId: obj.categoryId || "custom",
      code: obj.code || "EXT",
      shortTitle: obj.shortTitle || obj.title.slice(0, 12),
      title: obj.title,
      subtitle: obj.subtitle || `导入课程 · 共 ${obj.items.length} 题`,
      level: obj.level || "自定义课程",
      grammarType: obj.grammarType || "custom",
      uiLabels: obj.uiLabels || undefined,
      description: obj.description || "用户导入的扩展语音练习课程。",
      subjectExamples: Array.isArray(obj.subjectExamples) ? obj.subjectExamples : [],
      rules: Array.isArray(obj.rules) ? obj.rules : [],
      tips: Array.isArray(obj.tips) ? obj.tips : ["坚持纯听觉复述，强化画面联想。"],
      groups:
        Array.isArray(obj.groups) && obj.groups.length > 0
          ? obj.groups
          : [{ id: "default", name: "全部题目", desc: `共 ${obj.items.length} 题` }],
      items: obj.items.map((item, idx) => {
        if (!item.sourceSentence || !item.promptSubject || !item.targetSentence) {
          throw new Error(`第 ${idx + 1} 题缺少必填字段（sourceSentence / promptSubject / targetSentence）。`);
        }
        return {
          id: item.id || `item-${idx + 1}`,
          groupId: item.groupId || (obj.groups && obj.groups[0] ? obj.groups[0].id : "default"),
          sceneIcon: item.sceneIcon || "🎧",
          sceneHint: item.sceneHint || "专注听觉 · 想象画面",
          sourceSentence: item.sourceSentence,
          promptSubject: item.promptSubject,
          targetSentence: item.targetSentence,
          baseVerb: item.baseVerb || "",
          targetVerb: item.targetVerb || "",
          phoneticTag: item.phoneticTag || "结构核对",
          explanation: item.explanation || "注意目标句的核心语法与表达变化。",
          fromDoc: Boolean(item.fromDoc)
        };
      }),
      isCustom: true
    };
    return normalized;
  }

  return {
    COURSE_CATEGORIES,
    DEFAULT_UI_LABELS,
    BUILTIN_COURSES,
    COURSE_TEMPLATE,
    getCategoryById,
    getUiLabels,
    parseQuickTextToCourse,
    validateCourseJson
  };
})();
