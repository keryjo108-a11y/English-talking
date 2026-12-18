/**
 * cloudSync.js
 * 基于 GitHub 私密 Gist 的纯前端免费跨设备云同步模块
 * - 只需一个勾选了 gist 权限的 GitHub Token，自动查找/创建私密 Gist
 * - 双向智能合并：拉取远端 -> 合并进度/打卡/自定义课程 -> 推送最新快照
 * - 支持生成手机一键配置链接（通过 URL Hash 传递，打开后自动擦除地址栏）
 */

window.EchoCloudSync = (function () {
  const Storage = window.EchoStorage;
  const API_BASE = "https://api.github.com";
  const GIST_FILENAME = "echoscene-sync.json";
  const GIST_DESCRIPTION = "EchoScene 听景 · 英语练习记录云同步（自动维护，请勿删除）";
  const TOKEN_CREATE_URL = "https://github.com/settings/tokens/new?scopes=gist&description=EchoScene-Sync";
  const HASH_PREFIX = "#echoscene_sync=";

  let statusListener = null;
  let autoSyncTimer = null;
  let isSyncing = false;
  let currentState = {
    status: "idle", // "idle" | "syncing" | "synced" | "error"
    message: ""
  };

  function notifyStatus(status, message) {
    currentState = { status, message: message || "" };
    if (typeof statusListener === "function") {
      try {
        statusListener(Object.assign({}, currentState, { config: Storage.getSyncConfig() }));
      } catch (e) {
        // 忽略 UI 回调异常
      }
    }
  }

  function setStatusListener(fn) {
    statusListener = fn;
    const cfg = Storage.getSyncConfig();
    if (cfg.token) {
      notifyStatus(cfg.lastSyncAt ? "synced" : "idle", "");
    } else {
      notifyStatus("idle", "");
    }
  }

  async function githubRequest(path, token, options = {}) {
    const cleanToken = String(token || "").trim();
    if (!cleanToken) {
      throw new Error("请先填入 GitHub 同步密钥（Token）");
    }

    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method: options.method || "GET",
        headers: Object.assign(
          {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${cleanToken}`,
            "X-GitHub-Api-Version": "2022-11-28"
          },
          options.body ? { "Content-Type": "application/json" } : {},
          options.headers || {}
        ),
        body: options.body ? JSON.stringify(options.body) : undefined
      });
    } catch (err) {
      throw new Error("无法连接 GitHub（请检查网络是否能访问 github.com）");
    }

    if (res.status === 401) {
      throw new Error("密钥无效或已过期，请重新生成并粘贴 GitHub Token");
    }
    if (res.status === 403) {
      throw new Error("密钥权限不足：生成 Token 时请确认勾选了「gist」权限");
    }
    if (res.status === 404) {
      const notFoundErr = new Error("未找到云端同步记录");
      notFoundErr.status = 404;
      throw notFoundErr;
    }
    if (!res.ok) {
      let detail = "";
      try {
        const errJson = await res.json();
        detail = errJson && errJson.message ? `：${errJson.message}` : "";
      } catch {}
      throw new Error(`GitHub 同步失败（HTTP ${res.status}${detail}）`);
    }

    return res.json();
  }

  async function fetchCurrentUser(token) {
    const user = await githubRequest("/user", token);
    return (user && user.login) || "";
  }

  async function findExistingGist(token) {
    const list = await githubRequest("/gists?per_page=100", token);
    if (!Array.isArray(list)) return null;
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      if (g && g.files && g.files[GIST_FILENAME]) {
        return g.id;
      }
    }
    return null;
  }

  async function createSyncGist(token, payload) {
    const created = await githubRequest("/gists", token, {
      method: "POST",
      body: {
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload, null, 2)
          }
        }
      }
    });
    return created && created.id ? created.id : "";
  }

  async function readSyncGist(token, gistId) {
    const gist = await githubRequest(`/gists/${gistId}`, token);
    const file = gist && gist.files && gist.files[GIST_FILENAME];
    if (!file) return null;

    let rawContent = file.content;
    if (file.truncated && file.raw_url) {
      const rawRes = await fetch(file.raw_url);
      rawContent = await rawRes.text();
    }
    if (!rawContent) return null;
    try {
      return JSON.parse(rawContent);
    } catch {
      return null;
    }
  }

  async function updateSyncGist(token, gistId, payload) {
    await githubRequest(`/gists/${gistId}`, token, {
      method: "PATCH",
      body: {
        description: GIST_DESCRIPTION,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload, null, 2)
          }
        }
      }
    });
  }

  /**
   * 执行一次完整的双向同步：验证/定位 Gist -> 拉取远端并智能合并 -> 上传合并结果
   */
  async function syncNow(options = {}) {
    if (isSyncing) {
      return { skipped: true };
    }
    const cfg = Storage.getSyncConfig();
    const token = String(options.token || cfg.token || "").trim();
    if (!token) {
      throw new Error("尚未配置 GitHub 同步密钥");
    }

    isSyncing = true;
    notifyStatus("syncing", "正在同步云端记录...");

    try {
      let githubUser = cfg.githubUser || "";
      if (!githubUser || options.token) {
        githubUser = await fetchCurrentUser(token);
      }

      let gistId = options.token && options.token !== cfg.token ? "" : cfg.gistId;
      let remotePayload = null;

      if (gistId) {
        try {
          remotePayload = await readSyncGist(token, gistId);
        } catch (err) {
          if (err && err.status === 404) {
            // 原 Gist 可能已被手动删除，尝试重新查找或新建
            gistId = "";
          } else {
            throw err;
          }
        }
      }

      if (!gistId) {
        const foundId = await findExistingGist(token);
        if (foundId) {
          gistId = foundId;
          remotePayload = await readSyncGist(token, gistId);
        }
      }

      let finalPayload;
      if (remotePayload) {
        finalPayload = Storage.mergeBackupData(remotePayload);
      } else {
        finalPayload = Storage.exportBackupData();
      }

      if (gistId) {
        await updateSyncGist(token, gistId, finalPayload);
      } else {
        gistId = await createSyncGist(token, finalPayload);
      }

      const nextConfig = Storage.saveSyncConfig({
        token,
        gistId,
        githubUser,
        autoSync: typeof options.autoSync === "boolean" ? options.autoSync : cfg.autoSync,
        lastSyncAt: Date.now()
      });

      notifyStatus("synced", "已同步");
      return {
        ok: true,
        config: nextConfig,
        payload: finalPayload,
        mergedFromCloud: Boolean(remotePayload)
      };
    } catch (err) {
      notifyStatus("error", err.message || "同步失败");
      throw err;
    } finally {
      isSyncing = false;
    }
  }

  /**
   * 延迟静默自动同步（防抖 3.5 秒，避免连续答题触发过多请求）
   */
  function scheduleAutoSync(onSyncedCallback) {
    const cfg = Storage.getSyncConfig();
    if (!cfg.token || !cfg.autoSync) return;

    if (autoSyncTimer) {
      clearTimeout(autoSyncTimer);
    }
    autoSyncTimer = setTimeout(() => {
      autoSyncTimer = null;
      syncNow({ silent: true })
        .then((res) => {
          if (res && res.ok && typeof onSyncedCallback === "function") {
            onSyncedCallback(res);
          }
        })
        .catch(() => {
          // 自动同步失败时仅更新状态徽章，不弹窗打断练习
        });
    }, 3500);
  }

  /**
   * 构造手机端一键导入链接（利用 URL Hash，不会被发送到服务器）
   */
  function buildMobileShareUrl() {
    const cfg = Storage.getSyncConfig();
    if (!cfg.token) return "";
    const base = window.location.href.split("#")[0];
    return `${base}${HASH_PREFIX}${encodeURIComponent(cfg.token)}`;
  }

  /**
   * 检查地址栏是否携带手机一键同步 Hash，若有则自动提取并立即清除地址栏
   */
  function consumeTokenFromUrlHash() {
    const hash = window.location.hash || "";
    if (!hash.startsWith(HASH_PREFIX)) return "";
    const token = decodeURIComponent(hash.slice(HASH_PREFIX.length)).trim();
    try {
      const cleanUrl = window.location.href.split("#")[0];
      window.history.replaceState(null, "", cleanUrl);
    } catch {
      window.location.hash = "";
    }
    return token;
  }

  function disconnect() {
    if (autoSyncTimer) {
      clearTimeout(autoSyncTimer);
      autoSyncTimer = null;
    }
    Storage.clearSyncConfig();
    notifyStatus("idle", "");
  }

  function formatSyncTime(ts) {
    if (!ts) return "尚未同步";
    const diffSec = Math.floor((Date.now() - ts) / 1000);
    if (diffSec < 15) return "刚刚";
    if (diffSec < 60) return `${diffSec} 秒前`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  return {
    TOKEN_CREATE_URL,
    setStatusListener,
    syncNow,
    scheduleAutoSync,
    buildMobileShareUrl,
    consumeTokenFromUrlHash,
    disconnect,
    formatSyncTime,
    getState: () => Object.assign({}, currentState)
  };
})();
