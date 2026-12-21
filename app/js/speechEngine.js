/**
 * speechEngine.js
 * 双引擎语音抽象层：
 * - TTS：默认浏览器原生 Web Speech API，同时预留 OpenAI 兼容 / Edge-TTS 本地代理接口（带内存缓存与自动回退）
 * - STT：默认浏览器原生 SpeechRecognition，同时预留 OpenAI Whisper 录音转写接口
 * - AudioMeter：Web Audio API 实时麦克风音量采集，驱动盲听声纹动效
 */

window.EchoSpeech = (function () {
  let activeAudio = null;
  let activeUtterance = null;
  let activeRecognition = null;
  let activeMediaRecorder = null;
  let activeStream = null;
  let audioCtx = null;
  let analyser = null;
  let meterRaf = null;
  let speakSeq = 0;

  // 内存音频缓存（减少外部 AI TTS 重复计费与延迟）
  const audioCache = new Map();

  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function getCapabilities() {
    const hasTTS = typeof window.speechSynthesis !== "undefined";
    const hasBrowserSTT = Boolean(getSpeechRecognitionCtor());
    const hasMediaRecorder =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
      typeof window.MediaRecorder !== "undefined";
    const isFileProtocol = window.location.protocol === "file:";
    return {
      hasTTS,
      hasBrowserSTT,
      hasMediaRecorder,
      isFileProtocol
    };
  }

  /**
   * 获取可用的英文浏览器音色，并按自然度优先排序
   */
  function getEnglishVoices() {
    if (typeof window.speechSynthesis === "undefined") return [];
    const all = window.speechSynthesis.getVoices() || [];
    const english = all.filter((v) => /^en([-_]|$)/i.test(v.lang));
    const scoreVoice = (v) => {
      const name = (v.name || "").toLowerCase();
      let s = 0;
      if (name.includes("natural")) s += 40;
      if (name.includes("aria") || name.includes("jenny") || name.includes("guy")) s += 35;
      if (name.includes("google us english")) s += 30;
      if (name.includes("google uk english")) s += 25;
      if (name.includes("samantha") || name.includes("alex")) s += 25;
      if (name.includes("zira") || name.includes("david")) s += 15;
      if (/en[-_]us/i.test(v.lang)) s += 10;
      return s;
    };
    return english.sort((a, b) => scoreVoice(b) - scoreVoice(a));
  }

  function pickVoice(voiceName) {
    const voices = getEnglishVoices();
    if (!voices.length) return null;
    if (voiceName) {
      const exact = voices.find((v) => v.name === voiceName);
      if (exact) return exact;
    }
    return voices[0];
  }

  function stopSpeaking() {
    speakSeq += 1;
    if (typeof window.speechSynthesis !== "undefined") {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    activeUtterance = null;
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {}
      activeAudio = null;
    }
  }

  function speakWithBrowser(text, settings, currentSeq) {
    return new Promise((resolve, reject) => {
      if (typeof window.speechSynthesis === "undefined") {
        reject(new Error("当前浏览器不支持语音合成（Web Speech API）。"));
        return;
      }
      try {
        window.speechSynthesis.cancel();
      } catch {}

      const utter = new SpeechSynthesisUtterance(text);
      const voice = pickVoice(settings.voiceName);
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
      } else {
        utter.lang = "en-US";
      }
      utter.rate = Math.min(1.5, Math.max(0.5, Number(settings.rate) || 0.92));
      utter.pitch = 1.0;
      utter.volume = 1.0;

      let settled = false;
      const done = (ok, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimer);
        if (activeUtterance === utter) activeUtterance = null;
        if (ok) resolve({ provider: "browser", cancelled: currentSeq !== speakSeq });
        else reject(err);
      };

      // 防止某些浏览器环境下 onend 丢失导致流程挂死
      const estimatedMs = Math.max(4500, Math.round((text.length * 140) / utter.rate) + 3500);
      const safetyTimer = setTimeout(() => {
        done(true);
      }, estimatedMs);

      utter.onend = () => done(true);
      utter.onerror = (ev) => {
        if (ev && (ev.error === "interrupted" || ev.error === "canceled")) {
          done(true);
        } else {
          done(false, new Error(`浏览器朗读失败：${ev ? ev.error : "unknown"}`));
        }
      };

      activeUtterance = utter;
      window.speechSynthesis.speak(utter);
    });
  }

  async function fetchRemoteTtsBlobUrl(text, settings) {
    const isEdge = settings.ttsProvider === "edge-tts-proxy";
    const endpoint = isEdge
      ? (settings.edgeTtsEndpoint || "").trim()
      : `${(settings.aiBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "")}/audio/speech`;

    if (!endpoint) {
      throw new Error("未配置 AI 语音接口地址");
    }
    if (!isEdge && !(settings.aiApiKey || "").trim()) {
      throw new Error("未填写 API Key，已自动回退到浏览器原生语音");
    }

    const model = isEdge ? "tts-1" : settings.aiTtsModel || "tts-1";
    const voice = isEdge ? settings.edgeTtsVoice || "en-US-AriaNeural" : settings.aiTtsVoice || "alloy";
    const speed = Math.min(1.5, Math.max(0.5, Number(settings.rate) || 0.92));
    const cacheKey = `${settings.ttsProvider}|${endpoint}|${model}|${voice}|${speed}|${text}`;

    if (audioCache.has(cacheKey)) {
      return audioCache.get(cacheKey);
    }

    const headers = { "Content-Type": "application/json" };
    if (settings.aiApiKey && settings.aiApiKey.trim()) {
      headers["Authorization"] = `Bearer ${settings.aiApiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        input: text,
        voice,
        speed,
        response_format: "mp3"
      })
    });

    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      throw new Error(`语音接口返回 ${res.status}: ${msg.slice(0, 120)}`);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    audioCache.set(cacheKey, url);
    return url;
  }

  function lookupPresetAudioUrl(text) {
    const manifest = window.EchoAudioManifest;
    if (!manifest || !manifest.map) return "";
    const key = String(text || "").trim();
    const fname = manifest.map[key];
    if (!fname) return "";
    return `${manifest.basePath || "audio/sonia/"}${fname}`;
  }

  function playAudioUrl(url, currentSeq, rate) {
    return new Promise((resolve, reject) => {
      if (currentSeq !== speakSeq) {
        resolve({ cancelled: true });
        return;
      }
      const audio = new Audio(url);
      const playbackRate = Math.min(1.5, Math.max(0.5, Number(rate) || 1.0));
      audio.playbackRate = playbackRate;
      if ("preservesPitch" in audio) audio.preservesPitch = true;
      if ("mozPreservesPitch" in audio) audio.mozPreservesPitch = true;
      if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = true;
      activeAudio = audio;
      audio.onended = () => {
        if (activeAudio === audio) activeAudio = null;
        resolve({ cancelled: currentSeq !== speakSeq });
      };
      audio.onerror = () => {
        if (activeAudio === audio) activeAudio = null;
        reject(new Error("音频播放失败"));
      };
      audio.play().catch((err) => {
        if (activeAudio === audio) activeAudio = null;
        reject(err);
      });
    });
  }

  /**
   * 统一朗读入口：优先使用内置高清英式女声（全设备一致），也支持浏览器原生或外部 AI TTS，失败自动优雅降级
   */
  async function speak(text, settings, onFallbackNotice) {
    stopSpeaking();
    const currentSeq = speakSeq;
    const provider = settings.ttsProvider || "preset-mp3";

    if (provider === "preset-mp3") {
      const presetUrl = lookupPresetAudioUrl(text);
      if (presetUrl) {
        try {
          const result = await playAudioUrl(presetUrl, currentSeq, settings.rate || 0.92);
          return Object.assign({ provider: "preset-mp3" }, result);
        } catch (err) {
          // 离线/加载失败时静默回退浏览器原生语音，不中断练习
          return speakWithBrowser(text, settings, currentSeq);
        }
      }
      // 自定义扩展课程未预生成 MP3 时无缝回退浏览器原生语音
      return speakWithBrowser(text, settings, currentSeq);
    }

    if (provider === "openai-compatible" || provider === "edge-tts-proxy") {
      try {
        const url = await fetchRemoteTtsBlobUrl(text, settings);
        if (currentSeq !== speakSeq) return { cancelled: true, provider };
        const result = await playAudioUrl(url, currentSeq, 1.0);
        return Object.assign({ provider }, result);
      } catch (err) {
        if (typeof onFallbackNotice === "function") {
          onFallbackNotice(`AI 语音调用失败（${err.message}），已临时切换为浏览器原生语音。`);
        }
        return speakWithBrowser(text, settings, currentSeq);
      }
    }

    return speakWithBrowser(text, settings, currentSeq);
  }

  /**
   * 启动实时麦克风音量采集（用于视觉声纹跳动）
   */
  async function startAudioMeter(onLevel) {
    stopAudioMeter();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeStream = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!analyser) return;
          analyser.getByteTimeDomainData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const v = (dataArray[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / dataArray.length);
          const level = Math.min(1, rms * 4.5);
          if (typeof onLevel === "function") onLevel(level);
          meterRaf = requestAnimationFrame(tick);
        };
        tick();
      }
      return stream;
    } catch {
      return null;
    }
  }

  function stopAudioMeter() {
    if (meterRaf) {
      cancelAnimationFrame(meterRaf);
      meterRaf = null;
    }
    analyser = null;
    if (audioCtx) {
      try {
        audioCtx.close();
      } catch {}
      audioCtx = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
  }

  function stopListening() {
    if (activeRecognition) {
      try {
        activeRecognition.stop();
      } catch {}
      activeRecognition = null;
    }
    if (activeMediaRecorder && activeMediaRecorder.state !== "inactive") {
      try {
        activeMediaRecorder.stop();
      } catch {}
    }
    stopAudioMeter();
  }

  /**
   * 统一口语收音入口：
   * - browser：Web Speech Recognition 实时流式识别
   * - openai-compatible：MediaRecorder 录音 + Whisper 转写
   */
  async function startListening(settings, callbacks) {
    const { onInterim, onFinal, onError, onLevel, onStateChange } = callbacks || {};
    stopListening();

    const useWhisper =
      settings.sttProvider === "openai-compatible" && Boolean((settings.aiApiKey || "").trim());

    if (useWhisper) {
      return startWhisperListening(settings, { onFinal, onError, onLevel, onStateChange });
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      const msg =
        "当前浏览器不支持内置语音识别（推荐使用 Edge / Chrome 并通过本地服务打开），您可切换至「盲听自检模式」。";
      if (onError) onError(msg);
      return { stop: () => {} };
    }

    // 尽量同时开启音量计让声纹更灵动（不阻塞识别）
    startAudioMeter(onLevel).catch(() => {});

    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 3;

    let finalTranscript = "";
    let latestInterim = "";
    let manualStop = false;
    let silenceTimer = null;

    const resetSilenceTimer = () => {
      clearTimeout(silenceTimer);
      // 说话停顿 2.2 秒后自动结束提交，提升免动手流畅度
      silenceTimer = setTimeout(() => {
        if (finalTranscript.trim() || latestInterim.trim()) {
          manualStop = true;
          try {
            recognition.stop();
          } catch {}
        }
      }, 2200);
    };

    recognition.onstart = () => {
      if (onStateChange) onStateChange("listening");
    };

    recognition.onresult = (event) => {
      let interim = "";
      let finals = "";
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finals += res[0].transcript + " ";
        } else {
          interim += res[0].transcript;
        }
      }
      finalTranscript = finals.trim();
      latestInterim = interim.trim();
      const combined = [finalTranscript, latestInterim].filter(Boolean).join(" ").trim();
      if (onInterim) onInterim(combined);
      if (combined) resetSilenceTimer();
    };

    recognition.onerror = (event) => {
      clearTimeout(silenceTimer);
      stopAudioMeter();
      activeRecognition = null;
      const code = event ? event.error : "unknown";
      if (code === "aborted" && manualStop) return;
      let friendly = `语音识别异常（${code}）`;
      if (code === "not-allowed" || code === "service-not-allowed") {
        friendly =
          window.location.protocol === "file:"
            ? "直接双击打开文件时浏览器可能会拦截麦克风，请运行「启动语音练习工具.bat」通过本地服务访问，或使用盲听自检模式。"
            : "麦克风权限被拒绝，请在浏览器地址栏允许麦克风权限。";
      } else if (code === "no-speech") {
        friendly = "未检测到声音，请靠近麦克风重试，或点击重听再说一次。";
      } else if (code === "network") {
        friendly = "浏览器语音识别服务连接失败（网络受限时可切换为「盲听自检模式」或配置 AI Whisper 接口）。";
      }
      if (onError) onError(friendly, code);
    };

    recognition.onend = () => {
      clearTimeout(silenceTimer);
      stopAudioMeter();
      activeRecognition = null;
      const output = [finalTranscript, latestInterim].filter(Boolean).join(" ").trim();
      if (onStateChange) onStateChange("idle");
      if (output) {
        if (onFinal) onFinal(output);
      } else if (manualStop) {
        if (onError) onError("未识别到语音内容，请再试一次。", "empty");
      }
    };

    activeRecognition = recognition;
    try {
      recognition.start();
    } catch (err) {
      stopAudioMeter();
      activeRecognition = null;
      if (onError) onError(`无法启动麦克风：${err.message}`);
    }

    return {
      stop: () => {
        manualStop = true;
        clearTimeout(silenceTimer);
        try {
          recognition.stop();
        } catch {}
      }
    };
  }

  async function startWhisperListening(settings, { onFinal, onError, onLevel, onStateChange }) {
    const stream = await startAudioMeter(onLevel);
    if (!stream) {
      if (onError) onError("无法访问麦克风，请检查系统与浏览器麦克风权限。");
      return { stop: () => {} };
    }

    const chunks = [];
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    activeMediaRecorder = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = async () => {
      stopAudioMeter();
      activeMediaRecorder = null;
      if (!chunks.length) {
        if (onError) onError("未录制到有效音频。");
        return;
      }
      if (onStateChange) onStateChange("transcribing");
      try {
        const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
        const form = new FormData();
        form.append("file", blob, "speech.webm");
        form.append("model", settings.aiSttModel || "whisper-1");
        form.append("language", "en");

        const endpoint = `${(settings.aiBaseUrl || "https://api.openai.com/v1").replace(
          /\/+$/,
          ""
        )}/audio/transcriptions`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${settings.aiApiKey.trim()}` },
          body: form
        });
        if (!res.ok) {
          throw new Error(`Whisper 接口错误 ${res.status}`);
        }
        const data = await res.json();
        if (onStateChange) onStateChange("idle");
        if (onFinal) onFinal((data.text || "").trim());
      } catch (err) {
        if (onStateChange) onStateChange("idle");
        if (onError) onError(`AI 语音转写失败：${err.message}`);
      }
    };

    recorder.start();
    if (onStateChange) onStateChange("listening");

    return {
      stop: () => {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      }
    };
  }

  return {
    getCapabilities,
    getEnglishVoices,
    speak,
    stopSpeaking,
    startListening,
    stopListening
  };
})();
