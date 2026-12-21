/**
 * storage.js
 * 本地持久化层：管理用户设置、打卡统计、掌握进度、错题本与自定义课程
 */

window.EchoStorage = (function () {
  const KEYS = {
    SETTINGS: "echoscene_settings_v1",
    PROGRESS: "echoscene_progress_v1",
    CUSTOM_COURSES: "echoscene_custom_courses_v1",
    CHECKIN: "echoscene_checkin_v1",
    SYNC: "echoscene_sync_v1"
  };

  const DEFAULT_SYNC_CONFIG = {
    token: "",
    gistId: "",
    autoSync: true,
    lastSyncAt: 0,
    githubUser: ""
  };

  // 跨设备同步时仅同步学习偏好，不同步设备专属音色和敏感 API Key
  const SYNCABLE_SETTING_KEYS = [
    "rate",
    "lastCourseId",
    "pauseBetweenMs",
    "showSceneHint",
    "autoStartMic",
    "answerMode"
  ];

  const DEFAULT_SETTINGS = {
    rate: 0.92,                     // 默认略微清晰从容的语速，支持 0.7 - 1.2
    lastCourseId: "course-01-third-person", // 记住上次练习的课程
    voiceName: "",                  // 浏览器原生英文音色名称
    pauseBetweenMs: 1100,           // 第一句与第二句主语之间的停顿毫秒
    showSceneHint: true,            // 盲听时是否显示极简画面感意象（非英文文本）
    autoStartMic: true,             // 听完三单主语后是否自动开始收音（若选择麦克风模式）
    answerMode: "mic",              // "mic" (麦克风自动判定) | "self" (纯盲听自检)
    // 双引擎语音配置（默认内置英式高清女声 Sonia，全设备统一音色 + 预留 AI 语音接口）
    ttsProvider: "preset-mp3",      // "preset-mp3" | "browser" | "openai-compatible" | "edge-tts-proxy"
    sttProvider: "browser",         // "browser" | "openai-compatible"
    presetAudioMigrated: true,
    aiBaseUrl: "https://api.openai.com/v1",
    aiApiKey: "",
    aiTtsModel: "tts-1",
    aiTtsVoice: "alloy",
    aiSttModel: "whisper-1",
    edgeTtsEndpoint: "http://localhost:5050/v1/audio/speech",
    edgeTtsVoice: "en-US-AriaNeural"
  };

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function getSettings() {
    const saved = safeParse(localStorage.getItem(KEYS.SETTINGS), {});
    const merged = Object.assign({}, DEFAULT_SETTINGS, saved);
    // 老版本升级到内置 Sonia 高清音色时，若原本使用的是默认浏览器语音，自动切换一次
    if (!saved.presetAudioMigrated && saved.ttsProvider === "browser") {
      merged.ttsProvider = "preset-mp3";
      merged.presetAudioMigrated = true;
      localStorage.setItem(KEYS.SETTINGS, JSON.stringify(merged));
    }
    return merged;
  }

  function saveSettings(partial) {
    const merged = Object.assign({}, getSettings(), partial);
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(merged));
    return merged;
  }

  /**
   * 题目进度结构：
   * {
   *   [itemId]: {
   *     attempts: number,
   *     correct: number,
   *     verbMissedCount: number,  // 漏掉三单 -s/-es 变形次数
   *     mastered: boolean,
   *     lastStatus: "perfect" | "verb_missed" | "retry" | "self_pass",
   *     updatedAt: number
   *   }
   * }
   */
  function getProgress() {
    return safeParse(localStorage.getItem(KEYS.PROGRESS), {});
  }

  function recordAttempt(itemId, status) {
    const progress = getProgress();
    const prev = progress[itemId] || {
      attempts: 0,
      correct: 0,
      verbMissedCount: 0,
      mastered: false,
      lastStatus: "",
      updatedAt: 0
    };
    prev.attempts += 1;
    if (status === "perfect" || status === "self_pass") {
      prev.correct += 1;
      prev.mastered = true;
    } else if (status === "verb_missed") {
      prev.verbMissedCount += 1;
      prev.mastered = false;
    } else {
      prev.mastered = false;
    }
    prev.lastStatus = status;
    prev.updatedAt = Date.now();
    progress[itemId] = prev;
    localStorage.setItem(KEYS.PROGRESS, JSON.stringify(progress));

    // 同时记录今日打卡次数
    incrementTodayCheckin(status === "perfect" || status === "self_pass");
    return progress;
  }

  function getTodayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getCheckinData() {
    return safeParse(localStorage.getItem(KEYS.CHECKIN), {
      days: {} // { "2026-12-15": { practiced: number, passed: number } }
    });
  }

  function incrementTodayCheckin(isPassed) {
    const data = getCheckinData();
    const today = getTodayKey();
    if (!data.days[today]) {
      data.days[today] = { practiced: 0, passed: 0 };
    }
    data.days[today].practiced += 1;
    if (isPassed) data.days[today].passed += 1;
    localStorage.setItem(KEYS.CHECKIN, JSON.stringify(data));
    return data;
  }

  function getCheckinSummary() {
    const data = getCheckinData();
    const today = getTodayKey();
    const todayStats = data.days[today] || { practiced: 0, passed: 0 };
    const activeDates = Object.keys(data.days)
      .filter((k) => data.days[k] && data.days[k].practiced > 0)
      .sort();

    // 计算连续打卡天数
    let streak = 0;
    const cursor = new Date();
    while (true) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, "0");
      const day = String(cursor.getDate()).padStart(2, "0");
      const key = `${y}-${m}-${day}`;
      if (data.days[key] && data.days[key].practiced > 0) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    return {
      todayPracticed: todayStats.practiced,
      todayPassed: todayStats.passed,
      totalDays: activeDates.length,
      streak
    };
  }

  function getCustomCourses() {
    const list = safeParse(localStorage.getItem(KEYS.CUSTOM_COURSES), []);
    return Array.isArray(list) ? list : [];
  }

  function addCustomCourse(course) {
    const list = getCustomCourses();
    const filtered = list.filter((c) => c.id !== course.id);
    filtered.push(course);
    localStorage.setItem(KEYS.CUSTOM_COURSES, JSON.stringify(filtered));
    return filtered;
  }

  function removeCustomCourse(courseId) {
    const list = getCustomCourses().filter((c) => c.id !== courseId);
    localStorage.setItem(KEYS.CUSTOM_COURSES, JSON.stringify(list));
    return list;
  }

  function resetCourseProgress(itemIds) {
    const progress = getProgress();
    itemIds.forEach((id) => {
      delete progress[id];
    });
    localStorage.setItem(KEYS.PROGRESS, JSON.stringify(progress));
    return progress;
  }

  function getSyncConfig() {
    const saved = safeParse(localStorage.getItem(KEYS.SYNC), {});
    return Object.assign({}, DEFAULT_SYNC_CONFIG, saved);
  }

  function saveSyncConfig(partial) {
    const merged = Object.assign({}, getSyncConfig(), partial);
    localStorage.setItem(KEYS.SYNC, JSON.stringify(merged));
    return merged;
  }

  function clearSyncConfig() {
    localStorage.removeItem(KEYS.SYNC);
    return Object.assign({}, DEFAULT_SYNC_CONFIG);
  }

  /**
   * 导出用于云同步或本地备份的数据快照（自动剔除 API Key 等敏感信息）
   */
  function exportBackupData() {
    const fullSettings = getSettings();
    const safeSettings = {};
    SYNCABLE_SETTING_KEYS.forEach((k) => {
      if (typeof fullSettings[k] !== "undefined") {
        safeSettings[k] = fullSettings[k];
      }
    });
    return {
      version: 1,
      app: "EchoScene",
      updatedAt: Date.now(),
      progress: getProgress(),
      checkin: getCheckinData(),
      customCourses: getCustomCourses(),
      settings: safeSettings
    };
  }

  /**
   * 将远端/备份数据与本地数据智能合并，避免多端练习互相覆盖
   */
  function mergeBackupData(remote) {
    if (!remote || typeof remote !== "object") {
      throw new Error("备份数据格式无效");
    }

    // 1. 合并做题进度（按题号取最新状态，累计次数取较大值）
    const localProgress = getProgress();
    const remoteProgress = remote.progress && typeof remote.progress === "object" ? remote.progress : {};
    const mergedProgress = Object.assign({}, localProgress);

    Object.keys(remoteProgress).forEach((itemId) => {
      const r = remoteProgress[itemId];
      if (!r || typeof r !== "object") return;
      const l = mergedProgress[itemId];
      if (!l) {
        mergedProgress[itemId] = Object.assign({}, r);
        return;
      }
      const rTime = Number(r.updatedAt) || 0;
      const lTime = Number(l.updatedAt) || 0;
      const newer = rTime >= lTime ? r : l;
      mergedProgress[itemId] = {
        attempts: Math.max(Number(l.attempts) || 0, Number(r.attempts) || 0),
        correct: Math.max(Number(l.correct) || 0, Number(r.correct) || 0),
        verbMissedCount: Math.max(Number(l.verbMissedCount) || 0, Number(r.verbMissedCount) || 0),
        mastered: Boolean(newer.mastered),
        lastStatus: newer.lastStatus || l.lastStatus || r.lastStatus || "",
        updatedAt: Math.max(lTime, rTime)
      };
    });
    localStorage.setItem(KEYS.PROGRESS, JSON.stringify(mergedProgress));

    // 2. 合并每日打卡（按日期取较大值）
    const localCheckin = getCheckinData();
    const remoteDays = remote.checkin && remote.checkin.days && typeof remote.checkin.days === "object"
      ? remote.checkin.days
      : {};
    const mergedDays = Object.assign({}, localCheckin.days || {});

    Object.keys(remoteDays).forEach((dateKey) => {
      const rd = remoteDays[dateKey];
      if (!rd || typeof rd !== "object") return;
      const ld = mergedDays[dateKey];
      if (!ld) {
        mergedDays[dateKey] = {
          practiced: Number(rd.practiced) || 0,
          passed: Number(rd.passed) || 0
        };
      } else {
        mergedDays[dateKey] = {
          practiced: Math.max(Number(ld.practiced) || 0, Number(rd.practiced) || 0),
          passed: Math.max(Number(ld.passed) || 0, Number(rd.passed) || 0)
        };
      }
    });
    const mergedCheckin = { days: mergedDays };
    localStorage.setItem(KEYS.CHECKIN, JSON.stringify(mergedCheckin));

    // 3. 合并自定义课程（按 id 去重）
    const localCourses = getCustomCourses();
    const remoteCourses = Array.isArray(remote.customCourses) ? remote.customCourses : [];
    const courseMap = new Map();
    localCourses.forEach((c) => {
      if (c && c.id) courseMap.set(c.id, c);
    });
    remoteCourses.forEach((c) => {
      if (c && c.id && !courseMap.has(c.id)) {
        courseMap.set(c.id, c);
      }
    });
    const mergedCourses = Array.from(courseMap.values());
    localStorage.setItem(KEYS.CUSTOM_COURSES, JSON.stringify(mergedCourses));

    // 4. 合并非敏感学习偏好
    if (remote.settings && typeof remote.settings === "object") {
      const partialSettings = {};
      SYNCABLE_SETTING_KEYS.forEach((k) => {
        if (typeof remote.settings[k] !== "undefined") {
          partialSettings[k] = remote.settings[k];
        }
      });
      if (Object.keys(partialSettings).length > 0) {
        saveSettings(partialSettings);
      }
    }

    return exportBackupData();
  }

  return {
    DEFAULT_SETTINGS,
    getSettings,
    saveSettings,
    getProgress,
    recordAttempt,
    getCheckinSummary,
    getCustomCourses,
    addCustomCourse,
    removeCustomCourse,
    resetCourseProgress,
    getSyncConfig,
    saveSyncConfig,
    clearSyncConfig,
    exportBackupData,
    mergeBackupData
  };
})();
