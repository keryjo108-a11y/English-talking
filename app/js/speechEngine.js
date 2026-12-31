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
  let lastCancelAt = 0;
  const utterancePool = new Set();

  // 内存音频缓存（减少外部 AI TTS 重复计费与延迟）
  const audioCache = new Map();

  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function isMobileBrowser() {
    if (typeof navigator === "undefined") return false;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  }

  function getCapabilities() {
    const hasTTS = typeof window.speechSynthesis !== "undefined";
    const hasBrowserSTT = Boolean(getSpeechRecognitionCtor());
    const hasMediaRecorder =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
      typeof window.MediaRecorder !== "undefined";
    const isFileProtocol = window.location.protocol === "file:";
    const isSecure = typeof window.isSecureContext === "boolean" ? window.isSecureContext : !isFileProtocol;
    return {
      hasTTS,
      hasBrowserSTT,
      hasMediaRecorder,
      isFileProtocol,
      isSecure,
      isMobile: isMobileBrowser()
    };
  }

  /**
   * 获取可用的英文浏览器音色：优先本地离线稳定音色（避免国内网络下云端音色静音卡死）
   */
  function getEnglishVoices() {
    if (typeof window.speechSynthesis === "undefined") return [];
    const all = window.speechSynthesis.getVoices() || [];
    const english = all.filter((v) => /^en([-_]|$)/i.test(v.lang));
    const scoreVoice = (v) => {
      const name = (v.name || "").toLowerCase();
      let s = 0;
      if (v.localService) s += 100;
      if (name.includes("samantha") || name.includes("alex")) s += 35;
      if (name.includes("zira") || name.includes("aria") || name.includes("jenny")) s += 28;
      if (name.includes("david") || name.includes("mark") || name.includes("guy")) s += 24;
      if (name.includes("natural") && !name.includes("online")) s += 20;
      if (name.includes("google us english")) s += 18;
      if (name.includes("google uk english")) s += 14;
      if (/en[-_]us/i.test(v.lang)) s += 10;
      return s;
    };
    return english.sort((a, b) => scoreVoice(b) - scoreVoice(a));
  }

  function waitForVoicesReady(timeoutMs = 450) {
    if (typeof window.speechSynthesis === "undefined") return Promise.resolve([]);
    const existing = getEnglishVoices();
    if (existing.length > 0) return Promise.resolve(existing);
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(getEnglishVoices());
      };
      const timer = setTimeout(finish, timeoutMs);
      try {
        window.speechSynthesis.addEventListener("voiceschanged", finish, { once: true });
      } catch {}
    });
  }

  function pickVoice(voiceName, preferLocalOnly = false) {
    const voices = getEnglishVoices();
    if (!voices.length) return null;
    if (preferLocalOnly) {
      const localVoice = voices.find((v) => v.localService);
      return localVoice || voices[0];
    }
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
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending || synth.paused) {
          synth.cancel();
          lastCancelAt = Date.now();
        }
      } catch {}
    }
    activeUtterance = null;
    utterancePool.clear();
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {}
      activeAudio = null;
    }
  }

  async function speakWithBrowser(text, settings, currentSeq, forceLocal = false) {
    if (typeof window.speechSynthesis === "undefined") {
      throw new Error("当前浏览器不支持语音合成（Web Speech API）。");
    }
    await waitForVoicesReady(450);
    if (currentSeq !== speakSeq) {
      return { provider: "browser", cancelled: true };
    }
    const elapsedSinceCancel = Date.now() - lastCancelAt;
    if (elapsedSinceCancel < 70) {
      await new Promise((r) => setTimeout(r, 70 - elapsedSinceCancel));
      if (currentSeq !== speakSeq) {
        return { provider: "browser", cancelled: true };
      }
    }

    return new Promise((resolve, reject) => {
      const synth = window.speechSynthesis;
      const utter = new SpeechSynthesisUtterance(text);
      const voice = pickVoice(settings.voiceName, forceLocal);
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
      let started = false;

      const cleanup = () => {
        clearTimeout(safetyTimer);
        clearTimeout(startWatchdog);
        utterancePool.delete(utter);
        if (activeUtterance === utter) activeUtterance = null;
      };

      const done = (ok, err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (ok) resolve({ provider: "browser", cancelled: currentSeq !== speakSeq });
        else reject(err);
      };

      const startWatchdog = setTimeout(() => {
        if (settled || started || currentSeq !== speakSeq) return;
        if (!forceLocal && voice && !voice.localService) {
          settled = true;
          cleanup();
          try {
            synth.cancel();
            lastCancelAt = Date.now();
          } catch {}
          speakWithBrowser(text, settings, currentSeq, true).then(resolve, reject);
        } else {
          try {
            if (synth.paused) synth.resume();
          } catch {}
        }
      }, 1600);

      const estimatedMs = Math.max(4500, Math.round((text.length * 140) / utter.rate) + 3500);
      const safetyTimer = setTimeout(() => {
        done(true);
      }, estimatedMs);

      utter.onstart = () => {
        started = true;
        clearTimeout(startWatchdog);
      };
      utter.onend = () => done(true);
      utter.onerror = (ev) => {
        const errCode = ev ? ev.error : "unknown";
        if (errCode === "interrupted" || errCode === "canceled") {
          done(true);
        } else if (!forceLocal && voice && !voice.localService) {
          settled = true;
          cleanup();
          try {
            synth.cancel();
            lastCancelAt = Date.now();
          } catch {}
          speakWithBrowser(text, settings, currentSeq, true).then(resolve, reject);
        } else {
          done(false, new Error(`浏览器朗读失败：${errCode}`));
        }
      };

      activeUtterance = utter;
      utterancePool.add(utter);
      try {
        if (synth.paused) synth.resume();
      } catch {}
      synth.speak(utter);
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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true
        }
      });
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
        "当前浏览器不支持内置语音识别（推荐使用 Chrome / Edge），您可切换至「盲听自检模式」。";
      if (onError) onError(msg, "unsupported");
      return { stop: () => {} };
    }

    if (typeof window.isSecureContext === "boolean" && !window.isSecureContext) {
      const msg =
        "当前不是安全连接（HTTPS / localhost），手机浏览器会强制拦截麦克风。请通过 HTTPS 网址打开，或切换至「盲听自检模式」。";
      if (onError) onError(msg, "insecure-context");
      return { stop: () => {} };
    }

    const mobile = isMobileBrowser();
    // 手机端麦克风硬件独占，避免 getUserMedia 音量计抢占 SpeechRecognition 导致授权/采集失败
    if (!mobile) {
      startAudioMeter(onLevel).catch(() => {});
    }

    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = !mobile;
    recognition.maxAlternatives = 3;

    let finalTranscript = "";
    let latestInterim = "";
    let manualStop = false;
    let finished = false;
    let silenceTimer = null;
    let stopFallbackTimer = null;

    const finalize = (forceErrorMsg) => {
      if (finished) return;
      finished = true;
      clearTimeout(silenceTimer);
      clearTimeout(stopFallbackTimer);
      stopAudioMeter();
      if (activeRecognition === recognition) activeRecognition = null;
      const output = [finalTranscript, latestInterim].filter(Boolean).join(" ").trim();
      if (onStateChange) onStateChange("idle");
      if (output) {
        if (onFinal) onFinal(output);
      } else if (onError) {
        onError(
          forceErrorMsg ||
            (mobile
              ? "未识别到语音内容（部分手机自带浏览器不支持网页语音识别，建议切换右上角「👂 盲听自检」直接核对答案）。"
              : "未识别到语音内容，请再试一次。"),
          "empty"
        );
      }
    };

    const resetSilenceTimer = () => {
      clearTimeout(silenceTimer);
      // 说话停顿 2.2 秒后自动结束提交，提升免动手流畅度
      silenceTimer = setTimeout(() => {
        if (finalTranscript.trim() || latestInterim.trim()) {
          manualStop = true;
          try {
            recognition.stop();
          } catch {}
          stopFallbackTimer = setTimeout(() => finalize(), 650);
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
      if (finished) return;
      const code = event ? event.error : "unknown";
      if (code === "aborted" && manualStop) {
        finalize();
        return;
      }
      finished = true;
      clearTimeout(silenceTimer);
      clearTimeout(stopFallbackTimer);
      stopAudioMeter();
      if (activeRecognition === recognition) activeRecognition = null;
      if (onStateChange) onStateChange("idle");
      let friendly = `语音识别异常（${code}）`;
      if (code === "not-allowed") {
        if (window.location.protocol === "file:") {
          friendly =
            "直接双击打开文件时浏览器可能会拦截麦克风，请运行「启动语音练习工具.bat」通过本地服务访问，或使用盲听自检模式。";
        } else if (mobile) {
          friendly =
            "手机端麦克风调用被拦截：请确认①手机系统设置已授予浏览器麦克风权限，②点击「直接开口复述」按钮手动触发开麦。";
        } else {
          friendly = "麦克风权限被拒绝，请在浏览器地址栏允许麦克风权限。";
        }
      } else if (code === "service-not-allowed") {
        friendly = mobile
          ? "当前手机浏览器语音识别服务未开启或受限，建议直接切换「👂 盲听自检」或配置 AI Whisper 接口。"
          : "浏览器语音识别服务被禁止，请切换「盲听自检模式」或配置 AI Whisper 接口。";
      } else if (code === "audio-capture") {
        friendly = "未能采集到麦克风音频（可能被其他应用占用或系统未授予浏览器麦克风权限）。";
      } else if (code === "no-speech") {
        friendly = "未检测到声音，请靠近麦克风重试，或点击重听再说一次。";
      } else if (code === "network") {
        friendly = "浏览器语音识别服务连接失败（国内手机直连 Google 语音服务常受限，建议切换「👂 盲听自检」或在设置中配置 AI Whisper 接口）。";
      }
      if (onError) onError(friendly, code);
    };

    recognition.onend = () => {
      finalize();
    };

    activeRecognition = recognition;
    try {
      recognition.start();
    } catch (err) {
      finished = true;
      stopAudioMeter();
      activeRecognition = null;
      if (onError) onError(`无法启动麦克风：${err.message}`);
    }

    return {
      stop: () => {
        manualStop = true;
        clearTimeout(silenceTimer);
        if (finished) return;
        try {
          recognition.stop();
        } catch {}
        // 关键兜底：部分手机自带浏览器调用 stop() 后永远不触发 onend，600ms 后强制结束并核对或友好提示
        clearTimeout(stopFallbackTimer);
        stopFallbackTimer = setTimeout(() => {
          if (finished) return;
          try {
            recognition.abort();
          } catch {}
          finalize(
            "当前手机自带浏览器未返回语音识别文本。建议点击右上角「👂 盲听自检」直接核对答案，或在设置中配置 AI Whisper 接口。"
          );
        }, 600);
      }
    };
  }

  /**
   * 将任意浏览器录制的音频 Blob 解码并重采样为标准 16kHz 单声道 WAV：
   * 彻底修复 Android Chrome MediaRecorder 录制 webm 缺失/错乱时间戳导致 Groq 误判为数千秒（413 ASPD 超限）的问题
   */
  async function convertBlobToWav16k(blob) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    const arrayBuf = await blob.arrayBuffer();
    const decodeCtx = new AudioCtx();
    let audioBuffer;
    try {
      audioBuffer = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    } finally {
      try {
        await decodeCtx.close();
      } catch {}
    }
    if (!audioBuffer || !audioBuffer.length) return null;

    const targetRate = 16000;
    const srcRate = audioBuffer.sampleRate;
    const srcData = audioBuffer.getChannelData(0);
    const outLength = Math.max(1, Math.round((srcData.length * targetRate) / srcRate));
    const samples = new Float32Array(outLength);

    if (srcRate === targetRate) {
      samples.set(srcData);
    } else {
      const ratio = srcRate / targetRate;
      for (let i = 0; i < outLength; i++) {
        const idx = i * ratio;
        const i0 = Math.floor(idx);
        const i1 = Math.min(srcData.length - 1, i0 + 1);
        const frac = idx - i0;
        samples[i] = srcData[i0] * (1 - frac) + srcData[i1] * frac;
      }
    }

    const dataSize = samples.length * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);         // PCM chunk size
    view.setUint16(20, 1, true);          // PCM format
    view.setUint16(22, 1, true);          // mono
    view.setUint32(24, targetRate, true); // sampleRate
    view.setUint32(28, targetRate * 2, true); // byteRate
    view.setUint16(32, 2, true);          // blockAlign
    view.setUint16(34, 16, true);         // bitsPerSample
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  async function startWhisperListening(settings, { onFinal, onError, onLevel, onStateChange }) {
    const stream = await startAudioMeter(onLevel);
    if (!stream) {
      if (onError) onError("无法访问麦克风，请检查系统与浏览器麦克风权限。");
      return { stop: () => {} };
    }

    const chunks = [];
    const candidateMimes = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus"
    ];
    const mimeType =
      typeof MediaRecorder.isTypeSupported === "function"
        ? candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) || ""
        : "";
    const recorderOptions = mimeType
      ? { mimeType, audioBitsPerSecond: 32000 }
      : { audioBitsPerSecond: 32000 };
    let recorder;
    try {
      recorder = new MediaRecorder(stream, recorderOptions);
    } catch {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    }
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
        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const rawBlob = new Blob(chunks, { type: actualMime });
        let uploadBlob = rawBlob;
        let filename = actualMime.includes("mp4") ? "speech.m4a" : actualMime.includes("ogg") ? "speech.ogg" : "speech.webm";
        try {
          const wavBlob = await convertBlobToWav16k(rawBlob);
          if (wavBlob && wavBlob.size > 44) {
            uploadBlob = wavBlob;
            filename = "speech.wav";
          }
        } catch {
          // 若极少数环境解码失败则回退原始录音格式
        }
        const form = new FormData();
        form.append("file", uploadBlob, filename);
        form.append("model", settings.aiSttModel || "whisper-large-v3-turbo");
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
          const errText = await res.text().catch(() => "");
          throw new Error(`Whisper 接口错误 ${res.status}${errText ? `: ${errText.slice(0, 260)}` : ""}`);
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
