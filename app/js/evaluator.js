/**
 * evaluator.js
 * 口语转写标准化 + 多词核心结构（三单/时态/被动/分词/形容词块）精准判定引擎
 */

window.EchoEvaluator = (function () {
  const NUMBER_MAP = {
    "0": "zero",
    "1": "one",
    "2": "two",
    "3": "three",
    "4": "four",
    "5": "five",
    "6": "six",
    "7": "seven",
    "8": "eight",
    "9": "nine",
    "10": "ten",
    "11": "eleven",
    "12": "twelve",
    "20": "twenty",
    "30": "thirty",
    "50": "fifty",
    "7:30": "seven thirty",
    "12:00": "twelve oclock",
    "9:00": "nine oclock",
    "2008": "two thousand eight",
    "2022": "twenty twenty two"
  };

  // 常见英语口语缩写标准化展开，避免 STT 输出缩写或完整形式时误判
  const CONTRACTION_RULES = [
    [/\bdidn['’]t\b/g, "did not"],
    [/\bdoesn['’]t\b/g, "does not"],
    [/\bdon['’]t\b/g, "do not"],
    [/\bcouldn['’]t\b/g, "could not"],
    [/\bcan['’]t\b/g, "cannot"],
    [/\bwon['’]t\b/g, "will not"],
    [/\bisn['’]t\b/g, "is not"],
    [/\baren['’]t\b/g, "are not"],
    [/\bwasn['’]t\b/g, "was not"],
    [/\bweren['’]t\b/g, "were not"],
    [/\bhaven['’]t\b/g, "have not"],
    [/\bhasn['’]t\b/g, "has not"],
    [/\bi['’]m\b/g, "i am"],
    [/\bit['’]s\b/g, "it is"],
    [/\bwhat['’]s\b/g, "what is"],
    [/\bthere['’]s\b/g, "there is"],
    [/\bhe['’]s\b/g, "he is"],
    [/\bshe['’]s\b/g, "she is"],
    [/\bwe['’]re\b/g, "we are"],
    [/\bthey['’]re\b/g, "they are"],
    [/\byou['’]re\b/g, "you are"],
    [/\bi['’]ve\b/g, "i have"],
    [/\beverybody['’]s\b/g, "everybody is"],
    [/\bwi[\s-]?fi\b/g, "wifi"],
    [/\bb&b\b/g, "bnb"]
  ];

  function normalizeText(text) {
    if (!text) return "";
    let s = String(text).toLowerCase().trim();
    s = s.replace(/[’‘]/g, "'");
    s = s.replace(/\bo'clock\b/g, "oclock");
    s = s.replace(/\b(\d{4}|\d{1,2}:\d{2}|\d{1,2})\b/g, (m) => NUMBER_MAP[m] || m);
    CONTRACTION_RULES.forEach(([regex, repl]) => {
      s = s.replace(regex, repl);
    });
    // 连字符拆为空格以便与语音识别结果对齐（如 well-known -> well known）
    s = s.replace(/-/g, " ");
    // 去除标点
    s = s.replace(/[^a-z0-9\s]/g, " ");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  function tokenize(text) {
    const norm = normalizeText(text);
    return norm ? norm.split(" ") : [];
  }

  /**
   * 计算两个词数组的最长公共子序列 (LCS)，返回目标词索引的匹配集合
   */
  function alignTokens(targetTokens, spokenTokens) {
    const m = targetTokens.length;
    const n = spokenTokens.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (targetTokens[i - 1] === spokenTokens[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }

    const matchedTargetIdx = new Set();
    const matchedSpokenIdx = new Set();
    let i = m;
    let j = n;
    while (i > 0 && j > 0) {
      if (targetTokens[i - 1] === spokenTokens[j - 1]) {
        matchedTargetIdx.add(i - 1);
        matchedSpokenIdx.add(j - 1);
        i -= 1;
        j -= 1;
      } else if (dp[i - 1][j] >= dp[i][j - 1]) {
        i -= 1;
      } else {
        j -= 1;
      }
    }

    return {
      lcsCount: dp[m][n],
      matchedTargetIdx,
      matchedSpokenIdx
    };
  }

  /**
   * 判断短语词序列是否在 spokenTokens 中有序命中（支持连续或几乎连续匹配）
   */
  function containsPhraseTokens(spokenTokens, phraseTokens) {
    if (!phraseTokens.length) return true;
    if (!spokenTokens.length) return false;
    if (phraseTokens.length === 1) {
      return spokenTokens.includes(phraseTokens[0]);
    }
    // 1. 优先连续子串匹配
    for (let i = 0; i <= spokenTokens.length - phraseTokens.length; i++) {
      let ok = true;
      for (let k = 0; k < phraseTokens.length; k++) {
        if (spokenTokens[i + k] !== phraseTokens[k]) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
    // 2. 长短语允许 80% 以上有序匹配（容错口语轻微吞音）
    if (phraseTokens.length >= 3) {
      const { lcsCount } = alignTokens(phraseTokens, spokenTokens);
      return lcsCount / phraseTokens.length >= 0.8;
    }
    return false;
  }

  /**
   * 找到核心考点短语在 targetDisplayWords 中对应的展示词索引集合
   */
  function locateFocusWordIndices(targetDisplayWords, focusPhrase) {
    const focusTokens = tokenize(focusPhrase || "");
    const indices = new Set();
    if (!focusTokens.length) return indices;

    // 展平每个展示词对应的标准化 token 列表，以处理缩写/连字符
    const wordTokenMap = [];
    targetDisplayWords.forEach((word, wIdx) => {
      const toks = tokenize(word);
      toks.forEach((t) => wordTokenMap.push({ token: t, wordIdx: wIdx }));
    });

    const flatTokens = wordTokenMap.map((x) => x.token);
    for (let i = 0; i <= flatTokens.length - focusTokens.length; i++) {
      let ok = true;
      for (let k = 0; k < focusTokens.length; k++) {
        if (flatTokens[i + k] !== focusTokens[k]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (let k = 0; k < focusTokens.length; k++) {
          indices.add(wordTokenMap[i + k].wordIdx);
        }
        return indices;
      }
    }

    // 兜底：单 token 命中
    const focusSet = new Set(focusTokens);
    wordTokenMap.forEach((entry) => {
      if (focusSet.has(entry.token)) indices.add(entry.wordIdx);
    });
    return indices;
  }

  /**
   * 评估用户的口语转写结果
   * @param {string} spokenRaw - STT 识别文本
   * @param {object} item - 当前题目对象
   * @param {object} [course] - 当前课程对象（用于动态生成课程针对性反馈）
   */
  function evaluate(spokenRaw, item, course = null) {
    const targetDisplayWords = item.targetSentence.trim().split(/\s+/);
    const targetTokens = tokenize(item.targetSentence);
    const spokenTokens = tokenize(spokenRaw);
    const subjectTokens = tokenize(item.promptSubject || "");

    const baseFocusTokens = tokenize(item.baseVerb || "");
    const targetFocusTokens = tokenize(item.targetVerb || "");
    const baseFocusNorm = baseFocusTokens.join(" ");
    const targetFocusNorm = targetFocusTokens.join(" ");

    const { lcsCount, matchedTargetIdx } = alignTokens(targetTokens, spokenTokens);
    const rawCoverage = targetTokens.length ? lcsCount / targetTokens.length : 0;

    // 检测用户是否只接着主语说了后半句（主要针对三单主语替换题）
    let omittedSubjectOnly = false;
    if (
      course &&
      course.grammarType === "third-person-singular" &&
      subjectTokens.length > 0 &&
      targetTokens.length > subjectTokens.length
    ) {
      const restTokens = targetTokens.slice(subjectTokens.length);
      const restAlign = alignTokens(restTokens, spokenTokens);
      const restCoverage = restTokens.length ? restAlign.lcsCount / restTokens.length : 0;
      const spokeSubject = subjectTokens.every((st) => spokenTokens.includes(st));
      if (!spokeSubject && restCoverage >= 0.78) {
        omittedSubjectOnly = true;
      }
    }

    // 核心结构命中判定（支持单词与多词短语）
    const hasTargetVerb = containsPhraseTokens(spokenTokens, targetFocusTokens);
    const hasBaseVerbInstead =
      Boolean(baseFocusNorm && targetFocusNorm && baseFocusNorm !== targetFocusNorm) &&
      !hasTargetVerb &&
      containsPhraseTokens(spokenTokens, baseFocusTokens);

    // 将 flat targetTokens 匹配结果映射回 displayWords
    const wordTokenRanges = [];
    let cursor = 0;
    targetDisplayWords.forEach((word) => {
      const toks = tokenize(word);
      const start = cursor;
      const end = cursor + toks.length;
      cursor = end;
      wordTokenRanges.push({ start, end });
    });

    const focusWordIndices = locateFocusWordIndices(targetDisplayWords, item.targetVerb || "");

    // 构造逐词可视化 diff（用于结果卡片展示）
    const wordDiff = targetDisplayWords.map((word, idx) => {
      const { start, end } = wordTokenRanges[idx];
      let matchedCount = 0;
      for (let t = start; t < end; t++) {
        if (matchedTargetIdx.has(t)) matchedCount += 1;
      }
      const isMatched = end > start ? matchedCount / (end - start) >= 0.5 : true;
      const isVerb = focusWordIndices.has(idx);
      let state = isMatched ? "matched" : "missing";
      if (isVerb) {
        if (hasTargetVerb && isMatched) state = "verb-correct";
        else if (hasBaseVerbInstead) state = "verb-missed";
        else if (!hasTargetVerb) state = "verb-missing";
      }
      return {
        word,
        isVerb,
        state
      };
    });

    const score = Math.round(
      Math.min(100, (omittedSubjectOnly ? Math.max(rawCoverage, 0.72) : rawCoverage) * 100)
    );

    const isThirdPerson = !course || course.grammarType === "third-person-singular";
    const focusName = (course && course.uiLabels && course.uiLabels.focusLabel) || "核心结构";

    // 判定状态与精准反馈文案
    let status = "retry";
    let headline = "再听一遍，抓住画面与核心结构";
    let feedback = "识别内容与标准答案有一定差异，可以放慢语速或切到「答案跟读」先熟悉节奏后再挑战。";

    if (!spokenTokens.length) {
      status = "retry";
      headline = "未捕捉到清晰语音";
      feedback = "请靠近麦克风重试，或点击「盲听自检」自行开口核对答案。";
    } else if (hasBaseVerbInstead) {
      status = "verb_missed";
      if (isThirdPerson) {
        headline = `注意！漏掉了第三人称单数变形（${item.baseVerb} → ${item.targetVerb}）`;
        feedback = `你刚刚说出了原形「${item.baseVerb}」。因为主语「${item.promptSubject}」是第三人称单数，一般现在时必须变形为「${item.targetVerb}」(${item.phoneticTag || "-s"})。`;
      } else {
        headline = `核心考点仍停留在原句（${item.baseVerb} → ${item.targetVerb}）`;
        feedback = `检测到你仍保留了第一句的「${item.baseVerb}」。本题${focusName}应转换为「${item.targetVerb}」(${item.phoneticTag || "目标结构"})，再试一次！`;
      }
    } else if (hasTargetVerb && rawCoverage >= 0.76) {
      status = "perfect";
      headline = isThirdPerson
        ? "完美复述！三单变形非常准确"
        : `完美复述！${focusName}输出非常地道`;
      feedback = item.targetVerb
        ? `你准确说出了核心结构「${item.targetVerb}」(${item.phoneticTag || focusName})，已经建立起听觉画面反应！`
        : "句子还原度非常高，继续保持这种直接用声音联想画面的感觉！";
    } else if (hasTargetVerb && omittedSubjectOnly) {
      status = "perfect";
      headline = "三单变形准确！（小提醒：记得连主语完整说出）";
      feedback = `核心动词「${item.targetVerb}」变形完全正确！下次尝试把主语「${item.promptSubject}」一起流畅复述出来。`;
    } else if (hasTargetVerb && rawCoverage >= 0.52) {
      status = "retry";
      headline = `核心考点「${item.targetVerb}」已抓准，整句再补完整`;
      feedback = "最关键的结构已经说对了！可以点击「慢速重听」，在脑海里把整幅场景画面完整还原再复述一遍。";
    }

    return {
      status, // "perfect" | "verb_missed" | "retry"
      score,
      spokenRaw: spokenRaw || "",
      hasTargetVerb,
      hasBaseVerbInstead,
      omittedSubjectOnly,
      headline,
      feedback,
      wordDiff
    };
  }

  /**
   * 辅助工具：在句子中高亮指定词或短语（支持多词短语，用于结果展示和答案跟读模式）
   */
  function highlightVerbHtml(sentence, phrase, cssClass) {
    const escapedSentence = escapeHtml(sentence || "");
    if (!phrase || !phrase.trim()) return escapedSentence;
    const escapedPhrase = escapeHtml(phrase.trim()).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const flexiblePattern = escapedPhrase.replace(/\s+/g, "\\s+");
    const regex = new RegExp(`(${flexiblePattern})`, "i");
    return escapedSentence.replace(regex, `<mark class="${cssClass}">$1</mark>`);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  return {
    normalizeText,
    evaluate,
    highlightVerbHtml,
    escapeHtml
  };
})();
