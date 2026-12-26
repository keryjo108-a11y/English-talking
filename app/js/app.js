/**
 * app.js
 * EchoScene 听景 · 主应用状态机、三大题目板块导航与交互控制器
 */

(function () {
  const {
    COURSE_CATEGORIES,
    BUILTIN_COURSES,
    COURSE_TEMPLATE,
    getCategoryById,
    getUiLabels,
    parseQuickTextToCourse,
    validateCourseJson
  } = window.EchoCourses;
  const Storage = window.EchoStorage;
  const CloudSync = window.EchoCloudSync;
  const Speech = window.EchoSpeech;
  const Evaluator = window.EchoEvaluator;

  // =========================================================================
  // 应用状态
  // =========================================================================
  const savedSettings = Storage.getSettings();
  const state = {
    settings: savedSettings,
    progress: Storage.getProgress(),
    courses: [],
    currentCourseId: savedSettings.lastCourseId || "course-01-third-person",
    modalCategoryFilter: "all", // "all" | categoryId
    practiceMode: "blind",      // "blind" | "shadow"
    activeGroupId: "all",       // "all" | "missed" | groupId
    currentItemIndex: 0,        // 在当前过滤列表中的索引
    blindPhase: "idle",         // "idle" | "speaking_source" | "pause_between" | "paused" | "speaking_subject" | "waiting_answer" | "listening" | "reviewed"
    peekVisible: false,
    flowToken: 0,
    activeTimer: null,
    activeListener: null,
    lastEvaluation: null
  };

  // =========================================================================
  // DOM 快捷引用
  // =========================================================================
  const $ = (id) => document.getElementById(id);

  const dom = {
    headerCourseCode: $("headerCourseCode"),
    headerCourseTitle: $("headerCourseTitle"),
    statTodayPracticed: $("statTodayPracticed"),
    statStreak: $("statStreak"),
    engineStatusTag: $("engineStatusTag"),
    envBanner: $("envBanner"),
    envBannerText: $("envBannerText"),
    btnDismissEnvBanner: $("btnDismissEnvBanner"),

    // 板块导航舱
    categoryTabs: $("categoryTabs"),
    activeCategoryDesc: $("activeCategoryDesc"),
    categoryCourseStrip: $("categoryCourseStrip"),
    btnOpenCoursesInline: $("btnOpenCoursesInline"),

    btnModeBlind: $("btnModeBlind"),
    btnModeShadow: $("btnModeShadow"),
    modeHintText: $("modeHintText"),

    sidebarCategoryBadge: $("sidebarCategoryBadge"),
    courseProgressText: $("courseProgressText"),
    courseProgressBar: $("courseProgressBar"),
    groupFilterList: $("groupFilterList"),
    itemGrid: $("itemGrid"),

    stageCategoryBadge: $("stageCategoryBadge"),
    itemCounter: $("itemCounter"),
    itemGroupBadge: $("itemGroupBadge"),
    itemDocBadge: $("itemDocBadge"),
    speedPills: $("speedPills"),
    btnAnswerMic: $("btnAnswerMic"),
    btnAnswerSelf: $("btnAnswerSelf"),

    blindStepper: $("blindStepper"),
    stepLabel1: $("stepLabel1"),
    stepLabel2: $("stepLabel2"),
    stepLabel3: $("stepLabel3"),
    blindStage: $("blindStage"),
    shadowStage: $("shadowStage"),

    sceneBanner: $("sceneBanner"),
    sceneHintChip: $("sceneHintChip"),
    acousticOrb: $("acousticOrb"),
    orbIcon: $("orbIcon"),
    stageHeadline: $("stageHeadline"),
    stageSubtext: $("stageSubtext"),

    listeningPanel: $("listeningPanel"),
    micBars: $("micBars"),
    liveLabel: $("liveLabel"),
    liveTranscript: $("liveTranscript"),
    btnStopListening: $("btnStopListening"),

    selfCheckPrompt: $("selfCheckPrompt"),
    selfCheckPromptText: $("selfCheckPromptText"),
    btnSelfReveal: $("btnSelfReveal"),
    btnSelfReplayPrompt: $("btnSelfReplayPrompt"),

    peekBox: $("peekBox"),
    peekSourceLabel: $("peekSourceLabel"),
    peekPromptLabel: $("peekPromptLabel"),
    peekSourceText: $("peekSourceText"),
    peekSubjectText: $("peekSubjectText"),

    // 跟读模式
    shadowIntroText: $("shadowIntroText"),
    shadowSourceLabel: $("shadowSourceLabel"),
    shadowArrowLabel: $("shadowArrowLabel"),
    shadowTargetLabel: $("shadowTargetLabel"),
    shadowCardSource: $("shadowCardSource"),
    shadowCardTarget: $("shadowCardTarget"),
    shadowSourceText: $("shadowSourceText"),
    shadowSubjectTag: $("shadowSubjectTag"),
    shadowPhoneticBadge: $("shadowPhoneticBadge"),
    shadowTargetText: $("shadowTargetText"),
    shadowExplanation: $("shadowExplanation"),
    btnShadowPlaySource: $("btnShadowPlaySource"),
    btnShadowPlayTarget: $("btnShadowPlayTarget"),
    btnShadowPlayPair: $("btnShadowPlayPair"),
    btnShadowPracticeMic: $("btnShadowPracticeMic"),
    btnBackToBlind: $("btnBackToBlind"),

    // 底部控制
    btnPrevItem: $("btnPrevItem"),
    btnNextItem: $("btnNextItem"),
    btnStartBlind: $("btnStartBlind"),
    btnPauseThink: $("btnPauseThink"),
    btnStartSpeakNow: $("btnStartSpeakNow"),
    btnSlowReplay: $("btnSlowReplay"),
    btnPeekText: $("btnPeekText"),

    // 结果核对卡
    resultCard: $("resultCard"),
    resultBanner: $("resultBanner"),
    resultIcon: $("resultIcon"),
    resultHeadline: $("resultHeadline"),
    resultFeedback: $("resultFeedback"),
    resultScorePill: $("resultScorePill"),
    resFocusLabel: $("resFocusLabel"),
    resBaseVerb: $("resBaseVerb"),
    resTargetVerb: $("resTargetVerb"),
    resPhoneticTag: $("resPhoneticTag"),
    resSourceRowLabel: $("resSourceRowLabel"),
    resTargetRowLabel: $("resTargetRowLabel"),
    resSourceSentence: $("resSourceSentence"),
    resTargetDiff: $("resTargetDiff"),
    resSpokenRow: $("resSpokenRow"),
    resSpokenText: $("resSpokenText"),
    resExplanation: $("resExplanation"),
    selfRateBar: $("selfRateBar"),
    selfRateLabel: $("selfRateLabel"),
    btnSelfPass: $("btnSelfPass"),
    btnSelfMissVerb: $("btnSelfMissVerb"),
    btnPlayAnswerAudio: $("btnPlayAnswerAudio"),
    btnPlayPairCompare: $("btnPlayPairCompare"),
    btnRetryCurrent: $("btnRetryCurrent"),
    btnResultNext: $("btnResultNext"),

    // 弹窗
    modalCourses: $("modalCourses"),
    modalCoursesSummary: $("modalCoursesSummary"),
    modalCategoryFilters: $("modalCategoryFilters"),
    modalSettings: $("modalSettings"),
    modalGuide: $("modalGuide"),
    modalSync: $("modalSync"),

    // 云同步控件
    btnOpenSync: $("btnOpenSync"),
    headerSyncDot: $("headerSyncDot"),
    headerSyncLabel: $("headerSyncLabel"),
    syncStatusCard: $("syncStatusCard"),
    syncStatusIcon: $("syncStatusIcon"),
    syncStatusTitle: $("syncStatusTitle"),
    syncStatusDesc: $("syncStatusDesc"),
    btnSyncNow: $("btnSyncNow"),
    syncSetupSection: $("syncSetupSection"),
    syncTokenInput: $("syncTokenInput"),
    btnToggleTokenVisible: $("btnToggleTokenVisible"),
    btnConnectSync: $("btnConnectSync"),
    syncErrorBox: $("syncErrorBox"),
    syncConnectedSection: $("syncConnectedSection"),
    btnCopyMobileSyncLink: $("btnCopyMobileSyncLink"),
    btnCopyRawToken: $("btnCopyRawToken"),
    settingAutoSync: $("settingAutoSync"),
    syncGistInfo: $("syncGistInfo"),
    btnDisconnectSync: $("btnDisconnectSync"),
    btnExportBackup: $("btnExportBackup"),
    backupFileInput: $("backupFileInput"),
    courseCardList: $("courseCardList"),
    btnLoadSampleCourse: $("btnLoadSampleCourse"),
    quickCourseTitle: $("quickCourseTitle"),
    quickCourseCategory: $("quickCourseCategory"),
    quickCourseText: $("quickCourseText"),
    quickImportError: $("quickImportError"),
    jsonCourseInput: $("jsonCourseInput"),
    jsonImportError: $("jsonImportError"),
    jsonFileInput: $("jsonFileInput"),

    // 设置表单
    settingVoiceSelect: $("settingVoiceSelect"),
    settingPauseMs: $("settingPauseMs"),
    pauseMsLabel: $("pauseMsLabel"),
    settingShowSceneHint: $("settingShowSceneHint"),
    settingAutoStartMic: $("settingAutoStartMic"),
    settingTtsProvider: $("settingTtsProvider"),
    settingSttProvider: $("settingSttProvider"),
    aiConfigFields: $("aiConfigFields"),
    edgeConfigFields: $("edgeConfigFields"),
    settingAiBaseUrl: $("settingAiBaseUrl"),
    settingAiApiKey: $("settingAiApiKey"),
    settingAiTtsModel: $("settingAiTtsModel"),
    settingAiTtsVoice: $("settingAiTtsVoice"),
    settingAiSttModel: $("settingAiSttModel"),
    settingEdgeEndpoint: $("settingEdgeEndpoint"),
    settingEdgeVoice: $("settingEdgeVoice"),

    guideCourseSubtitle: $("guideCourseSubtitle"),
    guideModalContent: $("guideModalContent"),
    toastContainer: $("toastContainer")
  };

  // =========================================================================
  // 辅助工具
  // =========================================================================
  function showToast(message, duration = 3000) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  function loadAllCourses() {
    const custom = Storage.getCustomCourses().map((c) =>
      Object.assign({ categoryId: "custom", shortTitle: (c.title || "").slice(0, 12) }, c)
    );
    state.courses = [...BUILTIN_COURSES, ...custom];
    if (!state.courses.some((c) => c.id === state.currentCourseId)) {
      state.currentCourseId = state.courses[0].id;
    }
  }

  function getCurrentCourse() {
    return state.courses.find((c) => c.id === state.currentCourseId) || state.courses[0];
  }

  function getVisibleCategories() {
    return COURSE_CATEGORIES.filter((cat) => {
      if (cat.id === "custom") {
        return state.courses.some((c) => (c.categoryId || "custom") === "custom");
      }
      return true;
    });
  }

  function getCoursesByCategory(categoryId) {
    return state.courses.filter((c) => (c.categoryId || "custom") === categoryId);
  }

  function getCategoryStats(categoryId) {
    const list = getCoursesByCategory(categoryId);
    let total = 0;
    let mastered = 0;
    list.forEach((course) => {
      total += course.items.length;
      course.items.forEach((it) => {
        if (state.progress[it.id] && state.progress[it.id].mastered) mastered += 1;
      });
    });
    return { courseCount: list.length, total, mastered, pct: total ? Math.round((mastered / total) * 100) : 0 };
  }

  function selectCourse(courseId, silent = false) {
    if (!state.courses.some((c) => c.id === courseId)) return;
    cancelActiveFlow();
    state.currentCourseId = courseId;
    state.activeGroupId = "all";
    state.currentItemIndex = 0;
    state.settings = Storage.saveSettings({ lastCourseId: courseId });
    resetItemView();
    renderAll();
    if (!silent) {
      const course = getCurrentCourse();
      showToast(`已切换至：${course.code} · ${course.title}`);
    }
  }

  function getFilteredItems() {
    const course = getCurrentCourse();
    if (!course) return [];
    if (state.activeGroupId === "all") return course.items;
    if (state.activeGroupId === "missed") {
      return course.items.filter((it) => {
        const p = state.progress[it.id];
        return p && (p.verbMissedCount > 0 || p.lastStatus === "verb_missed" || p.lastStatus === "retry") && !p.mastered;
      });
    }
    return course.items.filter((it) => it.groupId === state.activeGroupId);
  }

  function getCurrentItem() {
    const items = getFilteredItems();
    if (!items.length) return null;
    if (state.currentItemIndex >= items.length) state.currentItemIndex = 0;
    if (state.currentItemIndex < 0) state.currentItemIndex = items.length - 1;
    return items[state.currentItemIndex];
  }

  function getGroupName(course, groupId) {
    const g = (course.groups || []).find((x) => x.id === groupId);
    return g ? g.name : "默认分组";
  }

  function cancelActiveFlow() {
    state.flowToken += 1;
    clearTimeout(state.activeTimer);
    state.activeTimer = null;
    Speech.stopSpeaking();
    if (state.activeListener) {
      state.activeListener.stop();
      state.activeListener = null;
    }
    Speech.stopListening();
    dom.shadowCardSource.classList.remove("speaking-now");
    dom.shadowCardTarget.classList.remove("speaking-now");
  }

  function delay(ms, token) {
    return new Promise((resolve) => {
      state.activeTimer = setTimeout(() => {
        resolve(token === state.flowToken);
      }, ms);
    });
  }

  // =========================================================================
  // 渲染 UI：顶部统计 & 三大题目板块导航舱
  // =========================================================================
  function renderTopStats() {
    const course = getCurrentCourse();
    dom.headerCourseCode.textContent = course.code || "01";
    dom.headerCourseTitle.textContent = course.title;

    const checkin = Storage.getCheckinSummary();
    dom.statTodayPracticed.textContent = String(checkin.todayPracticed);
    dom.statStreak.textContent = String(checkin.streak);

    const tts = state.settings.ttsProvider;
    const stt = state.settings.sttProvider;
    if (tts === "preset-mp3") {
      dom.engineStatusTag.textContent = "英音 Sonia";
    } else if (tts === "openai-compatible" || stt === "openai-compatible") {
      dom.engineStatusTag.textContent = "AI 语音接口";
    } else if (tts === "edge-tts-proxy") {
      dom.engineStatusTag.textContent = "Edge-TTS";
    } else {
      dom.engineStatusTag.textContent = "原生语音";
    }
  }

  function renderCategoryHub() {
    const currentCourse = getCurrentCourse();
    const activeCatId = currentCourse.categoryId || "tense-verb";
    const activeCat = getCategoryById(activeCatId);
    const categories = getVisibleCategories();

    // 1. 渲染三大（或含自定义）板块选项卡
    dom.categoryTabs.innerHTML = "";
    categories.forEach((cat) => {
      const stats = getCategoryStats(cat.id);
      const isActive = cat.id === activeCatId;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.setAttribute("aria-selected", String(isActive));
      btn.className = `category-tab theme-${cat.theme}${isActive ? " active" : ""}`;
      btn.innerHTML = `
        <div class="category-tab-head">
          <span class="category-tab-title-wrap">
            <span class="category-tab-icon">${cat.icon}</span>
            <span class="category-tab-index">${Evaluator.escapeHtml(cat.indexLabel)}</span>
            <span class="category-tab-name">${Evaluator.escapeHtml(cat.name)}</span>
          </span>
          <span class="category-tab-range">${Evaluator.escapeHtml(cat.rangeLabel)}</span>
        </div>
        <div class="category-tab-meta">
          <span>${stats.courseCount} 课 · ${stats.mastered}/${stats.total} 题掌握</span>
          <div class="category-mini-track" aria-hidden="true">
            <div class="category-mini-fill" style="width:${stats.pct}%"></div>
          </div>
        </div>
      `;
      btn.addEventListener("click", () => {
        if (cat.id === activeCatId) return;
        const catCourses = getCoursesByCategory(cat.id);
        if (catCourses.length > 0) {
          selectCourse(catCourses[0].id);
        }
      });
      dom.categoryTabs.appendChild(btn);
    });

    // 2. 渲染当前板块简介 & 板块下全部课程胶囊
    dom.activeCategoryDesc.textContent = `${activeCat.icon} ${activeCat.indexLabel} · ${activeCat.name}：${activeCat.description}`;

    const catCourses = getCoursesByCategory(activeCatId);
    dom.categoryCourseStrip.innerHTML = "";
    catCourses.forEach((course) => {
      const mastered = course.items.filter((it) => state.progress[it.id] && state.progress[it.id].mastered).length;
      const isActive = course.id === currentCourse.id;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `course-chip theme-${activeCat.theme}${isActive ? " active" : ""}`;
      chip.title = course.title;
      chip.innerHTML = `
        <span class="course-chip-code">${Evaluator.escapeHtml(course.code || "NEW")}</span>
        <span>${Evaluator.escapeHtml(course.shortTitle || course.title)}</span>
        <span class="course-chip-stat">${mastered}/${course.items.length}</span>
      `;
      chip.addEventListener("click", () => {
        if (course.id !== currentCourse.id) {
          selectCourse(course.id);
        }
      });
      dom.categoryCourseStrip.appendChild(chip);
    });
  }

  function renderSidebar() {
    const course = getCurrentCourse();
    const cat = getCategoryById(course.categoryId);
    const total = course.items.length;
    const masteredCount = course.items.filter((it) => state.progress[it.id] && state.progress[it.id].mastered).length;
    const pct = total ? Math.round((masteredCount / total) * 100) : 0;

    dom.sidebarCategoryBadge.className = `category-pill theme-${cat.theme}`;
    dom.sidebarCategoryBadge.textContent = `${cat.icon} ${cat.indexLabel} · ${cat.name}`;

    dom.courseProgressText.textContent = `${masteredCount} / ${total} 已掌握`;
    dom.courseProgressBar.style.width = `${pct}%`;

    // 渲染分组筛选器
    const missedCount = course.items.filter((it) => {
      const p = state.progress[it.id];
      return p && (p.verbMissedCount > 0 || p.lastStatus === "verb_missed" || p.lastStatus === "retry") && !p.mastered;
    }).length;

    const extraGroups =
      course.groups && course.groups.length > 1
        ? course.groups.map((g) => ({
            id: g.id,
            name: g.name,
            count: course.items.filter((it) => it.groupId === g.id).length
          }))
        : [];

    const filters = [{ id: "all", name: "本课全部题目", count: total }, ...extraGroups];
    if (missedCount > 0 || state.activeGroupId === "missed") {
      const missName = course.grammarType === "third-person-singular" ? "⚠️ 错题 / 漏 -s 强化" : "⚠️ 错题 / 核心结构强化";
      filters.push({ id: "missed", name: missName, count: missedCount });
    }

    dom.groupFilterList.innerHTML = "";
    filters.forEach((f) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `group-filter-btn${state.activeGroupId === f.id ? " active" : ""}`;
      btn.innerHTML = `<span>${Evaluator.escapeHtml(f.name)}</span><span class="group-count">${f.count}</span>`;
      btn.addEventListener("click", () => {
        cancelActiveFlow();
        state.activeGroupId = f.id;
        state.currentItemIndex = 0;
        resetItemView();
        renderAll();
      });
      dom.groupFilterList.appendChild(btn);
    });

    // 渲染题目编号网格
    const items = getFilteredItems();
    dom.itemGrid.innerHTML = "";
    if (!items.length) {
      dom.itemGrid.innerHTML = `<div style="grid-column: 1/-1; font-size:12px; color:#7c8394; padding:8px 0;">当前分组暂无待强化题目，太棒了！</div>`;
      return;
    }

    items.forEach((item, idx) => {
      const p = state.progress[item.id];
      const btn = document.createElement("button");
      btn.type = "button";
      const classes = ["item-dot-btn"];
      if (idx === state.currentItemIndex) classes.push("active");
      if (p && p.mastered) classes.push("mastered");
      else if (p && (p.lastStatus === "verb_missed" || p.verbMissedCount > 0)) classes.push("verb-missed");
      if (item.fromDoc) classes.push("from-doc");
      btn.className = classes.join(" ");
      btn.textContent = String(idx + 1);
      btn.title = item.fromDoc ? `第 ${idx + 1} 题（原文档例题）` : `第 ${idx + 1} 题`;
      btn.addEventListener("click", () => {
        cancelActiveFlow();
        state.currentItemIndex = idx;
        resetItemView();
        renderAll();
      });
      dom.itemGrid.appendChild(btn);
    });
  }

  function renderModeUI() {
    const course = getCurrentCourse();
    const ui = getUiLabels(course);
    const isBlind = state.practiceMode === "blind";

    dom.btnModeBlind.classList.toggle("active", isBlind);
    dom.btnModeBlind.setAttribute("aria-selected", String(isBlind));
    dom.btnModeShadow.classList.toggle("active", !isBlind);
    dom.btnModeShadow.setAttribute("aria-selected", String(!isBlind));

    dom.blindStepper.classList.toggle("hidden", !isBlind);
    dom.blindStage.classList.toggle("hidden", !isBlind);
    dom.shadowStage.classList.toggle("hidden", isBlind);

    dom.btnStartBlind.classList.toggle("hidden", !isBlind);
    dom.btnPeekText.classList.toggle("hidden", !isBlind);

    dom.modeHintText.textContent = isBlind ? ui.blindHint : ui.shadowHint;
    dom.shadowIntroText.textContent = ui.shadowHint;
  }

  function renderQuickControls() {
    const currentRate = Number(state.settings.rate) || 0.92;
    dom.speedPills.querySelectorAll("button").forEach((btn) => {
      const r = Number(btn.dataset.rate);
      btn.classList.toggle("active", Math.abs(r - currentRate) < 0.04);
    });

    const isMic = state.settings.answerMode !== "self";
    dom.btnAnswerMic.classList.toggle("active", isMic);
    dom.btnAnswerSelf.classList.toggle("active", !isMic);
  }

  function renderStepper() {
    const phase = state.blindPhase;
    const nodes = dom.blindStepper.querySelectorAll(".step-node");
    nodes.forEach((node) => {
      const step = Number(node.dataset.step);
      node.classList.remove("active", "done");
      if (phase === "speaking_source") {
        if (step === 1) node.classList.add("active");
      } else if (phase === "pause_between" || phase === "paused") {
        if (step === 1) node.classList.add("done");
        if (step === 2) node.classList.add("active");
      } else if (phase === "speaking_subject") {
        if (step === 1) node.classList.add("done");
        if (step === 2) node.classList.add("active");
      } else if (phase === "waiting_answer" || phase === "listening") {
        if (step <= 2) node.classList.add("done");
        if (step === 3) node.classList.add("active");
      } else if (phase === "reviewed") {
        node.classList.add("done");
      }
    });
  }

  function renderStage() {
    const course = getCurrentCourse();
    const cat = getCategoryById(course.categoryId);
    const ui = getUiLabels(course);
    const items = getFilteredItems();
    const item = getCurrentItem();

    dom.stageCategoryBadge.className = `category-pill small theme-${cat.theme}`;
    dom.stageCategoryBadge.textContent = `${cat.icon} ${cat.indexLabel} · ${course.code}`;

    // 动态更新三步流程条与对比标签
    dom.stepLabel1.textContent = ui.step1;
    dom.stepLabel2.textContent = ui.step2;
    dom.stepLabel3.textContent = ui.step3;
    dom.peekSourceLabel.textContent = ui.sourceTag;
    dom.peekPromptLabel.textContent = ui.promptTag;
    dom.shadowSourceLabel.textContent = ui.sourceTag;
    dom.shadowArrowLabel.textContent = ui.promptTag;
    dom.shadowTargetLabel.textContent = ui.targetTag;
    dom.selfCheckPromptText.textContent = ui.selfCheckPrompt;

    if (!item) {
      dom.itemCounter.textContent = "0 / 0";
      dom.stageHeadline.textContent = "当前筛选下没有题目";
      dom.stageSubtext.textContent = "请切换回「本课全部题目」继续打卡。";
      return;
    }

    dom.itemCounter.textContent = `第 ${state.currentItemIndex + 1} / ${items.length} 题`;
    dom.itemGroupBadge.textContent = getGroupName(course, item.groupId);
    dom.itemDocBadge.classList.toggle("hidden", !item.fromDoc);

    // 画面感提示（非英文文本）
    dom.sceneBanner.classList.toggle("hidden", !state.settings.showSceneHint);
    dom.sceneHintChip.textContent = `${item.sceneIcon || "🎧"} ${item.sceneHint || "闭眼想象动作画面"}`;

    // 偷看提示盒
    dom.peekBox.classList.toggle("hidden", !state.peekVisible);
    dom.peekSourceText.textContent = item.sourceSentence;
    dom.peekSubjectText.textContent = item.promptSubject;
    dom.btnPeekText.textContent = state.peekVisible ? "🙈 隐藏提示" : "👁️ 提示文本";

    // 跟读模式内容渲染
    dom.shadowSourceText.innerHTML = Evaluator.highlightVerbHtml(
      item.sourceSentence,
      item.baseVerb,
      "verb-base-mark"
    );
    dom.shadowSubjectTag.textContent = item.promptSubject;
    dom.shadowPhoneticBadge.textContent = item.phoneticTag || ui.focusLabel;
    dom.shadowTargetText.innerHTML = Evaluator.highlightVerbHtml(
      item.targetSentence,
      item.targetVerb,
      "verb-target-mark"
    );
    dom.shadowExplanation.textContent = item.explanation || "";

    // 声学球与提示状态
    renderBlindPhaseUI(item, course, ui);
    renderStepper();
  }

  function renderBlindPhaseUI(item, course, ui) {
    const orb = dom.acousticOrb;
    orb.className = "acoustic-orb";
    dom.listeningPanel.classList.add("hidden");
    dom.selfCheckPrompt.classList.add("hidden");
    dom.btnPauseThink.classList.add("hidden");
    dom.btnStartSpeakNow.classList.add("hidden");

    const phase = state.blindPhase;
    if (phase === "idle") {
      orb.classList.add("state-idle");
      dom.orbIcon.textContent = item.sceneIcon || "🎧";
      dom.stageHeadline.textContent = "准备好进入纯听觉画面了吗？";
      dom.stageSubtext.textContent = `点击圆球或「开始本题盲听」（空格键）：${ui.step1} → ${ui.step2} → ${ui.step3}。`;
      dom.btnStartBlind.textContent = "▶ 开始本题盲听";
    } else if (phase === "speaking_source") {
      orb.classList.add("state-speaking-source");
      dom.orbIcon.textContent = "🔊";
      dom.stageHeadline.textContent = `Step 1 · ${ui.step1}`;
      dom.stageSubtext.textContent = "专注听声音，不要翻译中文，直接在脑海中浮现动作与场景画面...";
      dom.btnStartBlind.textContent = "↻ 重新播放";
      dom.btnPauseThink.classList.remove("hidden");
      dom.btnPauseThink.textContent = "⏸ 暂停反刍思考";
    } else if (phase === "pause_between") {
      orb.classList.add("state-speaking-source");
      dom.orbIcon.textContent = "💭";
      dom.stageHeadline.textContent = "短暂缓冲 · 画面留在脑海中";
      dom.stageSubtext.textContent = `即将播报「${ui.promptTag}」，准备好完成语言转换！`;
      dom.btnStartBlind.textContent = "↻ 重新播放";
      dom.btnPauseThink.classList.remove("hidden");
      dom.btnPauseThink.textContent = "⏸ 暂停反刍思考";
    } else if (phase === "paused") {
      orb.classList.add("state-paused");
      dom.orbIcon.textContent = "⏸";
      dom.stageHeadline.textContent = "已暂停反刍思考";
      dom.stageSubtext.textContent = `在脑中回放刚才听到的画面与句子，准备好后继续听「${ui.promptTag}」或直接开口。`;
      dom.btnStartBlind.textContent = "↻ 重头再听";
      dom.btnPauseThink.classList.remove("hidden");
      dom.btnPauseThink.textContent = `▶ 继续听${ui.promptTag}`;
      dom.btnStartSpeakNow.classList.remove("hidden");
    } else if (phase === "speaking_subject") {
      orb.classList.add("state-speaking-subject");
      dom.orbIcon.textContent = "✨";
      dom.stageHeadline.textContent = `Step 2 · ${ui.step2}`;
      dom.stageSubtext.textContent = `抓住刚刚听到的「${ui.promptTag}」，立刻在脑海中组装目标句子！`;
      dom.btnStartBlind.textContent = "↻ 重新播放";
    } else if (phase === "waiting_answer") {
      orb.classList.add("state-idle");
      dom.orbIcon.textContent = "🗣️";
      dom.stageHeadline.textContent = `Step 3 · ${ui.step3}`;
      dom.stageSubtext.textContent = ui.selfCheckPrompt;
      dom.btnStartBlind.textContent = "↻ 重新盲听";
      if (state.settings.answerMode === "self") {
        dom.selfCheckPrompt.classList.remove("hidden");
      } else {
        dom.btnStartSpeakNow.classList.remove("hidden");
      }
    } else if (phase === "listening") {
      orb.classList.add("state-listening");
      dom.orbIcon.textContent = "🎙️";
      dom.stageHeadline.textContent = "正在聆听你的英文复述...";
      dom.stageSubtext.textContent = "清晰说出完整的目标句子，说完停顿约 2 秒将自动核对。";
      dom.btnStartBlind.textContent = "↻ 重新盲听";
      dom.listeningPanel.classList.remove("hidden");
    } else if (phase === "reviewed") {
      orb.classList.add("state-idle");
      dom.orbIcon.textContent = "✅";
      dom.stageHeadline.textContent = `已完成核对，查看下方「${ui.focusLabel}」诊断`;
      dom.stageSubtext.textContent = "可以听标准答案对比、再练一次，或进入下一题继续打卡。";
      dom.btnStartBlind.textContent = "↻ 再盲听一次";
    }
  }

  function renderResultCard(evaluation, isSelfCheck = false) {
    const course = getCurrentCourse();
    const ui = getUiLabels(course);
    const item = getCurrentItem();
    if (!item) return;

    dom.resultCard.classList.remove("hidden");
    dom.resFocusLabel.textContent = ui.focusLabel;
    dom.resBaseVerb.textContent = item.baseVerb || "原句焦点";
    dom.resTargetVerb.textContent = item.targetVerb || "目标结构";
    dom.resPhoneticTag.textContent = item.phoneticTag || ui.focusLabel;
    dom.resSourceRowLabel.textContent = ui.sourceTag.replace(/^第一句\s*·\s*/, "原句 · ");
    dom.resTargetRowLabel.textContent = ui.targetTag.replace(/^第二句\s*·\s*/, "答案 · ");

    dom.resSourceSentence.innerHTML = Evaluator.highlightVerbHtml(
      item.sourceSentence,
      item.baseVerb,
      "verb-base-mark"
    );
    dom.resExplanation.textContent = item.explanation || "";

    if (isSelfCheck) {
      dom.resultBanner.className = "result-banner status-self";
      dom.resultIcon.textContent = "👂";
      dom.resultHeadline.textContent = "标准答案已揭晓，请对照刚刚说出的句子";
      dom.resultFeedback.textContent = `重点自检：本题「${ui.focusLabel}」(${item.targetVerb || item.phoneticTag}) 是否准确流畅地发出了声音？`;
      dom.resultScorePill.textContent = "自检模式";
      dom.resTargetDiff.innerHTML = Evaluator.highlightVerbHtml(
        item.targetSentence,
        item.targetVerb,
        "verb-target-mark"
      );
      dom.resSpokenRow.classList.add("hidden");
      dom.selfRateBar.classList.remove("hidden");
      dom.selfRateLabel.textContent = `核对刚刚说出的句子，本题「${ui.focusLabel}」准确流畅吗？`;
    } else {
      dom.resSpokenRow.classList.remove("hidden");
      dom.selfRateBar.classList.add("hidden");
      dom.resultBanner.className = `result-banner status-${evaluation.status}`;
      dom.resultIcon.textContent =
        evaluation.status === "perfect" ? "🎉" : evaluation.status === "verb_missed" ? "⚠️" : "🔄";
      dom.resultHeadline.textContent = evaluation.headline;
      dom.resultFeedback.textContent = evaluation.feedback;
      dom.resultScorePill.textContent = `${evaluation.score}%`;
      dom.resSpokenText.textContent = evaluation.spokenRaw ? `“${evaluation.spokenRaw}”` : "（未识别到文本）";

      dom.resTargetDiff.innerHTML = evaluation.wordDiff
        .map((w) => `<span class="diff-word ${w.state}">${Evaluator.escapeHtml(w.word)}</span>`)
        .join("");
    }
  }

  function resetItemView() {
    state.blindPhase = "idle";
    state.peekVisible = false;
    state.lastEvaluation = null;
    dom.resultCard.classList.add("hidden");
    dom.liveTranscript.textContent = "请直接开口说出完整句子";
    updateMicBars(0);
  }

  function renderAll() {
    renderTopStats();
    renderCategoryHub();
    renderSidebar();
    renderModeUI();
    renderQuickControls();
    renderStage();
  }

  // =========================================================================
  // 核心盲听练习流程控制
  // =========================================================================
  async function runBlindSequence(overrideRate = null) {
    const item = getCurrentItem();
    if (!item) return;

    cancelActiveFlow();
    const token = state.flowToken;
    resetItemView();

    const speakSettings = Object.assign({}, state.settings);
    if (overrideRate) speakSettings.rate = overrideRate;

    // Step 1: 播报第一句
    state.blindPhase = "speaking_source";
    renderStage();

    try {
      await Speech.speak(item.sourceSentence, speakSettings, (notice) => showToast(notice, 4000));
    } catch (err) {
      showToast(err.message || "语音播报遇到问题");
    }
    if (token !== state.flowToken) return;

    // 句间思考停顿
    state.blindPhase = "pause_between";
    renderStage();
    const pauseMs = Number(state.settings.pauseBetweenMs) || 1100;
    const stillActive = await delay(pauseMs, token);
    if (!stillActive) return;

    // Step 2: 播报转换提示/关键词
    await playSubjectAndAwaitAnswer(token, speakSettings);
  }

  async function playSubjectAndAwaitAnswer(token, speakSettings) {
    const item = getCurrentItem();
    if (!item || token !== state.flowToken) return;

    state.blindPhase = "speaking_subject";
    renderStage();

    try {
      await Speech.speak(item.promptSubject, speakSettings, (notice) => showToast(notice, 4000));
    } catch (err) {
      showToast(err.message || "提示播报遇到问题");
    }
    if (token !== state.flowToken) return;

    // Step 3: 进入复述作答阶段（手机端避免脱离点击手势自动开麦被 Chrome 拦截，改为点击按钮触发）
    const isMobile = Speech.getCapabilities().isMobile;
    if (state.settings.answerMode === "mic" && state.settings.autoStartMic && !isMobile) {
      beginMicRecording();
    } else {
      state.blindPhase = "waiting_answer";
      renderStage();
    }
  }

  function togglePauseThink() {
    if (state.blindPhase === "speaking_source" || state.blindPhase === "pause_between") {
      cancelActiveFlow();
      state.blindPhase = "paused";
      renderStage();
      showToast("已暂停，可在脑海中反刍第一句的画面与声音。");
    } else if (state.blindPhase === "paused") {
      const token = state.flowToken;
      playSubjectAndAwaitAnswer(token, state.settings);
    }
  }

  function updateMicBars(level) {
    const bars = dom.micBars.querySelectorAll("span");
    const basePattern = [0.45, 0.72, 0.9, 1, 0.85, 0.95, 1, 0.78, 0.62, 0.45];
    bars.forEach((bar, i) => {
      const jitter = level > 0.02 ? 0.7 + Math.random() * 0.5 : 0;
      const h = Math.max(6, Math.min(28, 6 + level * 26 * basePattern[i] * jitter));
      bar.style.height = `${Math.round(h)}px`;
    });
  }

  async function beginMicRecording() {
    const course = getCurrentCourse();
    const item = getCurrentItem();
    if (!item) return;

    cancelActiveFlow();
    state.blindPhase = "listening";
    dom.liveLabel.textContent =
      state.settings.sttProvider === "openai-compatible" && state.settings.aiApiKey
        ? "AI Whisper 录音中... 说完请点击下方「完成复述」"
        : "正在聆听你的英文复述（说完稍停将自动核对）...";
    dom.liveTranscript.textContent = "请开口说出完整句子...";
    renderStage();

    state.activeListener = await Speech.startListening(state.settings, {
      onLevel: (lvl) => updateMicBars(lvl),
      onStateChange: (st) => {
        if (st === "transcribing") {
          dom.liveLabel.textContent = "正在通过 AI Whisper 转写分析...";
        }
      },
      onInterim: (text) => {
        dom.liveTranscript.textContent = text || "请开口说出完整句子...";
      },
      onFinal: (finalText) => {
        state.activeListener = null;
        updateMicBars(0);
        const evaluation = Evaluator.evaluate(finalText, item, course);
        state.lastEvaluation = evaluation;
        state.blindPhase = "reviewed";
        state.progress = Storage.recordAttempt(item.id, evaluation.status);
        triggerAutoSync();
        renderAll();
        renderResultCard(evaluation, false);
      },
      onError: (msg) => {
        state.activeListener = null;
        updateMicBars(0);
        state.blindPhase = "waiting_answer";
        renderStage();
        showToast(msg, 4500);
      }
    });
  }

  function revealSelfCheckAnswer() {
    const item = getCurrentItem();
    if (!item) return;
    cancelActiveFlow();
    state.blindPhase = "reviewed";
    renderStage();
    renderResultCard(null, true);
    Speech.speak(item.targetSentence, state.settings).catch(() => {});
  }

  // =========================================================================
  // 答案跟读模式控制
  // =========================================================================
  async function playShadowPair() {
    const item = getCurrentItem();
    if (!item) return;
    cancelActiveFlow();
    const token = state.flowToken;

    dom.shadowCardSource.classList.add("speaking-now");
    try {
      await Speech.speak(item.sourceSentence, state.settings, (n) => showToast(n, 3500));
    } catch {}
    dom.shadowCardSource.classList.remove("speaking-now");
    if (token !== state.flowToken) return;

    const ok = await delay(850, token);
    if (!ok) return;

    dom.shadowCardTarget.classList.add("speaking-now");
    try {
      await Speech.speak(item.targetSentence, state.settings, (n) => showToast(n, 3500));
    } catch {}
    dom.shadowCardTarget.classList.remove("speaking-now");
  }

  // =========================================================================
  // 弹窗：16 课全景板块中心与导入
  // =========================================================================
  function openModal(modalEl) {
    modalEl.classList.remove("hidden");
  }

  function closeModal(modalEl) {
    modalEl.classList.add("hidden");
  }

  function renderCourseModalList() {
    const categories = getVisibleCategories();
    const totalCourses = state.courses.length;
    const totalItems = state.courses.reduce((sum, c) => sum + c.items.length, 0);
    const totalMastered = state.courses.reduce(
      (sum, c) => sum + c.items.filter((it) => state.progress[it.id] && state.progress[it.id].mastered).length,
      0
    );

    dom.modalCoursesSummary.textContent = `当前共 ${totalCourses} 门课程 · ${totalItems} 道实战题（已掌握 ${totalMastered} 题），按三大题目板块清晰归类`;

    // 渲染顶部板块筛选按钮
    dom.modalCategoryFilters.innerHTML = "";
    const filterItems = [{ id: "all", label: `全部板块 (${totalCourses}课)` }].concat(
      categories.map((cat) => {
        const list = getCoursesByCategory(cat.id);
        return { id: cat.id, label: `${cat.icon} ${cat.indexLabel} · ${cat.name} (${list.length})` };
      })
    );
    filterItems.forEach((f) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `modal-cat-filter-btn${state.modalCategoryFilter === f.id ? " active" : ""}`;
      btn.textContent = f.label;
      btn.addEventListener("click", () => {
        state.modalCategoryFilter = f.id;
        renderCourseModalList();
      });
      dom.modalCategoryFilters.appendChild(btn);
    });

    // 按板块分节渲染课程卡片
    dom.courseCardList.innerHTML = "";
    const shownCategories =
      state.modalCategoryFilter === "all"
        ? categories
        : categories.filter((c) => c.id === state.modalCategoryFilter);

    shownCategories.forEach((cat) => {
      const catCourses = getCoursesByCategory(cat.id);
      if (!catCourses.length) return;
      const stats = getCategoryStats(cat.id);

      const section = document.createElement("div");
      section.className = "modal-category-section";

      const head = document.createElement("div");
      head.className = `modal-category-section-head theme-${cat.theme}`;
      head.innerHTML = `
        <span class="modal-category-section-title">${cat.icon} ${Evaluator.escapeHtml(cat.indexLabel)} · ${Evaluator.escapeHtml(cat.name)}</span>
        <span class="modal-category-section-stat">${stats.courseCount} 课 · ${stats.mastered}/${stats.total} 已掌握</span>
      `;
      section.appendChild(head);

      const cardsWrap = document.createElement("div");
      cardsWrap.className = "modal-category-cards";

      catCourses.forEach((course) => {
        const isActive = course.id === state.currentCourseId;
        const mastered = course.items.filter((it) => state.progress[it.id] && state.progress[it.id].mastered).length;
        const card = document.createElement("div");
        card.className = `course-item-card${isActive ? " active" : ""}`;
        card.innerHTML = `
          <div class="course-item-info">
            <div class="course-item-meta">
              <span class="course-code-badge">${Evaluator.escapeHtml(course.code || "01")}</span>
              <span class="category-pill small theme-${cat.theme}">${Evaluator.escapeHtml(cat.indexLabel)}</span>
              <span style="font-size:12px; color:#525969;">${mastered} / ${course.items.length} 题掌握</span>
            </div>
            <h3>${Evaluator.escapeHtml(course.title)}</h3>
            <p>${Evaluator.escapeHtml(course.subtitle || course.description || "")}</p>
          </div>
          <div class="course-item-actions">
            ${
              course.isCustom
                ? `<button type="button" class="ghost-btn small danger-text" data-delete-course="${course.id}">删除</button>`
                : ""
            }
            <button type="button" class="${isActive ? "secondary-btn" : "primary-btn"}" data-select-course="${course.id}">
              ${isActive ? "当前课程" : "切换练习"}
            </button>
          </div>
        `;
        cardsWrap.appendChild(card);
      });

      section.appendChild(cardsWrap);
      dom.courseCardList.appendChild(section);
    });

    dom.courseCardList.querySelectorAll("[data-select-course]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-select-course");
        selectCourse(id);
        closeModal(dom.modalCourses);
      });
    });

    dom.courseCardList.querySelectorAll("[data-delete-course]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-delete-course");
        Storage.removeCustomCourse(id);
        loadAllCourses();
        renderCourseModalList();
        renderAll();
        showToast("已删除自定义课程");
      });
    });
  }

  function switchCourseModalTab(tabName) {
    dom.modalCourses.querySelectorAll(".modal-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.courseTab === tabName);
    });
    $("courseTabList").classList.toggle("hidden", tabName !== "list");
    $("courseTabQuick").classList.toggle("hidden", tabName !== "quick");
    $("courseTabJson").classList.toggle("hidden", tabName !== "json");
  }

  // =========================================================================
  // 弹窗：设置面板
  // =========================================================================
  function populateVoiceSelect() {
    const voices = Speech.getEnglishVoices();
    dom.settingVoiceSelect.innerHTML = "";
    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = voices.length
      ? `自动优选最佳英文音色（当前：${voices[0].name}）`
      : "浏览器默认英文音色";
    dom.settingVoiceSelect.appendChild(autoOpt);

    voices.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v.name;
      const tag = v.localService ? "本地稳定" : "在线";
      opt.textContent = `[${tag}] ${v.name} (${v.lang})`;
      dom.settingVoiceSelect.appendChild(opt);
    });
    dom.settingVoiceSelect.value = state.settings.voiceName || "";
  }

  function syncProviderSubPanels() {
    const tts = dom.settingTtsProvider.value;
    const stt = dom.settingSttProvider.value;
    const needOpenAi = tts === "openai-compatible" || stt === "openai-compatible";
    const needEdge = tts === "edge-tts-proxy";
    dom.aiConfigFields.classList.toggle("hidden", !needOpenAi);
    dom.edgeConfigFields.classList.toggle("hidden", !needEdge);
  }

  function loadSettingsToModal() {
    const s = state.settings;
    populateVoiceSelect();
    dom.settingPauseMs.value = String(s.pauseBetweenMs || 1100);
    dom.pauseMsLabel.textContent = `${((s.pauseBetweenMs || 1100) / 1000).toFixed(1)} 秒`;
    dom.settingShowSceneHint.checked = Boolean(s.showSceneHint);
    dom.settingAutoStartMic.checked = Boolean(s.autoStartMic);

    dom.settingTtsProvider.value = s.ttsProvider || "preset-mp3";
    dom.settingSttProvider.value = s.sttProvider || "browser";
    dom.settingAiBaseUrl.value = s.aiBaseUrl || "https://api.openai.com/v1";
    dom.settingAiApiKey.value = s.aiApiKey || "";
    dom.settingAiTtsModel.value = s.aiTtsModel || "tts-1";
    dom.settingAiTtsVoice.value = s.aiTtsVoice || "alloy";
    dom.settingAiSttModel.value = s.aiSttModel || "whisper-1";
    dom.settingEdgeEndpoint.value = s.edgeTtsEndpoint || "http://localhost:5050/v1/audio/speech";
    dom.settingEdgeVoice.value = s.edgeTtsVoice || "en-US-AriaNeural";
    syncProviderSubPanels();
  }

  function readSettingsFromModal() {
    return {
      voiceName: dom.settingVoiceSelect.value,
      pauseBetweenMs: Number(dom.settingPauseMs.value) || 1100,
      showSceneHint: dom.settingShowSceneHint.checked,
      autoStartMic: dom.settingAutoStartMic.checked,
      ttsProvider: dom.settingTtsProvider.value,
      sttProvider: dom.settingSttProvider.value,
      aiBaseUrl: dom.settingAiBaseUrl.value.trim() || "https://api.openai.com/v1",
      aiApiKey: dom.settingAiApiKey.value.trim(),
      aiTtsModel: dom.settingAiTtsModel.value.trim() || "tts-1",
      aiTtsVoice: dom.settingAiTtsVoice.value.trim() || "alloy",
      aiSttModel: dom.settingAiSttModel.value.trim() || "whisper-1",
      edgeTtsEndpoint: dom.settingEdgeEndpoint.value.trim() || "http://localhost:5050/v1/audio/speech",
      edgeTtsVoice: dom.settingEdgeVoice.value.trim() || "en-US-AriaNeural"
    };
  }

  // =========================================================================
  // 弹窗：课程指导与语法速查
  // =========================================================================
  function renderGuideModal() {
    const course = getCurrentCourse();
    const cat = getCategoryById(course.categoryId);
    const ui = getUiLabels(course);
    dom.guideCourseSubtitle.textContent = `${cat.icon} ${cat.indexLabel} · ${cat.name} ｜ 第 ${course.code} 课：${course.title}`;

    const subjectsHtml =
      course.subjectExamples && course.subjectExamples.length
        ? `
          <div class="guide-block">
            <h3>高频核心结构 / 关键词清单</h3>
            <div class="subject-chips">
              ${course.subjectExamples.map((s) => `<span class="subject-chip">${Evaluator.escapeHtml(s)}</span>`).join("")}
            </div>
          </div>
        `
        : "";

    const rulesHtml =
      course.rules && course.rules.length
        ? `
          <div class="guide-block">
            <h3>本课核心语法与造句规律</h3>
            <div class="rule-grid">
              ${course.rules
                .map(
                  (r) => `
                <div class="rule-card">
                  <h4>${Evaluator.escapeHtml(r.title)}</h4>
                  <p>${Evaluator.escapeHtml(r.detail)}</p>
                  <div class="rule-examples">
                    ${(r.examples || []).map((ex) => `<span>${Evaluator.escapeHtml(ex)}</span>`).join("")}
                  </div>
                </div>`
                )
                .join("")}
            </div>
          </div>
        `
        : "";

    const tipsHtml =
      course.tips && course.tips.length
        ? `
          <div class="guide-block">
            <h3>高效打卡技巧</h3>
            <ul class="tips-list">
              ${course.tips.map((t) => `<li>${Evaluator.escapeHtml(t)}</li>`).join("")}
            </ul>
          </div>
        `
        : "";

    dom.guideModalContent.innerHTML = `
      <div class="guide-block">
        <h3>训练目标与练习流程</h3>
        <p>${Evaluator.escapeHtml(course.description || "")}</p>
        <p><strong>三步盲听闭环：</strong>${Evaluator.escapeHtml(ui.flowDesc)}</p>
      </div>
      ${subjectsHtml}
      ${rulesHtml}
      ${tipsHtml}
    `;
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  function bindEvents() {
    dom.btnDismissEnvBanner.addEventListener("click", () => dom.envBanner.classList.add("hidden"));

    // 模式切换
    dom.btnModeBlind.addEventListener("click", () => {
      cancelActiveFlow();
      state.practiceMode = "blind";
      resetItemView();
      renderAll();
    });
    dom.btnModeShadow.addEventListener("click", () => {
      cancelActiveFlow();
      state.practiceMode = "shadow";
      resetItemView();
      renderAll();
    });

    // 语速快捷切换
    dom.speedPills.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rate = Number(btn.dataset.rate);
        state.settings = Storage.saveSettings({ rate });
        renderQuickControls();
        showToast(`播报语速已调整为 ${rate}x`);
      });
    });

    // 语音判定 vs 盲听自检
    dom.btnAnswerMic.addEventListener("click", () => {
      state.settings = Storage.saveSettings({ answerMode: "mic" });
      renderQuickControls();
      if (state.blindPhase === "waiting_answer") renderStage();
      showToast("已切换为「麦克风语音判定」模式");
    });
    dom.btnAnswerSelf.addEventListener("click", () => {
      cancelActiveFlow();
      state.settings = Storage.saveSettings({ answerMode: "self" });
      renderQuickControls();
      if (state.blindPhase === "listening" || state.blindPhase === "waiting_answer") {
        state.blindPhase = "waiting_answer";
        renderStage();
      }
      showToast("已切换为「盲听自检」模式（无需麦克风）");
    });

    // 声学球与主操作按钮
    dom.acousticOrb.addEventListener("click", () => {
      if (state.blindPhase === "listening") {
        if (state.activeListener) state.activeListener.stop();
      } else if (state.blindPhase === "paused") {
        togglePauseThink();
      } else {
        runBlindSequence();
      }
    });
    dom.acousticOrb.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        dom.acousticOrb.click();
      }
    });

    dom.btnStartBlind.addEventListener("click", () => runBlindSequence());
    dom.btnPauseThink.addEventListener("click", () => togglePauseThink());
    dom.btnStartSpeakNow.addEventListener("click", () => beginMicRecording());
    dom.btnStopListening.addEventListener("click", () => {
      if (state.activeListener) {
        state.activeListener.stop();
      } else if (state.blindPhase === "listening") {
        Speech.stopListening();
        updateMicBars(0);
        state.blindPhase = "waiting_answer";
        renderStage();
        showToast("已结束收音，未收到浏览器语音转写结果，可重试或切换「盲听自检」。", 4000);
      }
    });

    dom.btnSlowReplay.addEventListener("click", () => {
      if (state.practiceMode === "shadow") {
        const item = getCurrentItem();
        if (item) Speech.speak(item.targetSentence, Object.assign({}, state.settings, { rate: 0.75 }));
      } else {
        runBlindSequence(0.75);
      }
    });

    dom.btnPeekText.addEventListener("click", () => {
      state.peekVisible = !state.peekVisible;
      renderStage();
    });

    // 自检模式按钮
    dom.btnSelfReveal.addEventListener("click", () => revealSelfCheckAnswer());
    dom.btnSelfReplayPrompt.addEventListener("click", () => runBlindSequence());
    dom.btnSelfPass.addEventListener("click", () => {
      const item = getCurrentItem();
      if (!item) return;
      state.progress = Storage.recordAttempt(item.id, "self_pass");
      triggerAutoSync();
      showToast("已标记掌握！继续下一题吧 🎉");
      goNextItem();
    });
    dom.btnSelfMissVerb.addEventListener("click", () => {
      const item = getCurrentItem();
      if (!item) return;
      state.progress = Storage.recordAttempt(item.id, "verb_missed");
      triggerAutoSync();
      renderAll();
      showToast("已加入本课「错题强化」清单，稍后再来攻克！");
    });

    // 题目导航
    dom.btnPrevItem.addEventListener("click", () => goPrevItem());
    dom.btnNextItem.addEventListener("click", () => goNextItem());
    dom.btnResultNext.addEventListener("click", () => goNextItem());

    // 核对卡片内操作
    dom.btnPlayAnswerAudio.addEventListener("click", () => {
      const item = getCurrentItem();
      if (item) Speech.speak(item.targetSentence, state.settings, (n) => showToast(n, 3500));
    });
    dom.btnPlayPairCompare.addEventListener("click", async () => {
      const item = getCurrentItem();
      if (!item) return;
      cancelActiveFlow();
      const token = state.flowToken;
      await Speech.speak(item.sourceSentence, state.settings).catch(() => {});
      if (!(await delay(750, token))) return;
      await Speech.speak(item.targetSentence, state.settings).catch(() => {});
    });
    dom.btnRetryCurrent.addEventListener("click", () => {
      if (state.settings.answerMode === "mic") {
        beginMicRecording();
      } else {
        runBlindSequence();
      }
    });

    // 跟读模式操作
    dom.btnShadowPlaySource.addEventListener("click", () => {
      const item = getCurrentItem();
      if (item) Speech.speak(item.sourceSentence, state.settings, (n) => showToast(n, 3500));
    });
    dom.btnShadowPlayTarget.addEventListener("click", () => {
      const item = getCurrentItem();
      if (item) Speech.speak(item.targetSentence, state.settings, (n) => showToast(n, 3500));
    });
    dom.btnShadowPlayPair.addEventListener("click", () => playShadowPair());
    dom.btnShadowPracticeMic.addEventListener("click", () => {
      const course = getCurrentCourse();
      const item = getCurrentItem();
      if (!item) return;
      cancelActiveFlow();
      showToast("请跟读第二句标准答案，说完稍停自动判定...", 3000);
      Speech.startListening(state.settings, {
        onFinal: (text) => {
          const ev = Evaluator.evaluate(text, item, course);
          state.progress = Storage.recordAttempt(item.id, ev.status);
          triggerAutoSync();
          renderAll();
          renderResultCard(ev, false);
        },
        onError: (msg) => showToast(msg, 4000)
      });
    });
    dom.btnBackToBlind.addEventListener("click", () => {
      cancelActiveFlow();
      state.practiceMode = "blind";
      resetItemView();
      renderAll();
      runBlindSequence();
    });

    // 弹窗打开与关闭
    const openCourseCenter = (tab = "list") => {
      state.modalCategoryFilter = "all";
      renderCourseModalList();
      switchCourseModalTab(tab);
      openModal(dom.modalCourses);
    };

    $("btnOpenCourses").addEventListener("click", () => openCourseCenter("list"));
    dom.btnOpenCoursesInline.addEventListener("click", () => openCourseCenter("list"));
    $("btnOpenImportFromSidebar").addEventListener("click", () => openCourseCenter("quick"));

    $("btnOpenSettings").addEventListener("click", () => {
      loadSettingsToModal();
      openModal(dom.modalSettings);
    });
    $("btnOpenGuide").addEventListener("click", () => {
      renderGuideModal();
      openModal(dom.modalGuide);
    });
    dom.btnOpenSync.addEventListener("click", () => {
      renderSyncUI();
      openModal(dom.modalSync);
    });

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeModal($(btn.getAttribute("data-close-modal")));
      });
    });

    [dom.modalCourses, dom.modalSettings, dom.modalGuide, dom.modalSync].forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal(backdrop);
      });
    });

    // 课程中心 Tab 与导入逻辑
    dom.modalCourses.querySelectorAll(".modal-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchCourseModalTab(tab.dataset.courseTab));
    });

    dom.btnLoadSampleCourse.addEventListener("click", () => {
      Storage.addCustomCourse(Object.assign({}, COURSE_TEMPLATE, { isCustom: true }));
      triggerAutoSync();
      loadAllCourses();
      selectCourse(COURSE_TEMPLATE.id, true);
      renderCourseModalList();
      showToast("已载入「17. where / when 示例课程」，可随时切换体验！");
    });

    $("btnFillQuickExample").addEventListener("click", () => {
      dom.quickCourseTitle.value = "17. 形容词块 6 · where / when 拓展";
      dom.quickCourseCategory.value = "adj-clause";
      dom.quickCourseText.value = [
        "This is the town where I grew up | the city | This is the city where I grew up | the town>where I grew up | 童年长大的城市",
        "I still remember the day when we first met | the year | I still remember the year when we first met | the day>when we first met | 初次见面的那一年",
        "That is the cafe where we had lunch | the restaurant | That is the restaurant where we had lunch | the cafe>where we had lunch | 一起吃午饭的餐厅"
      ].join("\n");
      dom.quickImportError.classList.add("hidden");
    });

    $("btnSubmitQuickImport").addEventListener("click", () => {
      dom.quickImportError.classList.add("hidden");
      try {
        const course = parseQuickTextToCourse(
          dom.quickCourseTitle.value,
          dom.quickCourseText.value,
          dom.quickCourseCategory.value
        );
        Storage.addCustomCourse(course);
        triggerAutoSync();
        loadAllCourses();
        selectCourse(course.id, true);
        closeModal(dom.modalCourses);
        showToast(`成功导入新课程「${course.title}」（共 ${course.items.length} 题）！`);
      } catch (err) {
        dom.quickImportError.textContent = err.message;
        dom.quickImportError.classList.remove("hidden");
      }
    });

    $("btnFillJsonTemplate").addEventListener("click", () => {
      dom.jsonCourseInput.value = JSON.stringify(COURSE_TEMPLATE, null, 2);
      dom.jsonImportError.classList.add("hidden");
    });

    $("btnDownloadJsonTemplate").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(COURSE_TEMPLATE, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "course-template.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    dom.jsonFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        dom.jsonCourseInput.value = String(reader.result || "");
        showToast(`已读取文件 ${file.name}，点击「验证并导入课程」即可生效`);
      };
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    });

    $("btnSubmitJsonImport").addEventListener("click", () => {
      dom.jsonImportError.classList.add("hidden");
      try {
        const parsed = JSON.parse(dom.jsonCourseInput.value);
        const course = validateCourseJson(parsed);
        Storage.addCustomCourse(course);
        triggerAutoSync();
        loadAllCourses();
        selectCourse(course.id, true);
        closeModal(dom.modalCourses);
        showToast(`成功导入 JSON 课程「${course.title}」（共 ${course.items.length} 题）！`);
      } catch (err) {
        dom.jsonImportError.textContent = `导入失败：${err.message}`;
        dom.jsonImportError.classList.remove("hidden");
      }
    });

    // 设置面板联动与保存
    dom.settingPauseMs.addEventListener("input", () => {
      dom.pauseMsLabel.textContent = `${(Number(dom.settingPauseMs.value) / 1000).toFixed(1)} 秒`;
    });
    dom.settingTtsProvider.addEventListener("change", syncProviderSubPanels);
    dom.settingSttProvider.addEventListener("change", syncProviderSubPanels);

    $("btnTestSpeech").addEventListener("click", () => {
      const draft = Object.assign({}, state.settings, readSettingsFromModal());
      Speech.speak("My mother eats an egg for breakfast every morning.", draft, (notice) =>
        showToast(notice, 4500)
      ).catch((err) => showToast(err.message));
    });

    $("btnSaveSettings").addEventListener("click", () => {
      state.settings = Storage.saveSettings(readSettingsFromModal());
      triggerAutoSync();
      renderAll();
      closeModal(dom.modalSettings);
      showToast("语音与接口设置已保存");
    });

    $("btnResetProgress").addEventListener("click", () => {
      const course = getCurrentCourse();
      if (!confirm(`确定要清空「${course.title}」的掌握进度和错题标记吗？`)) return;
      state.progress = Storage.resetCourseProgress(course.items.map((i) => i.id));
      triggerAutoSync();
      renderAll();
      closeModal(dom.modalSettings);
      showToast("已重置本课进度");
    });

    // 跨设备云同步与本地备份事件
    dom.btnToggleTokenVisible.addEventListener("click", () => {
      const isHidden = dom.syncTokenInput.type === "password";
      dom.syncTokenInput.type = isHidden ? "text" : "password";
      dom.btnToggleTokenVisible.textContent = isHidden ? "隐藏" : "显示";
    });

    dom.btnConnectSync.addEventListener("click", async () => {
      const token = dom.syncTokenInput.value.trim();
      dom.syncErrorBox.classList.add("hidden");
      if (!token) {
        dom.syncErrorBox.textContent = "请先粘贴你的 GitHub 同步密钥（通常以 ghp_ 开头）";
        dom.syncErrorBox.classList.remove("hidden");
        return;
      }
      dom.btnConnectSync.disabled = true;
      dom.btnConnectSync.textContent = "正在连接并同步...";
      try {
        const res = await CloudSync.syncNow({ token, autoSync: true });
        if (res && res.ok) {
          dom.syncTokenInput.value = "";
          refreshAfterCloudMerge();
          showToast(
            res.mergedFromCloud
              ? "已连接 GitHub 云端并合并最新练习记录！"
              : "已开启 GitHub 云同步并上传当前练习记录！",
            4000
          );
        }
      } catch (err) {
        dom.syncErrorBox.textContent = err.message || "连接失败，请检查密钥或网络";
        dom.syncErrorBox.classList.remove("hidden");
      } finally {
        dom.btnConnectSync.disabled = false;
        dom.btnConnectSync.textContent = "☁️ 开启云同步并立即同步";
      }
    });

    dom.btnSyncNow.addEventListener("click", async () => {
      dom.btnSyncNow.disabled = true;
      dom.btnSyncNow.textContent = "同步中...";
      try {
        const res = await CloudSync.syncNow();
        if (res && res.ok) {
          refreshAfterCloudMerge();
          showToast("云端与本地练习记录已同步完成！");
        }
      } catch (err) {
        showToast(err.message || "同步失败，请稍后重试", 4500);
      } finally {
        dom.btnSyncNow.disabled = false;
        dom.btnSyncNow.textContent = "🔄 立即同步";
      }
    });

    dom.settingAutoSync.addEventListener("change", () => {
      Storage.saveSyncConfig({ autoSync: dom.settingAutoSync.checked });
      showToast(dom.settingAutoSync.checked ? "已开启自动云同步" : "已暂停自动云同步（仍可手动点击同步）");
    });

    dom.btnCopyMobileSyncLink.addEventListener("click", async () => {
      const url = CloudSync.buildMobileShareUrl();
      if (!url) return;
      if (window.location.protocol === "file:") {
        showToast("当前是本地文件打开，请部署到 GitHub Pages 后使用链接，或先点右侧「仅复制密钥」", 5000);
        return;
      }
      await copyTextToClipboard(url, "已复制手机一键同步链接！发到微信点开即可自动同步");
    });

    dom.btnCopyRawToken.addEventListener("click", async () => {
      const cfg = Storage.getSyncConfig();
      if (!cfg.token) return;
      await copyTextToClipboard(cfg.token, "已复制 GitHub 同步密钥，去另一台设备粘贴即可");
    });

    dom.btnDisconnectSync.addEventListener("click", () => {
      if (!confirm("确定要断开当前浏览器的云同步吗？（不会删除你 GitHub 上已保存的云端记录）")) return;
      CloudSync.disconnect();
      renderSyncUI();
      showToast("已断开当前设备的云同步");
    });

    dom.btnExportBackup.addEventListener("click", () => {
      const data = Storage.exportBackupData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `echoscene-backup-${today}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已导出练习记录备份文件");
    });

    dom.backupFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          Storage.mergeBackupData(parsed);
          refreshAfterCloudMerge();
          triggerAutoSync();
          showToast("备份文件已导入并智能合并到当前进度！", 3500);
        } catch (err) {
          showToast(`导入失败：${err.message || "文件格式不正确"}`, 4500);
        }
      };
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    });

    // 键盘快捷键
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape") {
        [dom.modalCourses, dom.modalSettings, dom.modalGuide, dom.modalSync].forEach(closeModal);
        return;
      }

      const anyModalOpen = [dom.modalCourses, dom.modalSettings, dom.modalGuide, dom.modalSync].some(
        (m) => !m.classList.contains("hidden")
      );
      if (anyModalOpen) return;

      if (e.code === "Space") {
        e.preventDefault();
        if (state.practiceMode === "blind") {
          if (state.blindPhase === "listening") {
            if (state.activeListener) state.activeListener.stop();
          } else {
            runBlindSequence();
          }
        } else {
          playShadowPair();
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNextItem();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrevItem();
      }
    });
  }

  function goNextItem() {
    const items = getFilteredItems();
    if (!items.length) return;
    cancelActiveFlow();
    state.currentItemIndex = (state.currentItemIndex + 1) % items.length;
    resetItemView();
    renderAll();
  }

  function goPrevItem() {
    const items = getFilteredItems();
    if (!items.length) return;
    cancelActiveFlow();
    state.currentItemIndex = (state.currentItemIndex - 1 + items.length) % items.length;
    resetItemView();
    renderAll();
  }

  // =========================================================================
  // 初始化启动
  // =========================================================================
  function checkEnvironment() {
    const caps = Speech.getCapabilities();
    if (caps.isFileProtocol) {
      dom.envBannerText.textContent =
        "当前正以本地文件（file://）打开：语音播报和盲听自检均可正常使用；如需使用浏览器麦克风自动语音识别，请双击根目录「启动语音练习工具.bat」通过本地服务访问。";
      dom.envBanner.classList.remove("hidden");
    } else if (!caps.hasBrowserSTT && state.settings.answerMode === "mic") {
      dom.envBannerText.textContent =
        "当前浏览器未开启 Web Speech 语音识别接口（推荐使用 Chrome / Edge），您可直接使用右上角「盲听自检」或在设置中接入 AI Whisper 接口。";
      dom.envBanner.classList.remove("hidden");
    }
  }

  // =========================================================================
  // 跨设备云同步辅助
  // =========================================================================
  async function copyTextToClipboard(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(successMsg, 4000);
    } catch {
      showToast("复制失败，请手动复制", 3500);
    }
  }

  function refreshAfterCloudMerge() {
    state.settings = Storage.getSettings();
    state.progress = Storage.getProgress();
    loadAllCourses();
    if (!state.courses.some((c) => c.id === state.currentCourseId) && state.courses.length) {
      state.currentCourseId = state.courses[0].id;
    }
    renderAll();
    renderSyncUI();
  }

  function triggerAutoSync() {
    if (!CloudSync) return;
    CloudSync.scheduleAutoSync(() => {
      refreshAfterCloudMerge();
    });
  }

  function renderSyncUI(syncInfo) {
    if (!CloudSync) return;
    const cfg = (syncInfo && syncInfo.config) || Storage.getSyncConfig();
    const st = (syncInfo && syncInfo.status) || CloudSync.getState().status || "idle";
    const msg = (syncInfo && syncInfo.message) || CloudSync.getState().message || "";
    const isConnected = Boolean(cfg.token);

    // 顶部按钮状态指示点
    dom.headerSyncDot.className = "sync-status-dot";
    if (st === "syncing") {
      dom.headerSyncDot.classList.add("syncing");
      dom.headerSyncLabel.textContent = "同步中...";
    } else if (st === "error") {
      dom.headerSyncDot.classList.add("error");
      dom.headerSyncLabel.textContent = "同步异常";
    } else if (isConnected) {
      dom.headerSyncDot.classList.add("synced");
      dom.headerSyncLabel.textContent = "已云同步";
    } else {
      dom.headerSyncLabel.textContent = "云同步";
    }

    // 弹窗状态卡
    dom.syncStatusCard.className = "sync-status-card";
    if (st === "syncing") {
      dom.syncStatusCard.classList.add("state-syncing");
      dom.syncStatusIcon.textContent = "🔄";
      dom.syncStatusTitle.textContent = "正在与 GitHub 云端同步...";
      dom.syncStatusDesc.textContent = "正在拉取远端进度并智能合并，请稍候。";
    } else if (st === "error") {
      dom.syncStatusCard.classList.add("state-error");
      dom.syncStatusIcon.textContent = "⚠️";
      dom.syncStatusTitle.textContent = "云同步遇到问题";
      dom.syncStatusDesc.textContent = msg || "请检查网络连接或确认 GitHub 密钥是否有效。";
    } else if (isConnected) {
      dom.syncStatusCard.classList.add("state-synced");
      dom.syncStatusIcon.textContent = "✅";
      dom.syncStatusTitle.textContent = cfg.githubUser
        ? `已连接 GitHub（@${cfg.githubUser}）`
        : "已开启 GitHub 云同步";
      dom.syncStatusDesc.textContent = `上次同步：${CloudSync.formatSyncTime(cfg.lastSyncAt)} · 电脑与手机自动合并进度`;
    } else {
      dom.syncStatusCard.classList.add("state-idle");
      dom.syncStatusIcon.textContent = "☁️";
      dom.syncStatusTitle.textContent = "尚未开启云同步";
      dom.syncStatusDesc.textContent = "目前练习记录仅保存在当前浏览器中，按下方 3 步开启后即可在多台电脑和手机间自动同步。";
    }

    dom.btnSyncNow.classList.toggle("hidden", !isConnected);
    dom.syncSetupSection.classList.toggle("hidden", isConnected);
    dom.syncConnectedSection.classList.toggle("hidden", !isConnected);

    if (isConnected) {
      dom.settingAutoSync.checked = cfg.autoSync !== false;
      dom.syncGistInfo.textContent = cfg.gistId ? `私密云端 ID：${cfg.gistId.slice(0, 10)}...` : "";
    }
  }

  function initCloudSyncOnStartup() {
    if (!CloudSync) return;
    CloudSync.setStatusListener(renderSyncUI);

    // 1. 若是通过手机一键同步链接打开，自动绑定并同步
    const hashToken = CloudSync.consumeTokenFromUrlHash();
    if (hashToken) {
      CloudSync.syncNow({ token: hashToken, autoSync: true })
        .then((res) => {
          if (res && res.ok) {
            refreshAfterCloudMerge();
            showToast("已通过快捷链接自动绑定 GitHub 并同步全部练习记录！", 4500);
          }
        })
        .catch((err) => {
          showToast(`自动绑定失败：${err.message}`, 5000);
        });
      return;
    }

    // 2. 若已绑定且开启自动同步，启动时静默拉取合并
    const cfg = Storage.getSyncConfig();
    if (cfg.token && cfg.autoSync) {
      CloudSync.syncNow({ silent: true })
        .then((res) => {
          if (res && res.ok) {
            refreshAfterCloudMerge();
          }
        })
        .catch(() => {
          // 启动静默同步失败不打断用户
        });
    }
  }

  function init() {
    loadAllCourses();
    bindEvents();
    checkEnvironment();
    renderAll();
    initCloudSyncOnStartup();

    if (typeof window.speechSynthesis !== "undefined") {
      window.speechSynthesis.onvoiceschanged = () => {
        populateVoiceSelect();
      };
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
