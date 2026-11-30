(function () {
  "use strict";

  if (window.__WJX_CONTENT_LOADED__) return;
  window.__WJX_CONTENT_LOADED__ = true;

  const isTopFrame = window === window.top;
  const Matcher = window.WJXSmartMatcher;

  let currentState = {
    matched: false,
    exhausted: false,
    tabId: null,
    matchedRule: null,
    binding: null,
    profile: null,
    profileIndex: 0,
    profiles: [],
    settings: null,
    lastScan: null,
    lastFillReport: null,
    countdown: null,
    scheduledHold: false,
    scheduledTargetAt: null,
    shouldAutoSubmit: false,
    autoSubmitDelayMs: null,
    autoSubmitJitterMs: 0,
    submitStatus: null
  };

  let pillHost = null;
  let pillShadow = null;
  let pillCollapsed = false;
  let pillHiddenForPage = false;
  let pillPickerOpen = false;
  let pillLayoutSig = "";
  let mutationObserver = null;
  let mutationDebounceTimer = null;
  let countdownTickTimer = null;
  let countdownReloadTriggered = false;
  let countdownRetryCount = 0;
  let countdownWatchdogTimer = null;
  let clickedCoverStart = false;
  let hasSubmittedThisLoad = false;
  let autoSubmitInFlight = false;
  let postSubmitPollTimer = null;
  let pendingSubmitTimer = null;
  let pendingSubmitTickTimer = null;
  let pendingSubmitTargetAt = null;
  let lastCheckedUrl = location.href;

  function formatLogTs() {
    const d = new Date();
    const pad = (n, w) => String(n).padStart(w || 2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  }

  function wjxLog(level, msg, data) {
    if (currentState.settings && currentState.settings.debugLogging === false) return;
    const prefix = `%c[WJX助手 ${formatLogTs()}]`;
    const color = level === "error"
      ? "color:#ef4444;font-weight:700"
      : (level === "warn" ? "color:#d97706;font-weight:700" : "color:#4f46e5;font-weight:700");
    const fn = level === "error" ? console.error : (level === "warn" ? console.warn : console.log);
    if (data !== undefined) {
      fn(prefix, color, msg, data);
    } else {
      fn(prefix, color, msg);
    }
    let detailStr = "";
    if (data !== undefined) {
      try {
        detailStr = typeof data === "string" ? data : JSON.stringify(data);
      } catch (_e) {
        detailStr = String(data);
      }
    }
    try {
      chrome.runtime.sendMessage({
        type: "APPEND_DEBUG_LOG",
        scope: "页面",
        level,
        msg,
        detail: detailStr
      }).catch(() => {});
    } catch (_e) {}
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function serializeDetections(scanResult) {
    if (!scanResult) return { candidatesCount: 0, detections: [] };
    return {
      candidatesCount: scanResult.candidatesCount || 0,
      detections: (scanResult.detections || []).map((d) => ({
        fieldType: d.fieldType,
        fieldLabel: d.fieldLabel,
        labelText: d.labelText,
        selectorHint: d.selectorHint,
        score: d.score,
        currentValue: d.el && d.el.isContentEditable ? (d.el.textContent || "").trim() : ((d.el && d.el.value) || "")
      }))
    };
  }

  function reportSubmitStatus(status, message, extra) {
    currentState.submitStatus = {
      status,
      message: message || "",
      updatedAt: Date.now(),
      ...(extra || {})
    };
    const logLvl = (status === "captcha_required" || status === "missing_required" || status === "validation_error" || status === "no_submit_button") ? "warn" : "info";
    wjxLog(logLvl, `提交状态变更 [${status}]：${message || ""}`, extra);
    try {
      chrome.runtime.sendMessage({
        type: "REPORT_SUBMIT_STATUS",
        url: location.href,
        submitReport: currentState.submitStatus
      }).catch(() => {});
    } catch (_e) {}
    if (isTopFrame) renderFloatingPill();
    return currentState.submitStatus;
  }

  function clearPendingSubmitTimers() {
    if (pendingSubmitTimer) {
      clearTimeout(pendingSubmitTimer);
      pendingSubmitTimer = null;
    }
    if (pendingSubmitTickTimer) {
      clearInterval(pendingSubmitTickTimer);
      pendingSubmitTickTimer = null;
    }
    pendingSubmitTargetAt = null;
  }

  function cancelPendingAutoSubmit() {
    clearPendingSubmitTimers();
    autoSubmitInFlight = false;
    currentState.shouldAutoSubmit = false;
    try {
      chrome.runtime.sendMessage({ type: "CONSUME_AUTO_SUBMIT" }).catch(() => {});
    } catch (_e) {}
    return reportSubmitStatus("cancelled", "已取消延时提交");
  }

  function waitForSubmitControl(timeoutMs) {
    return new Promise((resolve) => {
      const start = Date.now();
      function check() {
        const el = Matcher.findSubmitControl(document);
        if (el) return resolve(el);
        if (Date.now() - start >= timeoutMs) return resolve(null);
        setTimeout(check, 100);
      }
      check();
    });
  }

  async function executeSubmitClickNow() {
    clearPendingSubmitTimers();
    autoSubmitInFlight = true;
    try {
      const settings = currentState.settings || {};
      const requireAll = settings.requireAllRequiredFilled !== false;
      if (requireAll) {
        const reqCheck = Matcher.checkUnfilledRequiredFields(document);
        if (!reqCheck.ok) {
          return reportSubmitStatus(
            "missing_required",
            "存在未填必填项：" + reqCheck.missingLabels.slice(0, 3).join("、")
          );
        }
      }

      const preCaptcha = Matcher.detectBlockingCaptcha(document);
      if (preCaptcha.blocked) {
        return reportSubmitStatus("captcha_required", preCaptcha.reason);
      }

      reportSubmitStatus("submitting", "正在自动提交...");
      const submitBtn = await waitForSubmitControl(2600);
      if (!submitBtn) {
        return reportSubmitStatus("no_submit_button", "未检测到可见的提交按钮");
      }

      if (settings.autoCheckPrivacyBox !== false) {
        Matcher.ensurePrivacyAgreementChecked(document);
      }

      hasSubmittedThisLoad = true;
      currentState.shouldAutoSubmit = false;
      try {
        chrome.runtime.sendMessage({ type: "CONSUME_AUTO_SUBMIT" }).catch(() => {});
      } catch (_e) {}

      if (settings.simulateHumanClick !== false && typeof Matcher.simulateHumanClick === "function") {
        wjxLog("info", "开始模拟人工点击提交按钮", { id: submitBtn.id || "", text: (submitBtn.textContent || submitBtn.value || "").trim() });
        const clickInfo = await Matcher.simulateHumanClick(submitBtn, document);
        wjxLog("info", "模拟人工点击已派发完整事件链", clickInfo);
      } else {
        wjxLog("info", "直接点击提交按钮", { id: submitBtn.id || "" });
        try {
          submitBtn.scrollIntoView({ behavior: "instant", block: "center" });
        } catch (_e) {}
        submitBtn.click();
      }
      reportSubmitStatus("clicked", "已点击提交，正在检测提交结果...");
      startPostSubmitMonitor();

      return currentState.submitStatus;
    } finally {
      autoSubmitInFlight = false;
    }
  }

  async function tryAutoSubmit(fillReport, options) {
    if (!isTopFrame) return null;
    const opts = options || {};
    const manualTrigger = Boolean(opts.manual);
    const immediate = Boolean(opts.immediate);

    if (!manualTrigger && !immediate && (hasSubmittedThisLoad || autoSubmitInFlight || pendingSubmitTimer)) {
      return currentState.submitStatus;
    }

    if (!manualTrigger && !immediate && (!fillReport || (fillReport.filledCount || 0) === 0)) {
      return reportSubmitStatus("skipped_no_fields", "未填充到有效字段，已跳过自动提交");
    }

    const settings = currentState.settings || {};
    const requireAll = settings.requireAllRequiredFilled !== false;
    if (requireAll) {
      const reqCheck = Matcher.checkUnfilledRequiredFields(document);
      if (!reqCheck.ok) {
        clearPendingSubmitTimers();
        return reportSubmitStatus(
          "missing_required",
          "存在未填必填项：" + reqCheck.missingLabels.slice(0, 3).join("、")
        );
      }
    }

    const preCaptcha = Matcher.detectBlockingCaptcha(document);
    if (preCaptcha.blocked) {
      clearPendingSubmitTimers();
      return reportSubmitStatus("captcha_required", preCaptcha.reason);
    }

    let baseDelayMs = 0;
    let jitterMs = 0;
    if (!immediate) {
      if (opts.delayMs !== undefined && opts.delayMs !== null) {
        baseDelayMs = Math.max(0, Number(opts.delayMs) || 0);
      } else if (currentState.autoSubmitDelayMs !== null && currentState.autoSubmitDelayMs !== undefined) {
        baseDelayMs = Math.max(0, Number(currentState.autoSubmitDelayMs) || 0);
      } else {
        baseDelayMs = Math.max(0, Number(settings.autoSubmitDelayMs) || 0);
      }

      if (opts.jitterMs !== undefined && opts.jitterMs !== null) {
        jitterMs = Math.max(0, Number(opts.jitterMs) || 0);
      } else if (currentState.autoSubmitJitterMs) {
        jitterMs = Math.max(0, Number(currentState.autoSubmitJitterMs) || 0);
      } else {
        jitterMs = Math.max(0, Number(settings.autoSubmitJitterMs) || 0);
      }
    }

    const totalDelayMs = baseDelayMs + (jitterMs > 0 ? Math.floor(Math.random() * jitterMs) : 0);

    if (totalDelayMs <= 80) {
      return await executeSubmitClickNow();
    }

    clearPendingSubmitTimers();
    pendingSubmitTargetAt = Date.now() + totalDelayMs;
    const secStr = (totalDelayMs / 1000).toFixed(1);
    reportSubmitStatus("delay_waiting", `将在 ${secStr} 秒后自动提交`, { submitAt: pendingSubmitTargetAt });

    pendingSubmitTickTimer = setInterval(() => {
      if (!pendingSubmitTargetAt) {
        clearPendingSubmitTimers();
        return;
      }
      renderFloatingPill();
    }, 200);

    pendingSubmitTimer = setTimeout(() => {
      executeSubmitClickNow();
    }, totalDelayMs);

    return currentState.submitStatus;
  }

  function stopPostSubmitMonitor() {
    if (postSubmitPollTimer) {
      clearInterval(postSubmitPollTimer);
      postSubmitPollTimer = null;
    }
  }

  function startPostSubmitMonitor() {
    stopPostSubmitMonitor();
    const startedAt = Date.now();
    postSubmitPollTimer = setInterval(() => {
      const post = Matcher.detectPostSubmitState(document);
      if (post.state === "submitted") {
        stopPostSubmitMonitor();
        reportSubmitStatus("submitted", post.message);
        return;
      }
      if (post.state === "captcha_required") {
        if (!currentState.submitStatus || currentState.submitStatus.status !== "captcha_required") {
          reportSubmitStatus("captcha_required", post.message);
        }
        // Keep watching until user finishes verification & WJX submits
        return;
      }
      if (post.state === "validation_error") {
        stopPostSubmitMonitor();
        reportSubmitStatus("validation_error", post.message);
        return;
      }
      // If captcha had appeared and is now dismissed by user, keep waiting briefly for WJX to redirect
      if (Date.now() - startedAt >= 9000) {
        stopPostSubmitMonitor();
        if (currentState.submitStatus && currentState.submitStatus.status === "clicked") {
          reportSubmitStatus("clicked", "已触发提交，请核对页面结果");
        }
      }
    }, 250);
  }

  function runScan() {
    const customKeywords = currentState.settings && currentState.settings.customKeywords;
    const scanResult = Matcher.scanFields(document, customKeywords);
    currentState.lastScan = scanResult;
    return scanResult;
  }

  function runFill(profile, options) {
    if (!profile) return null;
    const opts = options || {};
    const scanResult = runScan();
    const fillReport = Matcher.fillMatchedFields(scanResult, profile, {
      doc: document,
      overwrite: Boolean(opts.overwrite || (currentState.settings && currentState.settings.overwriteFilledFields)),
      force: Boolean(opts.force),
      triggerBlurValidation: currentState.settings ? currentState.settings.triggerBlurValidation !== false : true
    });
    wjxLog("info", `智能识别扫描完成：候选 ${scanResult.candidatesCount} 框，识别 ${scanResult.detections.length} 项，已填 ${fillReport.filledCount} 项`,
      fillReport.results.map((r) => `${r.fieldLabel}(${r.selectorHint})=${r.status}`)
    );
    currentState.lastFillReport = {
      ...fillReport,
      detectedCount: scanResult.detections.length,
      candidatesCount: scanResult.candidatesCount,
      detections: serializeDetections(scanResult).detections,
      updatedAt: Date.now()
    };

    try {
      chrome.runtime.sendMessage({
        type: "REPORT_FILL_STATUS",
        url: location.href,
        fillReport: currentState.lastFillReport
      }).catch(() => {});
    } catch (_e) {}

    if (isTopFrame) renderFloatingPill();

    const wantSubmit = Boolean(opts.autoSubmit || currentState.shouldAutoSubmit);
    if (isTopFrame && wantSubmit && fillReport.filledCount > 0 && !hasSubmittedThisLoad) {
      tryAutoSubmit(currentState.lastFillReport, {
        manual: false,
        delayMs: opts.autoSubmitDelayMs,
        jitterMs: opts.autoSubmitJitterMs
      });
    }

    return currentState.lastFillReport;
  }

  function highlightFieldByType(fieldType) {
    const scan = currentState.lastScan || runScan();
    const match = scan && scan.matched && scan.matched[fieldType];
    if (!match || !match.el) return false;
    const el = match.el;
    try {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_e) {
      el.scrollIntoView();
    }
    const prevOutline = el.style.outline;
    const prevShadow = el.style.boxShadow;
    const prevTransition = el.style.transition;
    el.style.transition = "box-shadow 0.2s ease, outline 0.2s ease";
    el.style.outline = "2px solid #4F46E5";
    el.style.boxShadow = "0 0 0 5px rgba(79, 70, 229, 0.25)";
    setTimeout(() => {
      el.style.outline = prevOutline;
      el.style.boxShadow = prevShadow;
      el.style.transition = prevTransition;
    }, 1600);
    return true;
  }

  function stopCountdownWatcher() {
    if (countdownTickTimer) {
      clearInterval(countdownTickTimer);
      countdownTickTimer = null;
    }
  }

  function triggerCountdownEnter(forceManual) {
    if (!forceManual && countdownReloadTriggered) return;
    if (!forceManual && currentState.countdown && currentState.countdown.paused) return;
    if (!forceManual && currentState.settings && currentState.settings.autoEnterCountdown === false) return;
    if (!forceManual && countdownRetryCount >= 12) return;

    countdownReloadTriggered = true;
    if (!forceManual) countdownRetryCount++;
    const bufferMs = forceManual ? 0 : Math.max(0, Number(currentState.settings && currentState.settings.countdownBufferMs) || 0);
    wjxLog("info", `准备触发倒计时进入刷新（第 ${countdownRetryCount} 次，缓冲 ${bufferMs}ms）`, { forceManual: Boolean(forceManual) });

    setTimeout(() => {
      if (!forceManual && currentState.countdown && currentState.countdown.paused) {
        countdownReloadTriggered = false;
        return;
      }

      chrome.runtime.sendMessage({
        type: "REQUEST_COUNTDOWN_RELOAD",
        forceManual: Boolean(forceManual)
      }).then((res) => {
        if (res && res.deduped && !forceManual) {
          // Do NOT stall forever if background deduped a recent reload; retry cleanly right after cooldown
          const waitAgain = Math.max(300, Number(res.retryAfterMs) || 600);
          wjxLog("warn", `后台去重冷却中，将在 ${waitAgain}ms 后自动重试进入`);
          setTimeout(() => {
            countdownReloadTriggered = false;
            triggerCountdownEnter(false);
          }, waitAgain);
          return;
        }
        if (!res || (!res.ok && res.reason !== "PAUSED" && res.reason !== "AUTO_ENTER_DISABLED")) {
          const live = Matcher.detectCountdownState(document);
          if (live.enterButton) {
            try { live.enterButton.click(); } catch (_e) {}
          }
          window.location.replace(window.location.href.split("#")[0]);
        }
      }).catch(() => {
        window.location.replace(window.location.href.split("#")[0]);
      });

      // Self-healing watchdog: if 2.2s later the document still hasn't reloaded, force enter directly
      if (countdownWatchdogTimer) clearTimeout(countdownWatchdogTimer);
      countdownWatchdogTimer = setTimeout(() => {
        if (!forceManual && currentState.countdown && currentState.countdown.paused) return;
        const stillCd = Matcher.detectCountdownState(document);
        if (stillCd.active && (stillCd.readyToEnter || stillCd.leftSeconds === 0)) {
          wjxLog("warn", "2.2s 看门狗检测到页面仍停留在倒计时/立即开始页，执行强制刷新进入");
          countdownReloadTriggered = false;
          window.location.replace(window.location.href.split("#")[0]);
        }
      }, 2200);
    }, bufferMs);
  }

  function checkAndSyncCountdown() {
    if (!isTopFrame) return false;
    const cd = Matcher.detectCountdownState(document);
    if (!cd.active) {
      if (currentState.countdown && currentState.countdown.active) {
        currentState.countdown = null;
        stopCountdownWatcher();
        renderFloatingPill();
      }
      return false;
    }

    const prevTargetAt = currentState.countdown && currentState.countdown.targetAt;
    const computedTargetAt = cd.leftSeconds !== null
      ? Date.now() + cd.leftSeconds * 1000
      : (prevTargetAt || Date.now());

    const targetAt = prevTargetAt && Math.abs(prevTargetAt - computedTargetAt) < 2500
      ? prevTargetAt
      : computedTargetAt;

    wjxLog("info", `检测到页面倒计时：剩余 ${cd.leftSeconds}s，立即开始按钮=${cd.readyToEnter}`, { targetTimeText: cd.targetTimeText });
    currentState.countdown = {
      active: true,
      targetAt,
      leftSeconds: cd.leftSeconds,
      readyToEnter: cd.readyToEnter,
      message: cd.message,
      targetTimeText: cd.targetTimeText,
      paused: currentState.countdown ? Boolean(currentState.countdown.paused) : false
    };
    countdownReloadTriggered = false;

    chrome.runtime.sendMessage({
      type: "REPORT_COUNTDOWN",
      url: location.href,
      targetAt,
      leftSeconds: cd.leftSeconds,
      targetTimeText: cd.targetTimeText,
      message: cd.message,
      paused: currentState.countdown.paused
    }).then((res) => {
      if (res && res.countdown && currentState.countdown) {
        currentState.countdown.paused = Boolean(res.countdown.paused);
        renderFloatingPill();
      }
    }).catch(() => {});

    stopCountdownWatcher();
    countdownTickTimer = setInterval(() => {
      if (!currentState.countdown || !currentState.countdown.active) {
        stopCountdownWatcher();
        return;
      }
      const liveCd = Matcher.detectCountdownState(document);
      if (liveCd.readyToEnter || Date.now() >= currentState.countdown.targetAt) {
        if (!currentState.countdown.paused && (!currentState.settings || currentState.settings.autoEnterCountdown !== false)) {
          stopCountdownWatcher();
          triggerCountdownEnter(false);
        }
      }
      renderFloatingPill();
    }, 500);

    if (cd.readyToEnter || (cd.leftSeconds !== null && cd.leftSeconds <= 0)) {
      triggerCountdownEnter(false);
    }

    renderFloatingPill();
    return true;
  }

  function startDynamicObserver() {
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    if (!currentState.settings || currentState.settings.observeDynamicDom === false) return;
    if (!document.body) return;

    mutationObserver = new MutationObserver((mutations) => {
      let hasRelevantNodes = false;
      let hasCountdownMutation = false;

      for (const m of mutations) {
        if (pillHost && (m.target === pillHost || pillHost.contains(m.target))) continue;
        if (m.target && m.target.id && (m.target.id === "countdownHtml" || m.target.id === "divTip" || m.target.id === "divstarttime" || m.target.id === "divWorkError")) {
          hasCountdownMutation = true;
        }
        if (m.type === "childList" && m.addedNodes && m.addedNodes.length > 0) {
          for (const node of m.addedNodes) {
            if (node.nodeType === 1) {
              if (pillHost && (node === pillHost || pillHost.contains(node))) continue;
              if (node.matches && (node.matches("a, button, #divStartTimeTip, #divstarttime, #countdownHtml") || (node.querySelector && node.querySelector("#divstarttime, #countdownHtml, a[onclick*='refreshWin']"))) && node.closest && node.closest("#divWorkError, #countdownHtml, #divstarttime, #divTip, #classicsCoverContent")) {
                hasCountdownMutation = true;
              }
              if (
                node.matches &&
                (node.matches("input, textarea, [contenteditable='true'], .field, .div_question") ||
                  (node.querySelector && node.querySelector("input, textarea, [contenteditable='true']")))
              ) {
                hasRelevantNodes = true;
              }
            }
          }
        }
      }

      if (isTopFrame && currentState.binding) {
        const cap = Matcher.detectBlockingCaptcha(document);
        if (cap.blocked && (!currentState.submitStatus || currentState.submitStatus.status !== "captcha_required")) {
          reportSubmitStatus("captcha_required", cap.reason);
        }
      }

      if (hasCountdownMutation) {
        if (!currentState.countdown || !currentState.countdown.active) {
          checkAndSyncCountdown();
        } else {
          const liveCd = Matcher.detectCountdownState(document);
          if (liveCd.readyToEnter) {
            triggerCountdownEnter(false);
          }
        }
      }

      if (!hasRelevantNodes || !currentState.profile || !currentState.settings || !currentState.settings.autoFillOnLoad) return;

      clearTimeout(mutationDebounceTimer);
      mutationDebounceTimer = setTimeout(() => {
        if (currentState.profile) {
          runFill(currentState.profile, { force: false });
        }
      }, 220);
    });

    mutationObserver.observe(document.body, { childList: true, subtree: true });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function removeFloatingPill() {
    if (pillHost && pillHost.parentNode) {
      pillHost.parentNode.removeChild(pillHost);
    }
    pillHost = null;
    pillShadow = null;
    pillLayoutSig = "";
  }

  function ensureFloatingPillHost() {
    if (!isTopFrame) return null;
    if (pillHost && document.documentElement.contains(pillHost)) return pillShadow;
    pillHost = document.createElement("div");
    pillHost.id = "__wjx_smart_fill_pill_host__";
    pillHost.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; font-family: 'PingFang SC', 'Microsoft YaHei UI', system-ui, sans-serif;";
    pillShadow = pillHost.attachShadow({ mode: "closed" });
    (document.body || document.documentElement).appendChild(pillHost);
    pillLayoutSig = "";
    return pillShadow;
  }

  function renderFloatingPill() {
    if (!isTopFrame) return;
    const show = currentState.settings ? currentState.settings.showFloatingPill !== false : true;
    if (!show || pillHiddenForPage || (!currentState.matched && !currentState.binding)) {
      removeFloatingPill();
      return;
    }

    const shadow = ensureFloatingPillHost();
    if (!shadow) return;

    const isDark = currentState.settings && currentState.settings.theme === "dark";
    const profile = currentState.profile;
    const report = currentState.lastFillReport;
    const cd = currentState.countdown;
    const sub = currentState.submitStatus;
    const detectedCount = report ? report.detectedCount : (currentState.lastScan ? currentState.lastScan.detections.length : 0);
    const filledCount = report ? report.filledCount : 0;

    let dotColor = "#6366F1";
    let statusText = "等待填充";
    const isCountdown = Boolean(cd && cd.active);

    if (currentState.scheduledHold) {
      const remSec = currentState.scheduledTargetAt
        ? Math.max(0, Math.ceil((currentState.scheduledTargetAt - Date.now()) / 1000))
        : null;
      dotColor = "#4F46E5";
      statusText = remSec !== null
        ? `🔥 已提前预热 · ${formatDuration(remSec)} 后自动刷新`
        : "🔥 已提前预热 · 等待到点自动刷新";
    } else if (isCountdown) {
      const remSec = cd.targetAt ? Math.max(0, Math.ceil((cd.targetAt - Date.now()) / 1000)) : 0;
      const autoOn = !cd.paused && (!currentState.settings || currentState.settings.autoEnterCountdown !== false);
      dotColor = autoOn ? "#F59E0B" : "#64748B";
      const submitTag = currentState.shouldAutoSubmit ? " · 自动提交" : "";
      statusText = autoOn
        ? `⏳ 倒计时 ${formatDuration(remSec)} · 自动进入${submitTag}`
        : `⏸ 倒计时 ${formatDuration(remSec)}（已暂停）`;
    } else if (sub && sub.status === "delay_waiting") {
      const remMs = pendingSubmitTargetAt ? Math.max(0, pendingSubmitTargetAt - Date.now()) : 0;
      dotColor = "#0891B2";
      statusText = `⏱ ${(remMs / 1000).toFixed(1)}s 后自动提交`;
    } else if (sub && sub.status === "submitted") {
      dotColor = "#10B981";
      statusText = "✅ 已自动提交";
    } else if (sub && (sub.status === "submitting" || sub.status === "clicked")) {
      dotColor = "#06B6D4";
      statusText = "🚀 " + (sub.message || "正在提交...");
    } else if (sub && sub.status === "cancelled") {
      dotColor = "#64748B";
      statusText = "⏹ 已取消自动提交";
    } else if (sub && (sub.status === "captcha_required" || sub.status === "missing_required" || sub.status === "validation_error" || sub.status === "no_submit_button")) {
      dotColor = "#F59E0B";
      statusText = "⚠ " + (sub.message || "提交暂停，请人工检查");
    } else if (currentState.exhausted && !profile) {
      dotColor = "#F59E0B";
      statusText = "内置账号已全部占用";
    } else if (profile && filledCount > 0) {
      dotColor = "#10B981";
      statusText = `已填 ${filledCount}/${detectedCount || filledCount} 项`;
    } else if (profile) {
      dotColor = "#4F46E5";
      statusText = detectedCount > 0 ? `识别到 ${detectedCount} 项` : "已绑定待识别";
    }

    const profileTitle = profile
      ? `#${currentState.profileIndex || "•"} ${profile.name || "未命名"} · ${profile.employeeId || profile.email || ""}`
      : "当前页未绑定内置";

    const profileOptionsHtml = (currentState.profiles || []).map((p, i) => {
      const active = profile && p.id === profile.id;
      return `
        <button class="wjx-pick-item ${active ? "active" : ""}" data-pid="${escapeHtml(p.id)}">
          <span class="wjx-pick-idx">#${i + 1}</span>
          <span class="wjx-pick-main">
            <strong>${escapeHtml(p.name || "未命名")}</strong>
            <small>${escapeHtml([p.employeeId, p.email].filter(Boolean).join(" · "))}</small>
          </span>
          ${active ? '<span class="wjx-pick-tag">当前</span>' : ""}
        </button>
      `;
    }).join("");

    const isDelayWaiting = Boolean(sub && sub.status === "delay_waiting" && pendingSubmitTimer);

    // 结构签名只收录会改变 DOM 结构或按钮集合、且与剩余时间无关的状态。
    // 倒计时 / 延时提交 / 预热的 tick 只改变剩余时间：结构没变就只刷新文字，
    // 否则每次 tick 整体重建会让正在进行的点击落空、悬停高亮闪烁。
    const layoutSig = JSON.stringify({
      isDark,
      collapsed: pillCollapsed,
      pickerOpen: pillPickerOpen,
      countdown: isCountdown,
      countdownPaused: isCountdown ? Boolean(cd.paused) : null,
      delayWaiting: isDelayWaiting,
      hasProfile: Boolean(profile),
      profileIndex: currentState.profileIndex || 0,
      profileId: profile ? profile.id : null,
      profiles: (currentState.profiles || []).map((p) => [p.id, p.name, p.employeeId, p.email])
    });
    if (layoutSig === pillLayoutSig) {
      updatePillDynamicText(dotColor, profileTitle, statusText);
      return;
    }
    pillLayoutSig = layoutSig;

    const actionButtonsHtml = isCountdown
      ? `
          <button class="btn btn-primary" id="wjx-enter-btn">立即进入</button>
          <button class="btn" id="wjx-pause-cd-btn">${cd.paused ? "继续" : "暂停"}</button>
          <button class="btn" id="wjx-switch-btn">切换</button>
        `
      : isDelayWaiting
        ? `
            <button class="btn btn-primary" id="wjx-submit-now-btn">立即提交</button>
            <button class="btn" id="wjx-cancel-submit-btn">取消</button>
          `
        : `
            <button class="btn btn-primary" id="wjx-fill-btn">${profile ? "重填" : "填充"}</button>
            <button class="btn" id="wjx-submit-btn">提交</button>
            <button class="btn" id="wjx-switch-btn">切换</button>
          `;

    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; font-family: 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', system-ui, sans-serif; }
        .pill-wrap {
          background: ${isDark ? "rgba(15, 23, 42, 0.94)" : "rgba(255, 255, 255, 0.96)"};
          color: ${isDark ? "#F8FAFC" : "#0F172A"};
          border: 1px solid ${isDark ? "rgba(148, 163, 184, 0.24)" : "rgba(15, 23, 42, 0.1)"};
          box-shadow: 0 12px 32px rgba(15, 23, 42, ${isDark ? "0.45" : "0.14"});
          backdrop-filter: blur(12px);
          border-radius: 14px;
          font-size: 12px;
          line-height: 1.4;
          transition: all 0.2s ease;
          max-width: 420px;
        }
        .pill-mini {
          width: 42px;
          height: 42px;
          border-radius: 999px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          background: linear-gradient(135deg, #4F46E5, #06B6D4);
          color: #fff;
          font-weight: 700;
          font-size: 11px;
          border: 2px solid rgba(255,255,255,0.85);
          box-shadow: 0 8px 20px rgba(79, 70, 229, 0.35);
        }
        .pill-bar {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 9px 12px;
        }
        .dot {
          width: 9px;
          height: 9px;
          border-radius: 999px;
          flex-shrink: 0;
        }
        .info {
          min-width: 0;
          flex: 1;
        }
        .title {
          font-weight: 600;
          font-size: 12.5px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 195px;
        }
        .sub {
          font-size: 11px;
          color: ${isDark ? "#94A3B8" : "#64748B"};
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 210px;
        }
        .actions {
          display: flex;
          align-items: center;
          gap: 4px;
        }
        .btn {
          border: 1px solid ${isDark ? "rgba(148,163,184,0.22)" : "#E2E8F0"};
          background: ${isDark ? "#1E293B" : "#F8FAFC"};
          color: ${isDark ? "#E2E8F0" : "#334155"};
          border-radius: 8px;
          padding: 4px 8px;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          transition: 0.15s ease;
          white-space: nowrap;
        }
        .btn:hover {
          background: ${isDark ? "#334155" : "#EEF2FF"};
          border-color: #6366F1;
          color: ${isDark ? "#FFFFFF" : "#4F46E5"};
        }
        .btn-primary {
          background: #4F46E5;
          border-color: #4F46E5;
          color: #FFFFFF;
        }
        .btn-primary:hover {
          background: #4338CA;
          color: #FFFFFF;
        }
        .btn-icon {
          padding: 4px 6px;
          line-height: 1;
        }
        .picker {
          border-top: 1px solid ${isDark ? "rgba(148,163,184,0.16)" : "#E2E8F0"};
          padding: 6px;
          max-height: 200px;
          overflow-y: auto;
          display: ${pillPickerOpen ? "flex" : "none"};
          flex-direction: column;
          gap: 4px;
        }
        .wjx-pick-item {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          text-align: left;
          border: 1px solid transparent;
          background: transparent;
          color: inherit;
          padding: 6px 8px;
          border-radius: 8px;
          cursor: pointer;
        }
        .wjx-pick-item:hover {
          background: ${isDark ? "rgba(99,102,241,0.16)" : "#EEF2FF"};
        }
        .wjx-pick-item.active {
          background: ${isDark ? "rgba(79,70,229,0.28)" : "#EEF2FF"};
          border-color: rgba(99, 102, 241, 0.45);
        }
        .wjx-pick-idx {
          font-size: 11px;
          font-weight: 700;
          color: #6366F1;
          min-width: 22px;
        }
        .wjx-pick-main {
          display: flex;
          flex-direction: column;
          min-width: 0;
          flex: 1;
        }
        .wjx-pick-main strong { font-size: 12px; }
        .wjx-pick-main small {
          font-size: 10.5px;
          color: ${isDark ? "#94A3B8" : "#64748B"};
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .wjx-pick-tag {
          font-size: 10px;
          background: #10B981;
          color: #fff;
          padding: 1px 6px;
          border-radius: 999px;
          font-weight: 600;
        }
      </style>
      ${
        pillCollapsed
          ? `<button class="pill-mini" id="wjx-expand-btn" title="展开智能填表状态">${isCountdown ? "⏳" : ("#" + (currentState.profileIndex || "填"))}</button>`
          : `<div class="pill-wrap">
              <div class="pill-bar">
                <span class="dot"></span>
                <div class="info">
                  <div class="title" title="${escapeHtml(profileTitle)}">${escapeHtml(profileTitle)}</div>
                  <div class="sub" title="${escapeHtml(statusText)}">${escapeHtml(statusText)}</div>
                </div>
                <div class="actions">
                  ${actionButtonsHtml}
                  <button class="btn btn-icon" id="wjx-min-btn" title="收起">–</button>
                  <button class="btn btn-icon" id="wjx-close-btn" title="本次隐藏">✕</button>
                </div>
              </div>
              <div class="picker">
                ${profileOptionsHtml || '<div style="padding:8px;color:#94A3B8;">暂无内置配置，请在插件面板添加</div>'}
              </div>
            </div>`
      }
    `;

    const expandBtn = shadow.getElementById("wjx-expand-btn");
    if (expandBtn) {
      expandBtn.addEventListener("click", () => {
        pillCollapsed = false;
        renderFloatingPill();
      });
    }

    const enterBtn = shadow.getElementById("wjx-enter-btn");
    if (enterBtn) {
      enterBtn.addEventListener("click", () => triggerCountdownEnter(true));
    }

    const pauseBtn = shadow.getElementById("wjx-pause-cd-btn");
    if (pauseBtn) {
      pauseBtn.addEventListener("click", () => {
        if (!currentState.countdown) return;
        currentState.countdown.paused = !currentState.countdown.paused;
        chrome.runtime.sendMessage({
          type: "REPORT_COUNTDOWN",
          url: location.href,
          targetAt: currentState.countdown.targetAt,
          targetTimeText: currentState.countdown.targetTimeText,
          message: currentState.countdown.message,
          paused: currentState.countdown.paused
        }).catch(() => {});
        renderFloatingPill();
      });
    }

    const fillBtn = shadow.getElementById("wjx-fill-btn");
    if (fillBtn) {
      fillBtn.addEventListener("click", () => {
        if (currentState.profile) {
          runFill(currentState.profile, { force: true, overwrite: true });
        } else {
          pillPickerOpen = !pillPickerOpen;
          renderFloatingPill();
        }
      });
    }

    const submitBtn = shadow.getElementById("wjx-submit-btn");
    if (submitBtn) {
      submitBtn.addEventListener("click", () => {
        tryAutoSubmit(currentState.lastFillReport || { filledCount: 1 }, { manual: true, immediate: true });
      });
    }

    const submitNowBtn = shadow.getElementById("wjx-submit-now-btn");
    if (submitNowBtn) {
      submitNowBtn.addEventListener("click", () => {
        executeSubmitClickNow();
      });
    }

    const cancelSubmitBtn = shadow.getElementById("wjx-cancel-submit-btn");
    if (cancelSubmitBtn) {
      cancelSubmitBtn.addEventListener("click", () => {
        cancelPendingAutoSubmit();
      });
    }

    const switchBtn = shadow.getElementById("wjx-switch-btn");
    if (switchBtn) {
      switchBtn.addEventListener("click", () => {
        pillPickerOpen = !pillPickerOpen;
        renderFloatingPill();
      });
    }

    const minBtn = shadow.getElementById("wjx-min-btn");
    if (minBtn) {
      minBtn.addEventListener("click", () => {
        pillCollapsed = true;
        pillPickerOpen = false;
        renderFloatingPill();
      });
    }

    const closeBtn = shadow.getElementById("wjx-close-btn");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        pillHiddenForPage = true;
        removeFloatingPill();
      });
    }

    shadow.querySelectorAll(".wjx-pick-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.getAttribute("data-pid");
        if (!pid) return;
        pillPickerOpen = false;
        chrome.runtime.sendMessage({
          type: "BIND_TAB_PROFILE",
          profileId: pid,
          fillNow: !(currentState.countdown && currentState.countdown.active)
        }).catch(() => {});
      });
    });

    updatePillDynamicText(dotColor, profileTitle, statusText);
  }

  // 只刷新随时间 / 状态变化的文字与圆点颜色，不触动 DOM 结构
  function updatePillDynamicText(dotColor, profileTitle, statusText) {
    if (!pillShadow) return;
    const dot = pillShadow.querySelector(".dot");
    if (dot) {
      dot.style.background = dotColor;
      dot.style.boxShadow = `0 0 0 3px ${dotColor}33`;
    }
    const titleEl = pillShadow.querySelector(".title");
    if (titleEl) {
      titleEl.textContent = profileTitle;
      titleEl.title = profileTitle;
    }
    const subEl = pillShadow.querySelector(".sub");
    if (subEl) {
      subEl.textContent = statusText;
      subEl.title = statusText;
    }
  }

  async function initForCurrentUrl() {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: "CHECK_AND_GET_AUTOFILL",
        url: location.href
      });
      if (!resp || !resp.ok) return;

      currentState = {
        ...currentState,
        matched: Boolean(resp.matched),
        exhausted: Boolean(resp.exhausted),
        tabId: resp.tabId || null,
        matchedRule: resp.matchedRule || null,
        binding: resp.binding || null,
        profile: resp.profile || null,
        profileIndex: resp.profileIndex || 0,
        profiles: resp.profiles || [],
        settings: resp.settings || null,
        scheduledHold: Boolean(resp.scheduledHold),
        scheduledTargetAt: resp.scheduledTargetAt || null,
        shouldAutoSubmit: Boolean(resp.shouldAutoSubmit),
        autoSubmitDelayMs: resp.autoSubmitDelayMs !== undefined ? resp.autoSubmitDelayMs : null,
        autoSubmitJitterMs: Number(resp.autoSubmitJitterMs) || 0,
        countdown: null
      };

      if (isTopFrame && /completemobile|complete\.aspx|join\/complete/i.test(location.href) && currentState.binding) {
        reportSubmitStatus("submitted", "页面已到达提交完成页");
        return;
      }

      if (resp.matched) {
        if (isTopFrame) {
          wjxLog("info", "页面命中规则并已接管", {
            url: location.href,
            rule: resp.matchedRule ? resp.matchedRule.name : "全站/已绑定",
            profile: resp.profile ? `#${resp.profileIndex} ${resp.profile.name} (${resp.profile.employeeId})` : "未绑定",
            scheduledHold: Boolean(resp.scheduledHold),
            shouldFill: Boolean(resp.shouldFill),
            shouldAutoSubmit: Boolean(resp.shouldAutoSubmit),
            autoSubmitDelayMs: resp.autoSubmitDelayMs
          });
        }
        if (resp.scheduledHold) {
          if (isTopFrame) {
            renderFloatingPill();
            stopCountdownWatcher();
            countdownTickTimer = setInterval(() => {
              if (!currentState.scheduledHold) {
                stopCountdownWatcher();
                return;
              }
              if (currentState.scheduledTargetAt && Date.now() >= currentState.scheduledTargetAt + 1200) {
                chrome.runtime.sendMessage({ type: "CHECK_SCHEDULE_DUE" }).catch(() => {});
              }
              renderFloatingPill();
            }, 1000);
          }
          return;
        }
        const scan = runScan();
        startDynamicObserver();

        const hasCountdown = checkAndSyncCountdown();
        if (hasCountdown) return;

        if (!clickedCoverStart && scan.candidatesCount === 0 && (!resp.settings || resp.settings.autoClickCoverStart !== false)) {
          const coverBtn = Matcher.detectCoverStartButton(document);
          if (coverBtn) {
            clickedCoverStart = true;
            coverBtn.click();
          }
        }

        if (isTopFrame) renderFloatingPill();

        if (resp.shouldFill && resp.profile) {
          const delay = Math.max(0, Number(resp.settings && resp.settings.fillDelayMs) || 0);
          setTimeout(() => {
            if (currentState.profile && !(currentState.countdown && currentState.countdown.active)) {
              runFill(currentState.profile, {
                force: false,
                autoSubmit: currentState.shouldAutoSubmit,
                autoSubmitDelayMs: currentState.autoSubmitDelayMs,
                autoSubmitJitterMs: currentState.autoSubmitJitterMs
              });
            }
          }, delay);
        }
      } else if (isTopFrame) {
        stopCountdownWatcher();
        removeFloatingPill();
      }
    } catch (_e) {}
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    switch (msg.type) {
      case "PING": {
        sendResponse({ ok: true, isTopFrame });
        return false;
      }

      case "SCAN_FIELDS": {
        if (msg.settings) currentState.settings = msg.settings;
        const scan = runScan();
        const payload = serializeDetections(scan);
        const cd = Matcher.detectCountdownState(document);
        const submitEl = Matcher.findSubmitControl(document);
        if (isTopFrame) {
          sendResponse({
            ok: true,
            ...payload,
            hasSubmitButton: Boolean(submitEl),
            submitButtonText: submitEl ? (submitEl.textContent || submitEl.value || "").trim() : "",
            countdown: cd.active ? { active: true, leftSeconds: cd.leftSeconds, targetTimeText: cd.targetTimeText, message: cd.message } : null
          });
        }
        return false;
      }

      case "FILL_NOW": {
        if (msg.settings) currentState.settings = msg.settings;
        if (msg.profiles) currentState.profiles = msg.profiles;
        if (msg.binding !== undefined) currentState.binding = msg.binding;
        if (msg.profile) currentState.profile = msg.profile;
        if (msg.profileIndex !== undefined) currentState.profileIndex = msg.profileIndex;
        if (msg.autoSubmit) {
          currentState.shouldAutoSubmit = true;
          hasSubmittedThisLoad = false;
        }
        currentState.matched = true;
        currentState.exhausted = false;
        pillHiddenForPage = false;

        if (msg.submitDelayMs !== undefined) currentState.autoSubmitDelayMs = msg.submitDelayMs;
        if (msg.submitJitterMs !== undefined) currentState.autoSubmitJitterMs = Number(msg.submitJitterMs) || 0;
        const report = runFill(msg.profile || currentState.profile, {
          force: msg.force !== false,
          overwrite: Boolean(msg.overwrite),
          autoSubmit: Boolean(msg.autoSubmit),
          autoSubmitDelayMs: msg.submitDelayMs,
          autoSubmitJitterMs: msg.submitJitterMs
        });
        startDynamicObserver();
        if (isTopFrame) {
          sendResponse({ ok: true, fillReport: report });
        }
        return false;
      }

      case "SUBMIT_NOW": {
        if (msg.settings) currentState.settings = msg.settings;
        if (isTopFrame) {
          tryAutoSubmit(currentState.lastFillReport || { filledCount: 1 }, {
            manual: true,
            immediate: msg.immediate !== false,
            delayMs: msg.submitDelayMs,
            jitterMs: msg.submitJitterMs
          })
            .then((res) => sendResponse({ ok: true, submitReport: res }))
            .catch((e) => sendResponse({ ok: false, error: e ? e.message : "提交失败" }));
          return true;
        }
        return false;
      }

      case "CANCEL_AUTO_SUBMIT": {
        if (isTopFrame) {
          const res = cancelPendingAutoSubmit();
          sendResponse({ ok: true, submitReport: res });
        }
        return false;
      }

      case "CLEAR_FIELDS": {
        clearPendingSubmitTimers();
        const clearedCount = Matcher.clearAutoFilledFields(document);
        hasSubmittedThisLoad = false;
        currentState.submitStatus = null;
        currentState.lastFillReport = {
          filledCount: 0,
          skippedCount: 0,
          detectedCount: currentState.lastScan ? currentState.lastScan.detections.length : 0,
          results: [],
          updatedAt: Date.now()
        };
        if (isTopFrame) {
          renderFloatingPill();
          sendResponse({ ok: true, clearedCount });
        }
        return false;
      }

      case "HIGHLIGHT_FIELD": {
        const found = highlightFieldByType(msg.fieldType);
        if (isTopFrame) sendResponse({ ok: found });
        return false;
      }

      case "BINDING_UPDATED": {
        if (msg.settings) currentState.settings = msg.settings;
        if (msg.profiles) currentState.profiles = msg.profiles;
        currentState.binding = msg.binding || null;
        currentState.profile = msg.profile || null;
        currentState.profileIndex = msg.profileIndex || 0;
        if (isTopFrame) renderFloatingPill();
        return false;
      }

      case "COUNTDOWN_STATE_UPDATED": {
        if (msg.countdown && currentState.countdown) {
          currentState.countdown.paused = Boolean(msg.countdown.paused);
          if (isTopFrame) renderFloatingPill();
        }
        return false;
      }

      case "SETTINGS_UPDATED": {
        if (msg.settings) currentState.settings = msg.settings;
        startDynamicObserver();
        if (isTopFrame) renderFloatingPill();
        return false;
      }

      default:
        return false;
    }
  });

  function checkUrlChange() {
    if (location.href !== lastCheckedUrl) {
      lastCheckedUrl = location.href;
      pillHiddenForPage = false;
      clickedCoverStart = false;
      countdownReloadTriggered = false;
      hasSubmittedThisLoad = false;
      initForCurrentUrl();
    }
  }
  window.addEventListener("popstate", checkUrlChange);
  window.addEventListener("hashchange", checkUrlChange);
  setInterval(checkUrlChange, 1000);

  initForCurrentUrl();
})();
