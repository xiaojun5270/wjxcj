/* iOS bridge: port of src/content/content.js for WKWebView sessions.
 * Talks to native via window.webkit.messageHandlers.wjx. Requires WJXSmartMatcher. */
(function () {
  "use strict";
  if (window.top !== window) return;
  if (window.__wjxIOS) return;

  const M = window.WJXSmartMatcher;
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.wjx;

  let lastScanSig = "";
  function post(msg) {
    if (msg.type === "fill" || msg.type === "scan") {
      const sig = msg.type + JSON.stringify([msg.filled, msg.detected, msg.detections]);
      if (sig === lastScanSig) return;
      lastScanSig = sig;
    } else if (msg.type === "ready") {
      lastScanSig = "";
    }
    try { if (handler) handler.postMessage(msg); } catch (_e) {}
  }
  function log(level, msg) {
    post({ type: "log", level: level, msg: String(msg) });
  }

  if (!M) {
    post({ type: "ready", url: location.href, title: document.title || "", matcherMissing: true });
    return;
  }

  let cfg = null;
  let lastScan = null;
  let lastFill = null;
  let submitStatus = null;
  let observer = null;
  let captchaTimer = null;
  let debounceTimer = null;
  let cdTimer = null;
  let cdWatchdog = null;
  let cdTriggered = false;
  let cdRetry = 0;
  let countdown = null;
  let clickedCover = false;
  let submitted = false;
  let inFlight = false;
  let pendingTimer = null;
  let pendingAt = null;
  let postTimer = null;
  let started = false;
  let lastUrl = location.href;

  function settings() { return (cfg && cfg.settings) || {}; }

  function reportSubmit(status, message, extra) {
    submitStatus = Object.assign({ status: status, message: message || "" }, extra || {});
    post({ type: "submit", status: status, message: message || "", submitAt: (extra && extra.submitAt) || 0 });
    return submitStatus;
  }

  function serialize(scan) {
    return (scan.detections || []).map(function (d) {
      return {
        fieldType: d.fieldType,
        fieldLabel: d.fieldLabel || "",
        labelText: d.labelText || "",
        score: d.score || 0,
        currentValue: d.currentValue || ""
      };
    });
  }

  function runScan() {
    lastScan = M.scanFields(document, settings().customKeywords);
    return lastScan;
  }

  function clearPending() {
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    pendingAt = null;
  }

  function stopPostMonitor() {
    if (postTimer) { clearInterval(postTimer); postTimer = null; }
  }

  function startPostMonitor() {
    stopPostMonitor();
    const startedAt = Date.now();
    postTimer = setInterval(function () {
      const st = M.detectPostSubmitState(document);
      if (st.state === "submitted") {
        stopPostMonitor();
        reportSubmit("submitted", st.message);
        return;
      }
      if (st.state === "captcha_required") {
        if (!submitStatus || submitStatus.status !== "captcha_required") reportSubmit("captcha_required", st.message);
        return;
      }
      if (st.state === "validation_error") {
        stopPostMonitor();
        reportSubmit("validation_error", st.message);
        return;
      }
      if (Date.now() - startedAt >= 9000) {
        stopPostMonitor();
        if (submitStatus && submitStatus.status === "clicked") reportSubmit("clicked", "已触发提交，请核对页面结果");
      }
    }, 250);
  }

  function waitForSubmitControl(timeoutMs) {
    return new Promise(function (resolve) {
      const start = Date.now();
      (function check() {
        const el = M.findSubmitControl(document);
        if (el) return resolve(el);
        if (Date.now() - start >= timeoutMs) return resolve(null);
        setTimeout(check, 100);
      })();
    });
  }

  function checkRequired() {
    if (settings().requireAllRequiredFilled === false) return true;
    const req = M.checkUnfilledRequiredFields(document);
    if (!req.ok) {
      clearPending();
      reportSubmit("missing_required", "存在未填必填项：" + req.missingLabels.slice(0, 3).join("、"));
      return false;
    }
    return true;
  }

  async function executeSubmitNow() {
    clearPending();
    inFlight = true;
    try {
      if (!checkRequired()) return submitStatus;
      const cap = M.detectBlockingCaptcha(document);
      if (cap.blocked) return reportSubmit("captcha_required", cap.reason);

      reportSubmit("submitting", "正在自动提交...");
      const btn = await waitForSubmitControl(2600);
      if (!btn) return reportSubmit("no_submit_button", "未检测到可见的提交按钮");

      if (settings().autoCheckPrivacyBox !== false) M.ensurePrivacyAgreementChecked(document);

      submitted = true;
      if (cfg) cfg.autoSubmit = false;
      post({ type: "consumeAutoSubmit" });

      if (settings().simulateHumanClick !== false && typeof M.simulateHumanClick === "function") {
        await M.simulateHumanClick(btn, document);
        log("info", "已模拟人工点击提交按钮");
      } else {
        try { btn.scrollIntoView({ block: "center" }); } catch (_e) {}
        btn.click();
        log("info", "已直接点击提交按钮");
      }
      reportSubmit("clicked", "已点击提交，正在检测提交结果...");
      startPostMonitor();
      return submitStatus;
    } finally {
      inFlight = false;
    }
  }

  async function tryAutoSubmit(fillReport, opts) {
    opts = opts || {};
    const manual = Boolean(opts.manual);
    const immediate = Boolean(opts.immediate);

    if (!manual && !immediate && (submitted || inFlight || pendingTimer)) return submitStatus;
    if (!manual && !immediate && (!fillReport || (fillReport.filledCount || 0) === 0)) {
      return reportSubmit("skipped_no_fields", "未填充到有效字段，已跳过自动提交");
    }
    if (!checkRequired()) return submitStatus;
    const cap = M.detectBlockingCaptcha(document);
    if (cap.blocked) {
      clearPending();
      return reportSubmit("captcha_required", cap.reason);
    }

    let base = 0;
    let jitter = 0;
    if (!immediate) {
      const s = settings();
      if (opts.delayMs !== undefined && opts.delayMs !== null) base = Math.max(0, Number(opts.delayMs) || 0);
      else if (cfg && cfg.submitDelayMs !== undefined && cfg.submitDelayMs !== null) base = Math.max(0, Number(cfg.submitDelayMs) || 0);
      else base = Math.max(0, Number(s.autoSubmitDelayMs) || 0);

      if (opts.jitterMs !== undefined && opts.jitterMs !== null) jitter = Math.max(0, Number(opts.jitterMs) || 0);
      else if (cfg && cfg.submitJitterMs) jitter = Math.max(0, Number(cfg.submitJitterMs) || 0);
      else jitter = Math.max(0, Number(s.autoSubmitJitterMs) || 0);
    }
    const total = base + (jitter > 0 ? Math.floor(Math.random() * jitter) : 0);
    if (total <= 80) return await executeSubmitNow();

    clearPending();
    pendingAt = Date.now() + total;
    reportSubmit("delay_waiting", "将在 " + (total / 1000).toFixed(1) + " 秒后自动提交", { submitAt: pendingAt });
    pendingTimer = setTimeout(function () { executeSubmitNow(); }, total);
    return submitStatus;
  }

  function runFill(profile, opts) {
    if (!profile) return null;
    opts = opts || {};
    const s = settings();
    const scan = runScan();
    const report = M.fillMatchedFields(scan, profile, {
      doc: document,
      overwrite: Boolean(opts.overwrite || s.overwriteFilledFields),
      force: Boolean(opts.force),
      triggerBlurValidation: s.triggerBlurValidation !== false
    });
    lastFill = report;
    post({
      type: "fill",
      filled: report.filledCount,
      skipped: report.skippedCount,
      detected: scan.detections.length,
      candidates: scan.candidatesCount,
      detections: serialize(scan),
      results: report.results.map(function (r) {
        return { fieldLabel: r.fieldLabel || "", status: r.status, value: r.value || "" };
      })
    });
    log("info", "扫描完成：候选 " + scan.candidatesCount + " 框，识别 " + scan.detections.length + " 项，已填 " + report.filledCount + " 项");

    const want = Boolean(opts.autoSubmit || (cfg && cfg.autoSubmit));
    if (want && report.filledCount > 0 && !submitted) {
      tryAutoSubmit(report, { manual: false, delayMs: opts.delayMs, jitterMs: opts.jitterMs });
    }
    return report;
  }

  /* ---------- countdown ---------- */
  function stopCountdown() {
    if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
  }

  function triggerEnter(force) {
    if (cdTriggered && !force) return;
    if (!force && settings().autoEnterCountdown === false) return;
    if (!force && cdRetry >= 12) return;
    cdTriggered = true;
    if (!force) cdRetry++;
    const buffer = force ? 0 : Math.max(0, Number(settings().countdownBufferMs) || 0);
    log("info", "倒计时结束，准备刷新进入（第 " + cdRetry + " 次，缓冲 " + buffer + "ms）");
    setTimeout(function () {
      const live = M.detectCountdownState(document);
      if (live.enterButton) {
        try { live.enterButton.click(); } catch (_e) {}
      }
      post({ type: "reload", reason: "countdown" });
      if (cdWatchdog) clearTimeout(cdWatchdog);
      cdWatchdog = setTimeout(function () {
        const still = M.detectCountdownState(document);
        if (still.active && (still.readyToEnter || still.leftSeconds === 0)) {
          cdTriggered = false;
          window.location.replace(window.location.href.split("#")[0]);
        }
      }, 2200);
    }, buffer);
  }

  function syncCountdown() {
    const cd = M.detectCountdownState(document);
    if (!cd.active) {
      if (countdown) { countdown = null; stopCountdown(); post({ type: "countdown", active: false }); }
      return false;
    }
    const prev = countdown && countdown.targetAt;
    const computed = cd.leftSeconds !== null ? Date.now() + cd.leftSeconds * 1000 : (prev || Date.now());
    const targetAt = prev && Math.abs(prev - computed) < 2500 ? prev : computed;
    countdown = { targetAt: targetAt };
    cdTriggered = false;
    post({ type: "countdown", active: true, targetAt: targetAt, leftSeconds: cd.leftSeconds, message: cd.message || "", targetTimeText: cd.targetTimeText || "" });

    stopCountdown();
    cdTimer = setInterval(function () {
      if (!countdown) { stopCountdown(); return; }
      const live = M.detectCountdownState(document);
      if (live.readyToEnter || Date.now() >= countdown.targetAt) {
        if (settings().autoEnterCountdown !== false) {
          stopCountdown();
          triggerEnter(false);
        }
      }
    }, 500);
    if (cd.readyToEnter || (cd.leftSeconds !== null && cd.leftSeconds <= 0)) triggerEnter(false);
    return true;
  }

  /* ---------- dynamic DOM ---------- */
  function startObserver() {
    if (observer) { observer.disconnect(); observer = null; }
    if (settings().observeDynamicDom === false || !document.body) return;
    observer = new MutationObserver(function (mutations) {
      let relevant = false;
      let cdMut = false;
      for (const m of mutations) {
        const id = m.target && m.target.id;
        if (id === "countdownHtml" || id === "divTip" || id === "divstarttime" || id === "divWorkError") cdMut = true;
        if (m.type === "childList" && m.addedNodes) {
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1 || !node.matches) continue;
            if (node.matches("input, textarea, [contenteditable='true'], .field, .div_question") ||
                (node.querySelector && node.querySelector("input, textarea, [contenteditable='true']"))) {
              relevant = true;
            }
          }
        }
      }
      // Captcha detection walks every input; run it at most every 400 ms instead of per mutation batch.
      if (cfg && cfg.profile && !captchaTimer) {
        captchaTimer = setTimeout(function () {
          captchaTimer = null;
          const cap = M.detectBlockingCaptcha(document);
          if (cap.blocked && (!submitStatus || submitStatus.status !== "captcha_required")) reportSubmit("captcha_required", cap.reason);
        }, 400);
      }
      if (cdMut) {
        if (!countdown) syncCountdown();
        else if (M.detectCountdownState(document).readyToEnter) triggerEnter(false);
      }
      if (!relevant || !cfg || !cfg.profile || settings().autoFillOnLoad === false || cfg.held) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () { runFill(cfg.profile, { force: false }); }, 220);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    started = true;
    stopCountdown();
    if (/completemobile|complete\.aspx|join\/complete/i.test(location.href)) {
      reportSubmit("submitted", "页面已到达提交完成页");
      return;
    }
    if (cfg.held) {
      post({ type: "held" });
      return;
    }
    const scan = runScan();
    startObserver();
    if (syncCountdown()) return;

    if (!clickedCover && scan.candidatesCount === 0 && settings().autoClickCoverStart !== false) {
      const cover = M.detectCoverStartButton(document);
      if (cover) {
        clickedCover = true;
        log("info", "点击封面开始按钮");
        cover.click();
      }
    }

    if (settings().autoFillOnLoad !== false && cfg.profile) {
      const delay = Math.max(0, Number(settings().fillDelayMs) || 0);
      setTimeout(function () {
        if (!countdown && cfg && !cfg.held) runFill(cfg.profile, { force: false });
      }, delay);
    } else {
      post({ type: "fill", filled: 0, skipped: 0, detected: scan.detections.length, candidates: scan.candidatesCount, detections: serialize(scan), results: [] });
    }
  }

  window.__wjxIOS = {
    start: function (c) {
      cfg = c || {};
      init();
    },
    update: function (c) {
      cfg = Object.assign(cfg || {}, c || {});
    },
    fillNow: function (c) {
      cfg = Object.assign(cfg || {}, c || {});
      cfg.held = false;
      if (c && c.autoSubmit) submitted = false;
      runFill(cfg.profile, {
        force: true,
        overwrite: Boolean(c && c.overwrite),
        autoSubmit: Boolean(c && c.autoSubmit),
        delayMs: c ? c.submitDelayMs : undefined,
        jitterMs: c ? c.submitJitterMs : undefined
      });
      startObserver();
    },
    submitNow: function () {
      tryAutoSubmit(lastFill || { filledCount: 1 }, { manual: true, immediate: true });
    },
    cancelSubmit: function () {
      clearPending();
      inFlight = false;
      if (cfg) cfg.autoSubmit = false;
      post({ type: "consumeAutoSubmit" });
      reportSubmit("cancelled", "已取消延时提交");
    },
    clear: function () {
      clearPending();
      const n = M.clearAutoFilledFields(document);
      submitted = false;
      submitStatus = null;
      lastFill = null;
      post({ type: "cleared", count: n || 0 });
    },
    rescan: function () {
      const scan = runScan();
      post({ type: "scan", detected: scan.detections.length, candidates: scan.candidatesCount, detections: serialize(scan) });
    },
    enterNow: function () {
      triggerEnter(true);
    }
  };

  setInterval(function () {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      clickedCover = false;
      cdTriggered = false;
      submitted = false;
      post({ type: "ready", url: location.href, title: document.title || "", spa: true });
    }
  }, 1000);

  post({ type: "ready", url: location.href, title: document.title || "" });
})();
