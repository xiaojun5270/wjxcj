(function () {
  "use strict";

  const { DEFAULT_TARGET_URL, cloneDefaults } = window.WJXDefaults;
  const EXPECTED_SW_VERSION = "1.4.2";
  const { resolveRuleLaunchUrl } = window.WJXUrlMatcher;

  let appState = {
    profiles: [],
    urlRules: [],
    settings: cloneDefaults().settings,
    scheduleTask: cloneDefaults().scheduleTask,
    tabBindings: {},
    tabCountdowns: {},
    debugLogs: [],
    runnerWindow: null,
    openTabs: [],
    activeTab: null
  };

  let activeScanResult = null;
  let selectedMultiProfileIds = new Set();
  let selectedSchedProfileIds = new Set();
  let hasInitializedMultiSelection = false;
  let hasInitializedSchedSelection = false;
  let hasInitializedSchedForm = false;
  let currentLaunchUrlEdited = false;
  let liveUiTicker = null;
  let refreshDebounceTimer = null;
  let pendingRefreshScan = false;
  let draftsRestored = false;
  let draftsDirty = false;
  let draftSaveTimer = null;
  let delayInputSaveTimer = null;
  let keywordsInputSaveTimer = null;

  const $ = (id) => document.getElementById(id);

  // 用户正在输入的文本框不回写：后台状态一刷新就覆盖，未保存的内容会被冲掉
  function setInputValueIfIdle(el, value) {
    if (el && document.activeElement !== el) el.value = value;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDuration(sec, forceHours) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    return (forceHours || h > 0) ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function toDateTimeLocalValue(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  // 若保存的触发时间已过期，保留用户设定的时:分:秒顺延到下一次（今天未过则今天，否则明天）
  function resolveRestoredDateTimeLocal(rawOrTs) {
    if (rawOrTs === undefined || rawOrTs === null || rawOrTs === "") return null;
    const d = rawOrTs instanceof Date ? new Date(rawOrTs.getTime()) : new Date(rawOrTs);
    if (Number.isNaN(d.getTime())) return null;
    const now = Date.now();
    if (d.getTime() > now + 5000) return toDateTimeLocalValue(d);
    const next = new Date(now);
    next.setHours(d.getHours(), d.getMinutes(), d.getSeconds(), 0);
    if (next.getTime() <= now + 5000) {
      next.setDate(next.getDate() + 1);
    }
    return toDateTimeLocalValue(next);
  }

  function formatClockTime(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function showToast(text, kind) {
    const container = $("toastContainer");
    if (!container) return;
    while (container.children.length >= 2) {
      container.firstElementChild.remove();
    }
    const el = document.createElement("div");
    el.className = "toast " + (kind || "");
    el.textContent = text;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 1800);
  }

  async function sendBg(msg) {
    const res = await chrome.runtime.sendMessage(msg);
    if (res && res.ok === false && typeof res.error === "string" && res.error.includes("未知指令")) {
      const stale = $("staleSwBanner");
      if (stale) stale.classList.remove("hidden");
      return {
        ...res,
        error: "后台服务仍是旧版本，请点击上方“立即重载扩展”或在 edge://extensions 刷新插件"
      };
    }
    return res;
  }

  function getBoundProfileTabMap() {
    const map = new Map();
    for (const [tabKey, binding] of Object.entries(appState.tabBindings || {})) {
      if (binding && binding.profileId) {
        map.set(binding.profileId, Number(tabKey));
      }
    }
    return map;
  }

  function getDefaultLaunchUrl() {
    const defRule = (appState.urlRules || []).find((r) => r.isDefaultLaunch && resolveRuleLaunchUrl(r)) ||
      (appState.urlRules || []).find((r) => r.enabled && resolveRuleLaunchUrl(r));
    return (defRule && resolveRuleLaunchUrl(defRule)) || DEFAULT_TARGET_URL;
  }

  function applyTheme() {
    const theme = (appState.settings && appState.settings.theme) || "light";
    document.body.setAttribute("data-theme", theme);
    const btn = $("btnThemeToggle");
    if (btn) btn.textContent = theme === "dark" ? "☀️" : "🌙";
  }

  function updateHeaderBadges() {
    const badge = $("headerModeBadge");
    if (badge) {
      const strat = appState.settings.bindStrategy;
      const stratText = strat === "sequential"
        ? "1页1内置 · 顺延"
        : strat === "default"
          ? "默认内置"
          : "手动绑定";
      badge.textContent = stratText;
    }
    const countEl = $("navProfileCount");
    if (countEl) {
      countEl.textContent = String((appState.profiles || []).length);
    }
    const dot = $("navScheduleDot");
    const task = appState.scheduleTask;
    if (dot) {
      dot.classList.toggle("hidden", !(task && task.enabled && task.targetAt));
    }
  }

  function renderGlobalScheduleBanner() {
    const banner = $("globalScheduleBanner");
    const textEl = $("globalScheduleText");
    const task = appState.scheduleTask;
    if (!banner || !task || !task.enabled || !task.targetAt) {
      if (banner) banner.classList.add("hidden");
      return;
    }
    const fireAt = Number(task.targetAt) + (Number(task.offsetMs) || 0);
    const remSec = Math.max(0, Math.ceil((fireAt - Date.now()) / 1000));
    banner.classList.remove("hidden");
    const stageTag = task.preOpened ? "🔥 已预热" : "⏰ 定时";
    textEl.textContent = `${stageTag} · ${formatClockTime(task.targetAt)} (剩 ${formatDuration(remSec, true)})`;
  }

  function renderRunnerWindowBar() {
    const bar = $("runnerWindowBar");
    const textEl = $("runnerWindowText");
    if (!bar || !textEl) return;
    const rw = appState.runnerWindow;
    if (!rw || !rw.id) {
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    const stateLabel = rw.state === "minimized" ? "最小化" : "已显示";
    textEl.textContent = `🪟 后台窗口 · ${rw.tabCount || 0}页 (${stateLabel})`;
  }

  function renderActiveTabSection() {
    const tab = appState.activeTab;
    const titleEl = $("activeTabTitle");
    const urlEl = $("activeTabUrl");
    const ruleBadge = $("activeRuleBadge");
    const addUrlBtn = $("btnAddCurrentUrl");
    const selectEl = $("activeTabProfileSelect");

    if (!tab || !/^https?:\/\//i.test(tab.url || "")) {
      titleEl.textContent = (tab && tab.title) || "非网页标签页";
      urlEl.textContent = (tab && tab.url) || "请切换到活动问卷或普通网页标签页";
      ruleBadge.textContent = "不支持页面";
      ruleBadge.className = "status-pill neutral";
      addUrlBtn.classList.add("hidden");
    } else {
      titleEl.textContent = tab.title || tab.url;
      urlEl.textContent = tab.url;
      urlEl.title = tab.url;

      if (tab.matchedRule) {
        ruleBadge.textContent = "✓ " + (tab.matchedRule.name || "已匹配规则");
        ruleBadge.className = "status-pill matched";
        addUrlBtn.classList.add("hidden");
      } else if (appState.settings.allowAllUrls) {
        ruleBadge.textContent = "全站模式启用";
        ruleBadge.className = "status-pill matched";
        addUrlBtn.classList.remove("hidden");
      } else {
        ruleBadge.textContent = "未命中URL规则";
        ruleBadge.className = "status-pill warning";
        addUrlBtn.classList.remove("hidden");
      }
    }

    const boundMap = getBoundProfileTabMap();
    const currentBinding = tab ? appState.tabBindings[String(tab.id)] : null;
    const currentProfileId = currentBinding ? currentBinding.profileId : "";

    // 选项内容没变时不重建，否则用户展开下拉选择时会被一次状态刷新收起
    const optionsSig = JSON.stringify([
      currentProfileId,
      appState.profiles.map((p) => [p.id, p.name, p.employeeId, boundMap.get(p.id) || null])
    ]);
    if (selectEl.dataset.sig !== optionsSig) {
      selectEl.dataset.sig = optionsSig;
      selectEl.innerHTML = `<option value="">-- 未绑定内置配置 --</option>` +
        appState.profiles.map((p, idx) => {
          const boundTabId = boundMap.get(p.id);
          const isCurrent = p.id === currentProfileId;
          const statusHint = isCurrent
            ? " [当前已绑]"
            : (boundTabId ? ` [已绑页#${boundTabId}]` : " [空闲]");
          const label = `#${idx + 1} ${p.name || "未命名"} · ${p.employeeId || ""}${statusHint}`;
          return `<option value="${escapeHtml(p.id)}" ${isCurrent ? "selected" : ""}>${escapeHtml(label)}</option>`;
        }).join("");
    }

    $("btnUnbindActive").disabled = !currentBinding;
    renderActiveCountdownBanner();
    renderDetectionChips();
  }

  function renderActiveCountdownBanner() {
    const banner = $("activeCountdownBanner");
    const textEl = $("activeCountdownText");
    const toggleBtn = $("btnToggleActiveCountdown");
    if (!banner || !appState.activeTab) {
      if (banner) banner.classList.add("hidden");
      return;
    }
    const cd = (appState.tabCountdowns || {})[String(appState.activeTab.id)];
    const scanCd = activeScanResult && activeScanResult.countdown;
    const activeCd = (cd && cd.active) ? cd : (scanCd && scanCd.active ? scanCd : null);

    if (!activeCd) {
      banner.classList.add("hidden");
      return;
    }

    banner.classList.remove("hidden");
    const remSec = activeCd.targetAt
      ? Math.max(0, Math.ceil((activeCd.targetAt - Date.now()) / 1000))
      : (activeCd.leftSeconds ?? 0);
    const autoOn = !activeCd.paused && appState.settings.autoEnterCountdown !== false;
    textEl.textContent = autoOn
      ? `⏳ 活动倒计时 ${formatDuration(remSec)} · 到点自动刷新并填写`
      : `⏸ 活动倒计时 ${formatDuration(remSec)}（已暂停自动进入）`;
    toggleBtn.textContent = activeCd.paused ? "恢复自动进入" : "暂停自动进入";
  }

  function renderDetectionChips() {
    const chipsContainer = $("detectChips");
    const summaryEl = $("detectSummary");
    const types = [
      { key: "employeeId", title: "工号" },
      { key: "name", title: "姓名" },
      { key: "email", title: "邮箱" }
    ];

    if (!activeScanResult) {
      summaryEl.textContent = "点击扫描查看";
      chipsContainer.innerHTML = types.map((t) =>
        `<div class="detect-chip missing"><span>${t.title}</span><small>未扫描</small></div>`
      ).join("");
      return;
    }

    const detMap = new Map((activeScanResult.detections || []).map((d) => [d.fieldType, d]));
    const subHint = activeScanResult.hasSubmitButton ? ` · 按钮[${activeScanResult.submitButtonText || "提交"}]` : "";
    summaryEl.textContent = `识别 ${detMap.size} 项${subHint}`;

    chipsContainer.innerHTML = types.map((t) => {
      const hit = detMap.get(t.key);
      if (hit) {
        const valPreview = hit.currentValue ? `=${hit.currentValue}` : hit.selectorHint;
        return `
          <div class="detect-chip found" data-highlight="${t.key}" title="点击高亮定位：${escapeHtml(hit.labelText)} (${escapeHtml(hit.selectorHint)})">
            <span>${t.title} <i>✓</i></span>
            <small>${escapeHtml(hit.labelText)} · ${escapeHtml(valPreview)}</small>
          </div>
        `;
      }
      return `
        <div class="detect-chip missing">
          <span>${t.title}</span>
          <small>未检测到</small>
        </div>
      `;
    }).join("");

    chipsContainer.querySelectorAll("[data-highlight]").forEach((chip) => {
      chip.addEventListener("click", async () => {
        if (!appState.activeTab) return;
        const ft = chip.getAttribute("data-highlight");
        await sendBg({ type: "HIGHLIGHT_TAB_FIELD", tabId: appState.activeTab.id, fieldType: ft });
      });
    });
  }

  function renderMultiOpenSection() {
    const ruleSelect = $("multiLaunchRuleSelect");
    const urlInput = $("multiLaunchUrlInput");
    const listEl = $("multiProfileList");
    const freeBadge = $("freeProfileCountBadge");

    const launchableRules = (appState.urlRules || [])
      .map((r) => ({ rule: r, url: resolveRuleLaunchUrl(r) }))
      .filter((item) => Boolean(item.url));

    const prevSelectedRule = ruleSelect.value;
    ruleSelect.innerHTML = launchableRules.map((item) =>
      `<option value="${escapeHtml(item.url)}">${escapeHtml(item.rule.name)} (${escapeHtml(item.url)})</option>`
    ).join("") + `<option value="__custom__">自定义其他网址...</option>`;

    if (!currentLaunchUrlEdited) {
      const defUrl = getDefaultLaunchUrl();
      urlInput.value = defUrl;
    }
    const curMultiUrl = (urlInput.value || "").trim();
    const matchingOpt = Array.from(ruleSelect.options).find((o) => o.value === curMultiUrl && o.value !== "__custom__");
    ruleSelect.value = matchingOpt ? curMultiUrl : "__custom__";

    const boundMap = getBoundProfileTabMap();
    const enabledProfiles = appState.profiles.filter((p) => p.enabled !== false);
    const freeProfiles = enabledProfiles.filter((p) => !boundMap.has(p.id));
    freeBadge.textContent = `${freeProfiles.length} 空闲 / 共 ${enabledProfiles.length}`;

    if (!hasInitializedMultiSelection) {
      hasInitializedMultiSelection = true;
      const moDraft = (appState.uiDrafts || {}).multiOpen;
      if (moDraft && Array.isArray(moDraft.profileIds)) {
        // 有草稿时恢复上次勾选，过滤掉已删除或已停用的配置
        const validSet = new Set(enabledProfiles.map((p) => p.id));
        moDraft.profileIds.forEach((id) => {
          if (validSet.has(id)) selectedMultiProfileIds.add(id);
        });
      } else {
        freeProfiles.forEach((p) => selectedMultiProfileIds.add(p.id));
      }
    } else {
      const validSet = new Set(enabledProfiles.map((p) => p.id));
      for (const id of Array.from(selectedMultiProfileIds)) {
        if (!validSet.has(id)) selectedMultiProfileIds.delete(id);
      }
    }

    if (!enabledProfiles.length) {
      listEl.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">暂无启用的内置配置，请在“内置库”添加或启用</div>`;
    } else {
      listEl.innerHTML = enabledProfiles.map((p) => {
        const isSelected = selectedMultiProfileIds.has(p.id);
        const isBusy = boundMap.has(p.id);
        return `
          <label class="multi-profile-item ${isSelected ? "selected" : ""}">
            <input type="checkbox" class="multi-chk" data-pid="${escapeHtml(p.id)}" ${isSelected ? "checked" : ""} />
            <div class="multi-profile-meta">
              <div class="multi-profile-name">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name || "未命名")}</span>
                <span class="tag-mini ${isBusy ? "busy" : "free"}">${isBusy ? "已开" : "空闲"}</span>
              </div>
              <div class="multi-profile-sub">${escapeHtml([p.employeeId, p.email].filter(Boolean).join(" · "))}</div>
            </div>
          </label>
        `;
      }).join("");

      listEl.querySelectorAll(".multi-chk").forEach((chk) => {
        chk.addEventListener("change", () => {
          const pid = chk.getAttribute("data-pid");
          if (chk.checked) selectedMultiProfileIds.add(pid);
          else selectedMultiProfileIds.delete(pid);
          updateMultiLaunchButtonText();
          chk.closest(".multi-profile-item").classList.toggle("selected", chk.checked);
          queueDraftSave(true);
        });
      });
    }

    $("chkOpenInBackground").checked = appState.settings.openTabsInBackground !== false;
    $("chkMultiUseMinimizedWindow").checked = Boolean(appState.settings.useMinimizedWindowForMultiOpen);
    updateMultiLaunchButtonText();
  }

  function updateMultiLaunchButtonText() {
    const btn = $("btnLaunchMultiTabs");
    const count = selectedMultiProfileIds.size;
    btn.textContent = `🚀 多开 ${count} 个页面`;
    btn.disabled = count === 0;
  }

  function buildBoundTabsHtml(compactMode) {
    const entries = Object.entries(appState.tabBindings || {});
    if (!entries.length) {
      return `<div class="empty-state">暂无已绑定页面</div>`;
    }

    const tabMap = new Map((appState.openTabs || []).map((t) => [String(t.id), t]));
    const profileMap = new Map((appState.profiles || []).map((p) => [p.id, p]));
    const activeTabId = appState.activeTab ? String(appState.activeTab.id) : "";

    entries.sort((a, b) => (a[1].boundAt || 0) - (b[1].boundAt || 0));

    return entries.map(([tabKey, binding]) => {
      const tabInfo = tabMap.get(tabKey);
      const profile = profileMap.get(binding.profileId);
      if (!tabInfo || !profile) return "";
      const pIdx = appState.profiles.findIndex((p) => p.id === profile.id) + 1;
      const report = binding.fillReport;
      const sub = binding.submitReport;
      const cd = (appState.tabCountdowns || {})[tabKey];
      const isCdActive = Boolean(cd && cd.active);
      const isCurrent = tabKey === activeTabId;

      let statusHtml = `<span class="status-pill neutral">⏳ 待填充</span>`;
      if (isCdActive) {
        const remSec = cd.targetAt ? Math.max(0, Math.ceil((cd.targetAt - Date.now()) / 1000)) : 0;
        statusHtml = cd.paused
          ? `<span class="status-pill neutral">⏸ 倒计时 ${formatDuration(remSec)}</span>`
          : `<span class="status-pill warning">⏳ 倒计时 ${formatDuration(remSec)}</span>`;
      } else if (sub && sub.status === "delay_waiting") {
        const remSec = sub.submitAt ? Math.max(0, Math.ceil((sub.submitAt - Date.now()) / 1000)) : 0;
        statusHtml = `<span class="status-pill matched">⏱ ${remSec}s 后提交</span>`;
      } else if (sub && sub.status === "submitted") {
        statusHtml = `<span class="status-pill matched">✅ 已提交</span>`;
      } else if (sub && sub.status === "cancelled") {
        statusHtml = `<span class="status-pill neutral">⏹ 已取消提交</span>`;
      } else if (sub && sub.status === "captcha_required") {
        statusHtml = `<span class="status-pill warning" title="${escapeHtml(sub.message || "")}">🔐 待验证</span>`;
      } else if (sub && sub.status === "submitting") {
        statusHtml = `<span class="status-pill matched">🚀 提交中...</span>`;
      } else if (sub && sub.status === "clicked") {
        statusHtml = `<span class="status-pill matched">⏳ 已点击提交</span>`;
      } else if (sub && (sub.status === "missing_required" || sub.status === "validation_error" || sub.status === "no_submit_button")) {
        statusHtml = `<span class="status-pill warning" title="${escapeHtml(sub.message || "")}">⚠ ${escapeHtml(sub.status === "missing_required" ? "缺必填项" : "提交受阻")}</span>`;
      } else if (report && report.filledCount > 0) {
        statusHtml = `<span class="status-pill matched">✓ 已填 ${report.filledCount}/${report.detectedCount || report.filledCount} 项</span>`;
      } else if (binding.scheduledHold) {
        statusHtml = `<span class="status-pill matched">🔥 已预热</span>`;
      } else if (binding.pendingAutoSubmit) {
        statusHtml = `<span class="status-pill neutral">🎯 待自动填提</span>`;
      } else if (report && report.detectedCount === 0) {
        statusHtml = `<span class="status-pill warning">未识别到输入框</span>`;
      }

      return `
        <div class="bound-tab-card ${isCurrent ? "is-current" : ""}">
          <div class="bound-tab-top">
            <div class="bound-tab-info">
              <div class="bound-tab-profile">
                <span class="badge-soft">#${pIdx}</span>
                <span>${escapeHtml(profile.name || "未命名")}</span>
                <span class="muted">${escapeHtml(profile.employeeId || "")}</span>
              </div>
              <div class="bound-tab-page" title="${escapeHtml(tabInfo.url)}">${escapeHtml(tabInfo.title || tabInfo.url)}</div>
            </div>
            ${statusHtml}
          </div>
          <div class="bound-tab-actions">
            <span class="muted">${escapeHtml((sub && sub.message) || profile.email || "无邮箱")}</span>
            <div class="btn-group">
              <button class="btn btn-xs ${sub && sub.status === "captcha_required" ? "btn-primary" : "btn-secondary"}" data-action="focus-tab" data-tabid="${tabKey}">${sub && sub.status === "captcha_required" ? "👉 去验证" : "跳转"}</button>
              ${isCdActive
                ? `<button class="btn btn-xs btn-primary" data-action="reload-tab" data-tabid="${tabKey}">刷新</button>
                   <button class="btn btn-xs btn-ghost" data-action="toggle-cd-tab" data-tabid="${tabKey}">${cd.paused ? "继续" : "暂停"}</button>`
                : (sub && sub.status === "delay_waiting")
                  ? `<button class="btn btn-xs btn-emerald" data-action="submit-tab" data-tabid="${tabKey}">立即提交</button>
                     <button class="btn btn-xs btn-ghost" data-action="cancel-submit-tab" data-tabid="${tabKey}">取消</button>`
                  : `<button class="btn btn-xs btn-primary" data-action="refill-tab" data-tabid="${tabKey}">重填</button>
                     ${!compactMode ? `<button class="btn btn-xs btn-emerald" data-action="submit-tab" data-tabid="${tabKey}">提交</button>` : ""}`
              }
              <button class="btn btn-xs btn-ghost" data-action="unbind-tab" data-tabid="${tabKey}">解绑</button>
              <button class="btn btn-xs btn-danger-ghost" data-action="close-tab" data-tabid="${tabKey}">关闭</button>
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  function wireBoundTabActions(container) {
    container.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.getAttribute("data-action");
        const tabId = Number(btn.getAttribute("data-tabid"));
        if (action === "focus-tab") {
          await sendBg({ type: "FOCUS_TAB", tabId });
        } else if (action === "refill-tab") {
          const res = await sendBg({ type: "TRIGGER_TAB_FILL", tabId, force: true });
          showToast(res && res.ok ? `已触发重填（${res.fillReport ? res.fillReport.filledCount : 0} 项）` : (res.error || "重填失败"), res && res.ok ? "success" : "error");
          await refreshState(false);
        } else if (action === "submit-tab") {
          const res = await sendBg({ type: "TRIGGER_TAB_SUBMIT", tabId, immediate: true });
          showToast(res && res.ok ? "已触发提交" : (res.error || "提交失败"), res && res.ok ? "success" : "error");
          await refreshState(false);
        } else if (action === "cancel-submit-tab") {
          await sendBg({ type: "CANCEL_TAB_AUTO_SUBMIT", tabId });
          showToast("已取消延时提交", "success");
          await refreshState(false);
        } else if (action === "reload-tab") {
          await sendBg({ type: "RELOAD_TAB_NOW", tabId });
          showToast("已刷新页面", "success");
        } else if (action === "toggle-cd-tab") {
          await sendBg({ type: "TOGGLE_TAB_COUNTDOWN_PAUSE", tabId });
          await refreshState(false);
        } else if (action === "unbind-tab") {
          await sendBg({ type: "UNBIND_TAB", tabId });
          await refreshState(false);
        } else if (action === "close-tab") {
          await sendBg({ type: "CLOSE_TAB", tabId });
          await refreshState(false);
        }
      });
    });
  }

  function renderBoundTabsSection() {
    const container = $("boundTabsList");
    const schedMonitor = $("schedBoundMonitor");
    const countEl = $("boundTabsCount");
    const entries = Object.entries(appState.tabBindings || {});
    countEl.textContent = String(entries.length);

    container.innerHTML = buildBoundTabsHtml(false);
    wireBoundTabActions(container);

    if (schedMonitor) {
      schedMonitor.innerHTML = buildBoundTabsHtml(true);
      wireBoundTabActions(schedMonitor);
    }
  }

  function renderScheduleSection() {
    const task = appState.scheduleTask || cloneDefaults().scheduleTask;
    const isArmed = Boolean(task.enabled && task.targetAt);

    if (!hasInitializedSchedForm) {
      hasInitializedSchedForm = true;
      // 待命中的任务优先显示；否则恢复草稿（若保存时间已过，保留用户设定的时分秒顺延到下一次）
      const sfDraft = (!isArmed && (appState.uiDrafts || {}).scheduleForm) || null;
      const pick = (draftVal, fallback) => (
        sfDraft && draftVal !== undefined && draftVal !== null && draftVal !== "" && !Number.isNaN(draftVal)
      ) ? draftVal : fallback;
      const schedDtValue =
        (sfDraft && resolveRestoredDateTimeLocal(sfDraft.targetTimeInput)) ||
        resolveRestoredDateTimeLocal(task.targetAt || task.targetTimeInput) ||
        toDateTimeLocalValue(new Date(Date.now() + 60000));
      $("schedDateTime").value = schedDtValue;
      const normMode = (task.mode === "active_tab" || task.mode === "refresh_bound_only") ? task.mode : "preopen_then_refresh";
      $("schedMode").value = pick(sfDraft && sfDraft.mode, normMode);
      $("schedPreOpenLeadSec").value = String(pick(sfDraft && sfDraft.preOpenLeadSec, (task.preOpenLeadSec !== undefined && task.preOpenLeadSec !== null ? task.preOpenLeadSec : 30)));
      $("schedUrlInput").value = pick(sfDraft && sfDraft.url, task.url || getDefaultLaunchUrl());
      $("schedOffsetMs").value = String(pick(sfDraft && sfDraft.offsetMs, task.offsetMs ?? 0));
      $("schedStaggerMs").value = String(pick(sfDraft && sfDraft.staggerMs, task.staggerMs ?? 0));
      $("schedAutoSubmit").checked = pick(sfDraft && sfDraft.autoSubmit, task.autoSubmit !== false);
      $("schedSubmitDelaySec").value = String(pick(sfDraft && sfDraft.submitDelaySec, (task.submitDelaySec !== undefined && task.submitDelaySec !== null ? task.submitDelaySec : ((appState.settings.autoSubmitDelayMs || 350) / 1000))));
      $("schedSubmitJitterSec").value = String(pick(sfDraft && sfDraft.submitJitterSec, task.submitJitterSec ?? 0));
      $("schedUseMinimizedWindow").checked = pick(sfDraft && sfDraft.useMinimizedWindow, task.useMinimizedWindow !== false);
      $("schedOpenInBackground").checked = pick(sfDraft && sfDraft.openInBackground, task.openInBackground !== false);
    }

    const modeVal = $("schedMode").value;
    $("schedUrlFieldWrap").classList.toggle("hidden", modeVal !== "preopen_then_refresh");
    $("schedPreOpenWrap").classList.toggle("hidden", modeVal !== "preopen_then_refresh");

    // Populate selectable target URLs from saved URL rules (+ active webpage if available)
    const schedUrlSelect = $("schedUrlRuleSelect");
    const schedUrlInput = $("schedUrlInput");
    if (schedUrlSelect && schedUrlInput) {
      const seenUrls = new Set();
      const options = [];
      for (const r of (appState.urlRules || [])) {
        const u = resolveRuleLaunchUrl(r);
        if (u && !seenUrls.has(u)) {
          seenUrls.add(u);
          options.push({ url: u, label: `${r.name || "自定义地址"} (${u})` });
        }
      }
      if (appState.activeTab && /^https?:\/\//i.test(appState.activeTab.url || "")) {
        const curUrl = appState.activeTab.url.split("#")[0];
        if (!seenUrls.has(curUrl)) {
          seenUrls.add(curUrl);
          options.push({ url: curUrl, label: `当前页面：${appState.activeTab.title || curUrl} (${curUrl})` });
        }
      }
      schedUrlSelect.innerHTML = options.map((o) =>
        `<option value="${escapeHtml(o.url)}">${escapeHtml(o.label)}</option>`
      ).join("") + `<option value="__custom__">自定义其他网址...</option>`;

      const curInputVal = (schedUrlInput.value || "").trim();
      const matchedOpt = options.find((o) => o.url === curInputVal);
      schedUrlSelect.value = matchedOpt ? curInputVal : "__custom__";
    }
    $("schedDelayBox").classList.toggle("hidden", !$("schedAutoSubmit").checked);

    const enabledProfiles = appState.profiles.filter((p) => p.enabled !== false);
    if (!hasInitializedSchedSelection) {
      hasInitializedSchedSelection = true;
      const sfDraft = (!isArmed && (appState.uiDrafts || {}).scheduleForm) || null;
      const savedIds = (sfDraft && Array.isArray(sfDraft.profileIds))
        ? sfDraft.profileIds
        : (Array.isArray(task.profileIds) && task.profileIds.length
          ? task.profileIds
          : enabledProfiles.map((p) => p.id));
      savedIds.forEach((id) => {
        if (appState.profiles.some((p) => p.id === id)) selectedSchedProfileIds.add(id);
      });
    } else {
      const validSet = new Set(appState.profiles.map((p) => p.id));
      for (const id of Array.from(selectedSchedProfileIds)) {
        if (!validSet.has(id)) selectedSchedProfileIds.delete(id);
      }
    }

    const listEl = $("schedProfileList");
    if (!enabledProfiles.length) {
      listEl.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">暂无启用的预设名单，请在“内置库”添加</div>`;
    } else {
      listEl.innerHTML = enabledProfiles.map((p) => {
        const isSel = selectedSchedProfileIds.has(p.id);
        return `
          <label class="multi-profile-item ${isSel ? "selected" : ""}">
            <input type="checkbox" class="sched-chk" data-pid="${escapeHtml(p.id)}" ${isSel ? "checked" : ""} />
            <div class="multi-profile-meta">
              <div class="multi-profile-name">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name || "未命名")}</span>
              </div>
              <div class="multi-profile-sub">${escapeHtml([p.employeeId, p.email].filter(Boolean).join(" · "))}</div>
            </div>
          </label>
        `;
      }).join("");

      listEl.querySelectorAll(".sched-chk").forEach((chk) => {
        chk.addEventListener("change", () => {
          const pid = chk.getAttribute("data-pid");
          if (chk.checked) selectedSchedProfileIds.add(pid);
          else selectedSchedProfileIds.delete(pid);
          chk.closest(".multi-profile-item").classList.toggle("selected", chk.checked);
          queueDraftSave(true);
        });
      });
    }

    const pill = $("schedStatusPill");
    const startBtn = $("btnStartSchedule");
    const cancelBtn = $("btnCancelSchedule");
    if (isArmed) {
      pill.textContent = task.preOpened ? "🔥 已预热·待刷新" : "⏰ 待命中";
      pill.className = "status-pill matched";
      startBtn.textContent = "🔄 更新定时";
      cancelBtn.classList.remove("hidden");
    } else if (task.status === "triggered") {
      pill.textContent = "✓ 已触发";
      pill.className = "status-pill matched";
      startBtn.textContent = "⏰ 启动定时";
      cancelBtn.classList.add("hidden");
    } else {
      pill.textContent = "未启动";
      pill.className = "status-pill neutral";
      startBtn.textContent = "⏰ 启动定时";
      cancelBtn.classList.add("hidden");
    }
    // 定时待命中后台会拒绝试跑（试跑会立即提交同一批页面并打断定时），这里提前说明原因
    $("btnRunScheduleNow").title = isArmed
      ? "定时待命中不能试跑（会打断定时），请先取消定时"
      : "立即执行一次刷新、填表与提交流程";

    const summaryEl = $("schedLastSummary");
    const lastTimeEl = $("schedLastRunTime");
    if (task.lastSummary) {
      summaryEl.classList.remove("hidden");
      summaryEl.textContent = task.lastSummary;
      lastTimeEl.textContent = task.lastRunAt ? `上次执行 ${formatClockTime(task.lastRunAt)}` : "";
    } else {
      summaryEl.classList.add("hidden");
      lastTimeEl.textContent = "";
    }

    updateScheduleClockDisplay();
  }

  function updateScheduleClockDisplay() {
    const task = appState.scheduleTask;
    const box = $("schedClockBox");
    const labelEl = $("schedClockLabel");
    const digitsEl = $("schedClockDigits");
    const subEl = $("schedClockSub");
    if (!box) return;

    if (task && task.enabled && task.targetAt) {
      const fireAt = Number(task.targetAt) + (Number(task.offsetMs) || 0);
      const remSec = Math.max(0, Math.ceil((fireAt - Date.now()) / 1000));
      box.classList.add("armed");
      labelEl.textContent = `距 ${formatClockTime(task.targetAt)} 剩余`;
      digitsEl.textContent = formatDuration(remSec, true);
      const lead = Number(task.preOpenLeadSec ?? 30);
      const stageDesc = task.mode === "preopen_then_refresh"
        ? (task.preOpened ? "网页已提前预热完毕，到点整点自动刷新" : (lead === 0 ? "到点直接打开" : (lead < 0 ? "即将提前打开预热" : `将提前 ${lead} 秒自动打开预热，到点刷新`)))
        : (task.mode === "active_tab" ? "到点刷新当前页" : "到点刷新全部已绑定页");
      subEl.textContent = `${stageDesc} · ${task.autoSubmit ? "填完自动提交" : "仅自动填写"}`;
    } else {
      box.classList.remove("armed");
      labelEl.textContent = task && task.status === "triggered" ? "定时已触发" : "未启动定时";
      digitsEl.textContent = "--:--:--";
      subEl.textContent = "设好时间启动，到点自动执行";
    }
  }

  function renderProfilesSection() {
    const listEl = $("profilesList");
    const query = ($("profileSearchInput").value || "").trim().toLowerCase();
    const boundMap = getBoundProfileTabMap();

    const filtered = appState.profiles.filter((p) => {
      if (!query) return true;
      return [p.name, p.employeeId, p.email, p.label].some((v) =>
        String(v || "").toLowerCase().includes(query)
      );
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state">没有匹配的内置配置，点击右上角“+ 新增内置”创建</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((p) => {
      const idx = appState.profiles.indexOf(p) + 1;
      const boundTabId = boundMap.get(p.id);
      const initials = (p.name || p.label || String(idx)).trim().slice(0, 2);

      return `
        <div class="profile-card ${p.enabled === false ? "disabled" : ""}">
          <div class="profile-top">
            <div class="avatar">${escapeHtml(initials)}</div>
            <div class="profile-main">
              <div class="profile-name-row">
                <span class="profile-name">#${idx} ${escapeHtml(p.name || "未命名")}</span>
                ${p.label ? `<span class="profile-remark">${escapeHtml(p.label)}</span>` : ""}
                <span class="tag-mini ${boundTabId ? "busy" : "free"}">${boundTabId ? `已绑标签#${boundTabId}` : "空闲"}</span>
              </div>
              <div class="profile-fields">
                ${p.employeeId ? `<span class="copyable" data-copy="${escapeHtml(p.employeeId)}" title="点击复制工号">工号: ${escapeHtml(p.employeeId)}</span>` : '<span class="muted">工号: 空</span>'}
                ${p.email ? `<span class="copyable" data-copy="${escapeHtml(p.email)}" title="点击复制邮箱">邮箱: ${escapeHtml(p.email)}</span>` : '<span class="muted">邮箱: 空</span>'}
              </div>
            </div>
            <label class="switch" title="是否启用参与自动分配与多开">
              <input type="checkbox" class="pf-enable-toggle" data-pid="${escapeHtml(p.id)}" ${p.enabled !== false ? "checked" : ""} />
              <span class="slider"></span>
            </label>
          </div>
          <div class="profile-bottom">
            <div class="btn-group">
              <button class="btn btn-xs btn-primary" data-pf-action="open-tab" data-pid="${escapeHtml(p.id)}">↗ 新开专属页</button>
              <button class="btn btn-xs btn-secondary" data-pf-action="bind-current" data-pid="${escapeHtml(p.id)}">📌 绑当前页</button>
            </div>
            <div class="btn-group">
              <button class="btn btn-xs btn-ghost" data-pf-action="edit" data-pid="${escapeHtml(p.id)}">编辑</button>
              <button class="btn btn-xs btn-danger-ghost" data-pf-action="delete" data-pid="${escapeHtml(p.id)}">删除</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-copy]").forEach((el) => {
      el.addEventListener("click", async () => {
        const val = el.getAttribute("data-copy");
        try {
          await navigator.clipboard.writeText(val);
          showToast("已复制：" + val, "success");
        } catch (_e) {
          showToast("复制失败", "error");
        }
      });
    });

    listEl.querySelectorAll(".pf-enable-toggle").forEach((chk) => {
      chk.addEventListener("change", async () => {
        const pid = chk.getAttribute("data-pid");
        const next = appState.profiles.map((p) => (p.id === pid ? { ...p, enabled: chk.checked } : p));
        await saveProfiles(next);
      });
    });

    listEl.querySelectorAll("[data-pf-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.getAttribute("data-pf-action");
        const pid = btn.getAttribute("data-pid");
        const profile = appState.profiles.find((p) => p.id === pid);
        if (!profile) return;

        if (action === "open-tab") {
          const url = ($("multiLaunchUrlInput").value || "").trim() || getDefaultLaunchUrl();
          const res = await sendBg({ type: "OPEN_PROFILE_TAB", profileId: pid, url, active: true });
          if (res && res.ok) {
            showToast(`已为 ${profile.name} 新开专属页面`, "success");
            await refreshState(false);
          } else {
            showToast((res && res.error) || "打开页面失败", "error");
          }
        } else if (action === "bind-current") {
          if (!appState.activeTab || !/^https?:\/\//i.test(appState.activeTab.url || "")) {
            showToast("当前标签页不支持填充", "error");
            return;
          }
          const res = await sendBg({
            type: "BIND_TAB_PROFILE",
            tabId: appState.activeTab.id,
            profileId: pid,
            fillNow: true
          });
          showToast(res && res.ok ? `已绑定并填写 ${profile.name}` : "绑定失败", res && res.ok ? "success" : "error");
          await refreshState(true);
        } else if (action === "edit") {
          openProfileForm(profile);
        } else if (action === "delete") {
          const next = appState.profiles.filter((p) => p.id !== pid);
          await saveProfiles(next);
          showToast("已删除内置配置", "success");
        }
      });
    });
  }

  function renderSettingsSection() {
    const rulesEl = $("urlRulesList");
    const matchLabels = {
      prefix: "前缀匹配",
      exact: "精确匹配",
      wildcard: "通配符",
      contains: "包含",
      regex: "正则"
    };

    if (!appState.urlRules.length) {
      rulesEl.innerHTML = `<div class="empty-state">暂无 URL 规则，点击“+ 添加 URL”新建</div>`;
    } else {
      rulesEl.innerHTML = appState.urlRules.map((r) => `
        <div class="rule-card">
          <div class="rule-top">
            <div class="rule-title-wrap">
              <div class="rule-name">
                <button class="star-btn ${r.isDefaultLaunch ? "active" : ""}" data-rule-action="default" data-rid="${escapeHtml(r.id)}" title="设为多开默认链接">${r.isDefaultLaunch ? "★" : "☆"}</button>
                <span>${escapeHtml(r.name || "未命名规则")}</span>
                <span class="badge-soft">${escapeHtml(matchLabels[r.matchType] || r.matchType)}</span>
              </div>
              <div class="rule-pattern" title="${escapeHtml(r.pattern)}">${escapeHtml(r.pattern)}</div>
            </div>
            <label class="switch">
              <input type="checkbox" class="rule-enable-toggle" data-rid="${escapeHtml(r.id)}" ${r.enabled ? "checked" : ""} />
              <span class="slider"></span>
            </label>
          </div>
          <div class="rule-bottom">
            <span class="muted">${r.isDefaultLaunch ? "默认多开网址" : (resolveRuleLaunchUrl(r) ? "可一键多开" : "仅匹配用")}</span>
            <div class="btn-group">
              <button class="btn btn-xs btn-ghost" data-rule-action="edit" data-rid="${escapeHtml(r.id)}">编辑</button>
              <button class="btn btn-xs btn-danger-ghost" data-rule-action="delete" data-rid="${escapeHtml(r.id)}">删除</button>
            </div>
          </div>
        </div>
      `).join("");

      rulesEl.querySelectorAll(".rule-enable-toggle").forEach((chk) => {
        chk.addEventListener("change", async () => {
          const rid = chk.getAttribute("data-rid");
          const next = appState.urlRules.map((r) => (r.id === rid ? { ...r, enabled: chk.checked } : r));
          await saveUrlRules(next);
        });
      });

      rulesEl.querySelectorAll("[data-rule-action]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const action = btn.getAttribute("data-rule-action");
          const rid = btn.getAttribute("data-rid");
          const rule = appState.urlRules.find((r) => r.id === rid);
          if (!rule) return;

          if (action === "default") {
            if (!resolveRuleLaunchUrl(rule)) {
              showToast("该规则未配置可打开的完整 URL，请先编辑填写“多开默认打开网址”", "error");
              return;
            }
            const next = appState.urlRules.map((r) => ({ ...r, isDefaultLaunch: r.id === rid }));
            currentLaunchUrlEdited = false;
            await saveUrlRules(next);
            showToast("已设为默认多开网址", "success");
          } else if (action === "edit") {
            openRuleForm(rule);
          } else if (action === "delete") {
            const next = appState.urlRules.filter((r) => r.id !== rid);
            await saveUrlRules(next);
            showToast("已删除 URL 规则", "success");
          }
        });
      });
    }

    const s = appState.settings;
    $("setAutoFillOnLoad").checked = s.autoFillOnLoad !== false;
    $("setAutoSubmitAfterFill").checked = Boolean(s.autoSubmitAfterFill);
    setInputValueIfIdle($("setAutoSubmitDelaySec"), String(Number(((s.autoSubmitDelayMs ?? 350) / 1000).toFixed(2))));
    $("setAutoSubmitJitterSec").value = String(Math.round((s.autoSubmitJitterMs ?? 0) / 1000));
    $("setRequireAllRequiredFilled").checked = s.requireAllRequiredFilled !== false;
    $("setAutoCheckPrivacyBox").checked = s.autoCheckPrivacyBox !== false;
    $("setAutoFocusCaptchaTab").checked = s.autoFocusCaptchaTab !== false;
    $("setSimulateHumanClick").checked = s.simulateHumanClick !== false;
    $("setDebugLogging").checked = s.debugLogging !== false;
    renderDebugLogsSection();
    $("setAutoEnterCountdown").checked = s.autoEnterCountdown !== false;
    $("setCountdownBufferMs").value = String(s.countdownBufferMs ?? 250);
    $("setAutoClickCoverStart").checked = s.autoClickCoverStart !== false;
    $("setBindStrategy").value = s.bindStrategy || "sequential";
    $("setStrictOneToOne").checked = s.strictOneToOne !== false;
    $("setAllowAllUrls").checked = Boolean(s.allowAllUrls);
    $("setShowFloatingPill").checked = s.showFloatingPill !== false;
    $("setObserveDynamicDom").checked = s.observeDynamicDom !== false;
    $("setFillDelayMs").value = String(s.fillDelayMs ?? 180);

    const defSelect = $("setDefaultProfileId");
    defSelect.innerHTML = appState.profiles.map((p, i) =>
      `<option value="${escapeHtml(p.id)}" ${p.id === s.defaultProfileId ? "selected" : ""}>#${i + 1} ${escapeHtml(p.name || "未命名")}</option>`
    ).join("");
    $("defaultProfileSettingRow").classList.toggle("hidden", s.bindStrategy !== "default");

    const kw = s.customKeywords || {};
    setInputValueIfIdle($("kwName"), (kw.name || []).join(", "));
    setInputValueIfIdle($("kwEmployeeId"), (kw.employeeId || []).join(", "));
    setInputValueIfIdle($("kwEmail"), (kw.email || []).join(", "));
  }

  function formatLogTimeShort(ts) {
    const d = new Date(ts || Date.now());
    const pad = (n, w) => String(n).padStart(w || 2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  }

  function renderDebugLogsSection() {
    const box = $("debugLogsBox");
    const cnt = $("debugLogCount");
    if (!box || !cnt) return;
    const logs = Array.isArray(appState.debugLogs) ? appState.debugLogs : [];
    cnt.textContent = `共 ${logs.length} 条`;
    if (!logs.length) {
      box.innerHTML = '<div style="color:#64748b;">暂无日志</div>';
      return;
    }
    const recent = logs.slice(-80).reverse();
    box.innerHTML = recent.map((item) => {
      const cls = item.level === "error" ? "log-error" : (item.level === "warn" ? "log-warn" : "");
      const tabTag = item.tabId ? `#T${item.tabId}` : "";
      return `<div class="log-line ${cls}"><span class="log-ts">[${formatLogTimeShort(item.ts)}]</span> <span class="log-scope">[${escapeHtml(item.scope || "日志")}${tabTag}]</span> ${escapeHtml(item.msg)}${item.detail ? `<span class="log-detail">${escapeHtml(item.detail)}</span>` : ""}</div>`;
    }).join("");
  }

  function syncLiveTickers() {
    const hasCd = Object.values(appState.tabCountdowns || {}).some((cd) => cd && cd.active);
    const hasDelaySub = Object.values(appState.tabBindings || {}).some((b) => b && b.submitReport && b.submitReport.status === "delay_waiting");
    const hasSched = Boolean(appState.scheduleTask && appState.scheduleTask.enabled && appState.scheduleTask.targetAt);
    if ((hasCd || hasDelaySub || hasSched) && !liveUiTicker) {
      liveUiTicker = setInterval(() => {
        renderGlobalScheduleBanner();
    renderRunnerWindowBar();
        updateScheduleClockDisplay();
        renderActiveCountdownBanner();
        renderBoundTabsSection();
      }, 1000);
    } else if (!hasCd && !hasDelaySub && !hasSched && liveUiTicker) {
      clearInterval(liveUiTicker);
      liveUiTicker = null;
    }
  }

  function renderAll() {
    applyTheme();
    updateHeaderBadges();
    renderGlobalScheduleBanner();
    renderActiveTabSection();
    renderMultiOpenSection();
    renderBoundTabsSection();
    renderScheduleSection();
    renderProfilesSection();
    renderSettingsSection();
    syncLiveTickers();
  }

  async function saveProfiles(nextProfiles) {
    const res = await sendBg({ type: "SAVE_PROFILES", profiles: nextProfiles });
    if (res && res.ok) {
      await refreshState(false);
    }
  }

  async function saveUrlRules(nextRules) {
    const res = await sendBg({ type: "SAVE_URL_RULES", urlRules: nextRules });
    if (res && res.ok) {
      await refreshState(false);
    }
  }

  async function saveSettings(partial) {
    const res = await sendBg({ type: "SAVE_SETTINGS", settings: partial });
    if (res && res.ok) {
      appState.settings = res.settings;
      renderAll();
    }
  }

  async function scanCurrentActiveTab() {
    if (!appState.activeTab || !/^https?:\/\//i.test(appState.activeTab.url || "")) {
      activeScanResult = null;
      renderDetectionChips();
      return;
    }
    const res = await sendBg({ type: "TRIGGER_TAB_SCAN", tabId: appState.activeTab.id });
    if (res && res.ok) {
      activeScanResult = res;
    } else {
      activeScanResult = { candidatesCount: 0, detections: [] };
    }
    renderActiveCountdownBanner();
    renderDetectionChips();
  }

  async function refreshState(withScan) {
    const res = await sendBg({ type: "GET_DASHBOARD_STATE" });
    if (res && res.ok) {
      const stale = $("staleSwBanner");
      if (stale) {
        stale.classList.toggle("hidden", res.swVersion === EXPECTED_SW_VERSION);
      }
      appState = res;
      restoreDraftUiOnce();
      renderAll();
      if (withScan) {
        await scanCurrentActiveTab();
      }
    }
  }

  // 合并短时间内的多次刷新请求：多开时每个页面的加载完成、后台的每次 STATE_UPDATED 都会请求刷新，
  // 逐个执行会变成对同一活动页的反复扫描和整页重绘。已排期的刷新不重置计时，只合并"是否需要扫描"。
  function scheduleRefresh(withScan, delayMs) {
    pendingRefreshScan = pendingRefreshScan || Boolean(withScan);
    if (refreshDebounceTimer) return;
    refreshDebounceTimer = setTimeout(async () => {
      refreshDebounceTimer = null;
      const scan = pendingRefreshScan;
      pendingRefreshScan = false;
      await refreshState(scan);
    }, delayMs === undefined ? 150 : delayMs);
  }

  // 表单草稿持久化：直接写入 chrome.storage.local，关闭弹窗时不受 Service Worker 通信中断影响。
  // 离散操作（勾选、下拉、按钮）立即落盘；文本输入短防抖并在 pagehide/visibilitychange 时强制落盘。
  function flushDraftSave() {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    if (draftsDirty) {
      persistDraftsNow();
    }
    if (delayInputSaveTimer) {
      clearTimeout(delayInputSaveTimer);
      delayInputSaveTimer = null;
      const delayEl = $("setAutoSubmitDelaySec");
      if (delayEl) {
        const sec = Math.max(0, Math.min(300, Number(delayEl.value) || 0));
        saveSettingsDirect({ autoSubmitDelayMs: Math.round(sec * 1000) });
      }
    }
    if (keywordsInputSaveTimer) {
      clearTimeout(keywordsInputSaveTimer);
      keywordsInputSaveTimer = null;
      saveKeywordsDirect();
    }
  }

  function queueDraftSave(immediate) {
    draftsDirty = true;
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    if (immediate) {
      persistDraftsNow();
      return;
    }
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null;
      persistDraftsNow();
    }, 120);
  }

  function collectDraftsPayload() {
    const multiOpen = {
      profileIds: appState.profiles.filter((p) => selectedMultiProfileIds.has(p.id)).map((p) => p.id),
      autoSubmit: $("chkMultiAutoSubmit").checked,
      submitDelaySec: Number($("multiSubmitDelaySec").value) || 0,
      submitJitterSec: Number($("multiSubmitJitterSec").value) || 0,
      launchUrl: ($("multiLaunchUrlInput").value || "").trim()
    };
    const rawPreLead = Number($("schedPreOpenLeadSec").value);
    const scheduleForm = {
      targetTimeInput: ($("schedDateTime").value || "").trim(),
      mode: $("schedMode").value,
      preOpenLeadSec: Number.isNaN(rawPreLead) ? 30 : rawPreLead,
      url: ($("schedUrlInput").value || "").trim(),
      offsetMs: Number($("schedOffsetMs").value) || 0,
      staggerMs: Number($("schedStaggerMs").value) || 0,
      autoSubmit: $("schedAutoSubmit").checked,
      submitDelaySec: Number($("schedSubmitDelaySec").value) || 0,
      submitJitterSec: Number($("schedSubmitJitterSec").value) || 0,
      useMinimizedWindow: $("schedUseMinimizedWindow").checked,
      openInBackground: $("schedOpenInBackground").checked,
      profileIds: appState.profiles.filter((p) => selectedSchedProfileIds.has(p.id)).map((p) => p.id)
    };
    return { multiOpen, scheduleForm };
  }

  async function persistDraftsNow() {
    if (!draftsRestored || !hasInitializedMultiSelection || !hasInitializedSchedForm || !hasInitializedSchedSelection) {
      return;
    }
    draftsDirty = false;
    try {
      const next = {
        ...(appState.uiDrafts && typeof appState.uiDrafts === "object" ? appState.uiDrafts : {}),
        ...collectDraftsPayload()
      };
      appState.uiDrafts = next;
      if (chrome.storage && chrome.storage.local) {
        await chrome.storage.local.set({ uiDrafts: next });
      } else {
        await sendBg({ type: "SAVE_UI_DRAFTS", drafts: next });
      }
    } catch (_e) {}
  }

  async function saveSettingsDirect(partial) {
    try {
      const merged = {
        ...(appState.settings || {}),
        ...partial,
        customKeywords: {
          ...((appState.settings && appState.settings.customKeywords) || {}),
          ...(partial.customKeywords || {})
        }
      };
      appState.settings = merged;
      if (chrome.storage && chrome.storage.local) {
        await chrome.storage.local.set({ settings: merged });
      }
      sendBg({ type: "SAVE_SETTINGS", settings: partial }).catch(() => {});
    } catch (_e) {}
  }

  function saveKeywordsDirect() {
    const splitList = (val) => val.split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
    return saveSettingsDirect({
      customKeywords: {
        name: splitList($("kwName").value),
        employeeId: splitList($("kwEmployeeId").value),
        email: splitList($("kwEmail").value)
      }
    });
  }

  // 首轮刷新后，把草稿里的多开选项恢复到未初始化的控件上
  function restoreDraftUiOnce() {
    if (draftsRestored) return;
    draftsRestored = true;
    const mo = (appState.uiDrafts || {}).multiOpen;
    if (!mo) return;
    if (typeof mo.autoSubmit === "boolean") {
      $("chkMultiAutoSubmit").checked = mo.autoSubmit;
      $("multiDelayBox").classList.toggle("hidden", !mo.autoSubmit);
    }
    if (mo.submitDelaySec !== undefined && mo.submitDelaySec !== null) {
      $("multiSubmitDelaySec").value = String(mo.submitDelaySec);
    }
    if (mo.submitJitterSec !== undefined && mo.submitJitterSec !== null) {
      $("multiSubmitJitterSec").value = String(mo.submitJitterSec);
    }
    if (mo.launchUrl) {
      $("multiLaunchUrlInput").value = mo.launchUrl;
      currentLaunchUrlEdited = true;
    }
  }

  function collectSchedulePayload(enabled) {
    const rawDt = ($("schedDateTime").value || "").trim();
    const parsedTs = rawDt ? new Date(rawDt).getTime() : NaN;
    const orderedIds = appState.profiles
      .filter((p) => selectedSchedProfileIds.has(p.id))
      .map((p) => p.id);

    return {
      enabled: Boolean(enabled),
      targetAt: Number.isNaN(parsedTs) ? null : parsedTs,
      targetTimeInput: rawDt,
      mode: $("schedMode").value,
      preOpenLeadSec: Number($("schedPreOpenLeadSec").value),
      url: ($("schedUrlInput").value || "").trim() || getDefaultLaunchUrl(),
      profileIds: orderedIds,
      autoSubmit: $("schedAutoSubmit").checked,
      submitDelaySec: Math.max(0, Number($("schedSubmitDelaySec").value) || 0),
      submitJitterSec: Math.max(0, Number($("schedSubmitJitterSec").value) || 0),
      offsetMs: Number($("schedOffsetMs").value) || 0,
      staggerMs: Number($("schedStaggerMs").value) || 0,
      useMinimizedWindow: $("schedUseMinimizedWindow").checked,
      openInBackground: $("schedOpenInBackground").checked
    };
  }

  function openProfileForm(profile) {
    $("importExportDrawer").classList.add("hidden");
    $("profileFormDrawer").classList.remove("hidden");
    if (profile) {
      $("profileFormTitle").textContent = "编辑内置配置";
      $("editProfileId").value = profile.id;
      $("pfName").value = profile.name || "";
      $("pfEmployeeId").value = profile.employeeId || "";
      $("pfEmail").value = profile.email || "";
      $("pfLabel").value = profile.label || "";
      $("pfEnabled").checked = profile.enabled !== false;
    } else {
      $("profileFormTitle").textContent = "新增内置配置";
      $("editProfileId").value = "";
      $("pfName").value = "";
      $("pfEmployeeId").value = "";
      $("pfEmail").value = "";
      $("pfLabel").value = "";
      $("pfEnabled").checked = true;
    }
    $("pfName").focus();
  }

  function openRuleForm(rule) {
    $("ruleFormDrawer").classList.remove("hidden");
    if (rule) {
      $("ruleFormTitle").textContent = "编辑 URL 规则";
      $("editRuleId").value = rule.id;
      $("rfName").value = rule.name || "";
      $("rfMatchType").value = rule.matchType || "prefix";
      $("rfPattern").value = rule.pattern || "";
      $("rfLaunchUrl").value = rule.launchUrl || "";
    } else {
      $("ruleFormTitle").textContent = "新增自定义 URL 规则";
      $("editRuleId").value = "";
      $("rfName").value = "";
      $("rfMatchType").value = "prefix";
      $("rfPattern").value = "";
      $("rfLaunchUrl").value = "";
    }
    $("rfName").focus();
  }

  function bindUiEvents() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + target));
      });
    });

    $("btnThemeToggle").addEventListener("click", async () => {
      const nextTheme = appState.settings.theme === "dark" ? "light" : "dark";
      await saveSettings({ theme: nextTheme });
    });

    $("btnOpenSidePanel").addEventListener("click", async () => {
      try {
        if (chrome.sidePanel && chrome.sidePanel.open) {
          const win = await chrome.windows.getCurrent();
          await chrome.sidePanel.open({ windowId: win.id });
          if (document.body.getAttribute("data-mode") === "popup") window.close();
        } else {
          showToast("当前浏览器版本不支持侧边栏 API", "error");
        }
      } catch (e) {
        showToast("打开侧边栏失败", "error");
      }
    });

    $("btnOpenDashboard").addEventListener("click", async () => {
      const url = chrome.runtime.getURL("src/ui/dashboard.html");
      const existing = (appState.openTabs || []).find((t) => t.url === url);
      if (existing) {
        await sendBg({ type: "FOCUS_TAB", tabId: existing.id });
      } else {
        await chrome.tabs.create({ url });
      }
      if (document.body.getAttribute("data-mode") === "popup") window.close();
    });

    const reloadExtBtn = $("btnReloadExtensionNow");
    if (reloadExtBtn) {
      reloadExtBtn.addEventListener("click", () => {
        showToast("正在重载扩展后台服务...", "success");
        setTimeout(() => {
          chrome.runtime.reload();
        }, 120);
      });
    }

    $("btnShowRunnerWin").addEventListener("click", async () => {
      await sendBg({ type: "SHOW_RUNNER_WINDOW" });
      await refreshState(false);
    });
    $("btnMinRunnerWin").addEventListener("click", async () => {
      await sendBg({ type: "MINIMIZE_RUNNER_WINDOW" });
      await refreshState(false);
    });
    $("btnCloseRunnerWin").addEventListener("click", async () => {
      await sendBg({ type: "CLOSE_RUNNER_WINDOW" });
      showToast("已关闭独立后台窗口", "success");
      await refreshState(false);
    });

    $("btnGlobalCancelSchedule").addEventListener("click", async () => {
      await sendBg({ type: "CANCEL_SCHEDULE_TASK" });
      showToast("已取消定时任务", "success");
      await refreshState(false);
    });

    $("btnAddCurrentUrl").addEventListener("click", async () => {
      if (!appState.activeTab) return;
      const res = await sendBg({
        type: "ADD_CURRENT_URL_RULE",
        url: appState.activeTab.url,
        name: appState.activeTab.title || "自定义页面"
      });
      if (res && res.ok) {
        showToast("已将该网址加入自定义 URL 规则", "success");
        await refreshState(false);
      } else {
        showToast((res && res.error) || "添加失败", "error");
      }
    });

    $("activeTabProfileSelect").addEventListener("change", async (e) => {
      if (!appState.activeTab) return;
      const pid = e.target.value;
      if (!pid) {
        await sendBg({ type: "UNBIND_TAB", tabId: appState.activeTab.id });
        showToast("已解除当前页面绑定", "success");
      } else {
        await sendBg({
          type: "BIND_TAB_PROFILE",
          tabId: appState.activeTab.id,
          profileId: pid,
          fillNow: true
        });
        showToast("已切换绑定并自动填充", "success");
      }
      await refreshState(true);
    });

    $("btnUnbindActive").addEventListener("click", async () => {
      if (!appState.activeTab) return;
      await sendBg({ type: "UNBIND_TAB", tabId: appState.activeTab.id });
      showToast("已解绑当前页面", "success");
      await refreshState(false);
    });

    async function handleActiveFill(autoSubmit) {
      if (!appState.activeTab || !/^https?:\/\//i.test(appState.activeTab.url || "")) {
        showToast("请在网页标签页中使用智能填写", "error");
        return;
      }
      const selectedId = $("activeTabProfileSelect").value;
      const existingBinding = appState.tabBindings[String(appState.activeTab.id)];

      if (!existingBinding) {
        const pickId = selectedId ||
          (appState.profiles.find((p) => p.enabled !== false) || appState.profiles[0] || {}).id;
        if (!pickId) {
          showToast("请先在内置库添加配置", "error");
          return;
        }
        const res = await sendBg({
          type: "BIND_TAB_PROFILE",
          tabId: appState.activeTab.id,
          profileId: pickId,
          fillNow: true,
          autoSubmit
        });
        const filled = res && res.fillRes && res.fillRes.fillReport ? res.fillRes.fillReport.filledCount : 0;
        showToast(res && res.ok ? `已填写 ${filled} 项${autoSubmit ? "并自动提交" : ""}` : (res.error || "填充失败"), res && res.ok ? "success" : "error");
      } else {
        const res = await sendBg({
          type: "TRIGGER_TAB_FILL",
          tabId: appState.activeTab.id,
          force: true,
          autoSubmit
        });
        const filled = res && res.fillReport ? res.fillReport.filledCount : 0;
        showToast(res && res.ok ? `已填写 ${filled} 项${autoSubmit ? "并自动提交" : ""}` : (res.error || "填充失败"), res && res.ok ? "success" : "error");
      }
      await refreshState(true);
    }

    $("btnFillActiveNow").addEventListener("click", () => handleActiveFill(false));
    $("btnFillAndSubmitActive").addEventListener("click", () => handleActiveFill(true));

    $("btnClearActive").addEventListener("click", async () => {
      if (!appState.activeTab) return;
      const res = await sendBg({ type: "CLEAR_TAB_FIELDS", tabId: appState.activeTab.id });
      showToast(res && res.ok ? `已清空 ${res.clearedCount || 0} 个自动填字段` : "清空失败", res && res.ok ? "success" : "error");
      await scanCurrentActiveTab();
    });

    $("btnRescanActive").addEventListener("click", async () => {
      await scanCurrentActiveTab();
      showToast("已完成字段重新扫描", "success");
    });

    $("btnToggleActiveCountdown").addEventListener("click", async () => {
      if (!appState.activeTab) return;
      await sendBg({ type: "TOGGLE_TAB_COUNTDOWN_PAUSE", tabId: appState.activeTab.id });
      await refreshState(false);
    });
    $("btnReloadActiveNow").addEventListener("click", async () => {
      if (!appState.activeTab) return;
      await sendBg({ type: "RELOAD_TAB_NOW", tabId: appState.activeTab.id });
      showToast("已刷新当前页面", "success");
    });

    $("multiLaunchRuleSelect").addEventListener("change", (e) => {
      if (e.target.value !== "__custom__") {
        $("multiLaunchUrlInput").value = e.target.value;
        currentLaunchUrlEdited = true;
      } else {
        $("multiLaunchUrlInput").focus();
      }
      queueDraftSave(true);
    });
    $("multiLaunchUrlInput").addEventListener("input", () => {
      currentLaunchUrlEdited = true;
      const val = ($("multiLaunchUrlInput").value || "").trim();
      const sel = $("multiLaunchRuleSelect");
      const hasMatch = Array.from(sel.options).some((o) => o.value === val && o.value !== "__custom__");
      sel.value = hasMatch ? val : "__custom__";
      queueDraftSave(false);
    });
    $("multiLaunchUrlInput").addEventListener("change", () => queueDraftSave(true));

    $("btnSelectFreeProfiles").addEventListener("click", () => {
      const boundMap = getBoundProfileTabMap();
      selectedMultiProfileIds.clear();
      appState.profiles.filter((p) => p.enabled !== false && !boundMap.has(p.id)).forEach((p) => selectedMultiProfileIds.add(p.id));
      renderMultiOpenSection();
      queueDraftSave(true);
    });
    $("btnSelectAllProfiles").addEventListener("click", () => {
      selectedMultiProfileIds.clear();
      appState.profiles.filter((p) => p.enabled !== false).forEach((p) => selectedMultiProfileIds.add(p.id));
      renderMultiOpenSection();
      queueDraftSave(true);
    });
    $("btnSelectNoneProfiles").addEventListener("click", () => {
      selectedMultiProfileIds.clear();
      renderMultiOpenSection();
      queueDraftSave(true);
    });

    $("chkOpenInBackground").addEventListener("change", async (e) => {
      await saveSettings({ openTabsInBackground: e.target.checked });
    });
    $("chkMultiUseMinimizedWindow").addEventListener("change", async (e) => {
      await saveSettings({ useMinimizedWindowForMultiOpen: e.target.checked });
    });

    $("chkMultiAutoSubmit").addEventListener("change", (e) => {
      $("multiDelayBox").classList.toggle("hidden", !e.target.checked);
      queueDraftSave(true);
    });

    document.querySelectorAll("[data-multi-delay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("multiSubmitDelaySec").value = btn.getAttribute("data-multi-delay");
        queueDraftSave(true);
      });
    });
    $("multiSubmitDelaySec").addEventListener("input", () => queueDraftSave(false));
    $("multiSubmitDelaySec").addEventListener("change", () => queueDraftSave(true));
    $("multiSubmitJitterSec").addEventListener("change", () => queueDraftSave(true));

    $("schedAutoSubmit").addEventListener("change", (e) => {
      $("schedDelayBox").classList.toggle("hidden", !e.target.checked);
      queueDraftSave(true);
    });

    document.querySelectorAll("[data-sched-delay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("schedSubmitDelaySec").value = btn.getAttribute("data-sched-delay");
        queueDraftSave(true);
      });
    });
    $("schedSubmitDelaySec").addEventListener("input", () => queueDraftSave(false));
    $("schedSubmitDelaySec").addEventListener("change", () => queueDraftSave(true));
    $("schedSubmitJitterSec").addEventListener("change", () => queueDraftSave(true));
    $("schedUseMinimizedWindow").addEventListener("change", () => queueDraftSave(true));
    $("schedOpenInBackground").addEventListener("change", () => queueDraftSave(true));

    $("btnLaunchMultiTabs").addEventListener("click", async () => {
      const url = ($("multiLaunchUrlInput").value || "").trim();
      const orderedIds = appState.profiles
        .filter((p) => selectedMultiProfileIds.has(p.id))
        .map((p) => p.id);
      if (!orderedIds.length) {
        showToast("请先勾选至少 1 个内置配置", "error");
        return;
      }
      const multiAuto = $("chkMultiAutoSubmit").checked;
      const res = await sendBg({
        type: "OPEN_MULTI_TABS",
        url,
        profileIds: orderedIds,
        openInBackground: $("chkOpenInBackground").checked,
        useMinimizedWindow: $("chkMultiUseMinimizedWindow").checked,
        autoSubmit: multiAuto,
        submitDelayMs: multiAuto ? Math.max(0, Math.round((Number($("multiSubmitDelaySec").value) || 0) * 1000)) : undefined,
        submitJitterMs: multiAuto ? Math.max(0, Math.round((Number($("multiSubmitJitterSec").value) || 0) * 1000)) : undefined
      });
      if (res && res.ok) {
        showToast(`已成功多开 ${res.createdTabs.length} 个页面并一对一绑定`, "success");
        await refreshState(false);
      } else {
        showToast((res && res.error) || "多开失败", "error");
      }
    });

    $("btnRefillAllBound").addEventListener("click", async () => {
      const tabIds = Object.keys(appState.tabBindings || {}).map(Number);
      if (!tabIds.length) return;
      for (const tabId of tabIds) {
        await sendBg({ type: "TRIGGER_TAB_FILL", tabId, force: true });
      }
      showToast(`已通知 ${tabIds.length} 个已绑定页面重新填充`, "success");
      await refreshState(false);
    });

    $("btnUnbindAll").addEventListener("click", async () => {
      await sendBg({ type: "UNBIND_ALL_TABS" });
      showToast("已解除全部页面绑定", "success");
      await refreshState(false);
    });

    async function handleCloseAllOpened() {
      const res = await sendBg({ type: "CLOSE_ALL_OPENED_TABS" });
      if (res && res.ok) {
        const n = Number(res.closedTabs || 0);
        if (n > 0 || res.closedWindow) {
          showToast(`已一键关闭 ${n} 个已打开页面${res.closedWindow ? "及后台窗口" : ""}`, "success");
        } else {
          showToast("当前没有可关闭的已打开窗口", "info");
        }
        await refreshState(false);
      } else {
        showToast((res && res.error) || "一键关闭失败", "error");
      }
    }

    const closeAllBtn = $("btnCloseAllOpened");
    if (closeAllBtn) closeAllBtn.addEventListener("click", handleCloseAllOpened);
    const schedCloseAllBtn = $("btnSchedCloseAllOpened");
    if (schedCloseAllBtn) schedCloseAllBtn.addEventListener("click", handleCloseAllOpened);

    // Schedule controls
    $("schedDateTime").addEventListener("input", () => queueDraftSave(false));
    $("schedDateTime").addEventListener("change", () => queueDraftSave(true));

    document.querySelectorAll("[data-quick-sec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const secs = Number(btn.getAttribute("data-quick-sec")) || 10;
        $("schedDateTime").value = toDateTimeLocalValue(new Date(Date.now() + secs * 1000));
        queueDraftSave(true);
      });
    });

    document.querySelectorAll("[data-quick-align]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const align = btn.getAttribute("data-quick-align");
        const d = new Date();
        if (align === "minute") {
          d.setSeconds(0, 0);
          d.setMinutes(d.getMinutes() + 1);
        } else if (align === "hour") {
          d.setMinutes(0, 0, 0);
          d.setHours(d.getHours() + 1);
        }
        $("schedDateTime").value = toDateTimeLocalValue(d);
        queueDraftSave(true);
      });
    });

    $("schedUrlRuleSelect").addEventListener("change", (e) => {
      if (e.target.value !== "__custom__") {
        $("schedUrlInput").value = e.target.value;
      } else {
        $("schedUrlInput").focus();
      }
      queueDraftSave(true);
    });

    $("schedUrlInput").addEventListener("input", () => {
      const val = ($("schedUrlInput").value || "").trim();
      const sel = $("schedUrlRuleSelect");
      const hasMatch = Array.from(sel.options).some((o) => o.value === val && o.value !== "__custom__");
      sel.value = hasMatch ? val : "__custom__";
      queueDraftSave(false);
    });
    $("schedUrlInput").addEventListener("change", () => queueDraftSave(true));

    $("schedMode").addEventListener("change", () => {
      const isPreOpen = $("schedMode").value === "preopen_then_refresh";
      $("schedUrlFieldWrap").classList.toggle("hidden", !isPreOpen);
      $("schedPreOpenWrap").classList.toggle("hidden", !isPreOpen);
      queueDraftSave(true);
    });
    $("schedPreOpenLeadSec").addEventListener("change", () => queueDraftSave(true));
    $("schedOffsetMs").addEventListener("change", () => queueDraftSave(true));
    $("schedStaggerMs").addEventListener("change", () => queueDraftSave(true));

    $("btnPreOpenNow").addEventListener("click", async () => {
      await persistDraftsNow();
      const payload = collectSchedulePayload(Boolean(appState.scheduleTask && appState.scheduleTask.enabled));
      const res = await sendBg({ type: "PREOPEN_SCHEDULE_NOW", scheduleTask: payload });
      if (res && res.ok) {
        showToast(res.summary || "已提前打开预热页面", "success");
      } else {
        showToast((res && res.error) || "预打开失败", "error");
      }
      await refreshState(false);
    });

    $("btnSchedSelectAll").addEventListener("click", () => {
      selectedSchedProfileIds.clear();
      appState.profiles.filter((p) => p.enabled !== false).forEach((p) => selectedSchedProfileIds.add(p.id));
      renderScheduleSection();
      queueDraftSave(true);
    });

    $("btnSchedSelectNone").addEventListener("click", () => {
      selectedSchedProfileIds.clear();
      renderScheduleSection();
      queueDraftSave(true);
    });

    $("btnStartSchedule").addEventListener("click", async () => {
      await persistDraftsNow();
      const payload = collectSchedulePayload(true);
      const res = await sendBg({ type: "SAVE_SCHEDULE_TASK", scheduleTask: payload });
      if (res && res.ok) {
        showToast(`定时任务已启动（${formatClockTime(payload.targetAt)}）`, "success");
        await refreshState(false);
      } else {
        showToast((res && res.error) || "启动定时任务失败", "error");
      }
    });

    $("btnCancelSchedule").addEventListener("click", async () => {
      await sendBg({ type: "CANCEL_SCHEDULE_TASK" });
      showToast("已取消定时任务", "success");
      await refreshState(false);
    });

    $("btnRunScheduleNow").addEventListener("click", async () => {
      await persistDraftsNow();
      const payload = collectSchedulePayload(false);
      const res = await sendBg({ type: "RUN_SCHEDULE_NOW", scheduleTask: payload });
      if (res && res.ok) {
        showToast(res.summary || "已立即执行定时任务", "success");
      } else {
        showToast((res && (res.summary || res.error)) || "执行失败", "error");
      }
      await refreshState(false);
    });

    // Profiles management
    $("profileSearchInput").addEventListener("input", () => renderProfilesSection());
    $("btnToggleNewProfile").addEventListener("click", () => openProfileForm(null));
    $("btnCancelProfileForm").addEventListener("click", () => $("profileFormDrawer").classList.add("hidden"));

    $("btnSaveProfileForm").addEventListener("click", async () => {
      const id = $("editProfileId").value;
      const name = $("pfName").value.trim();
      const employeeId = $("pfEmployeeId").value.trim();
      const email = $("pfEmail").value.trim();
      const label = $("pfLabel").value.trim();
      const enabled = $("pfEnabled").checked;

      if (!name && !employeeId && !email) {
        showToast("请至少填写姓名、工号或邮箱中的一项", "error");
        return;
      }

      let nextProfiles;
      if (id) {
        nextProfiles = appState.profiles.map((p) =>
          p.id === id ? { ...p, name, employeeId, email, label, enabled } : p
        );
      } else {
        const newProfile = {
          id: "pf-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          label,
          name,
          employeeId,
          email,
          enabled,
          builtin: false
        };
        nextProfiles = [...appState.profiles, newProfile];
        if (enabled) {
          selectedMultiProfileIds.add(newProfile.id);
          selectedSchedProfileIds.add(newProfile.id);
        }
      }

      $("profileFormDrawer").classList.add("hidden");
      await saveProfiles(nextProfiles);
      showToast(id ? "配置已更新" : "已新增内置配置", "success");
    });

    $("btnToggleImportDrawer").addEventListener("click", () => {
      $("profileFormDrawer").classList.add("hidden");
      $("importExportDrawer").classList.toggle("hidden");
    });
    $("btnCloseImportDrawer").addEventListener("click", () => $("importExportDrawer").classList.add("hidden"));

    $("btnRunBulkImport").addEventListener("click", async () => {
      const raw = ($("bulkImportText").value || "").trim();
      if (!raw) {
        showToast("请先粘贴要导入的内容", "error");
        return;
      }
      const imported = [];
      if (raw.startsWith("[")) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach((item, i) => {
              if (item && (item.name || item.employeeId || item.email)) {
                imported.push({
                  id: "pf-" + Date.now() + "-" + i,
                  name: String(item.name || "").trim(),
                  employeeId: String(item.employeeId || "").trim(),
                  email: String(item.email || "").trim(),
                  label: String(item.label || "").trim(),
                  enabled: item.enabled !== false,
                  builtin: false
                });
              }
            });
          }
        } catch (_e) {}
      }

      if (!imported.length) {
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        lines.forEach((line, i) => {
          const cols = line.split(/[\t,，;；]+|\s{2,}/).map((c) => c.trim());
          const parts = cols.length === 1 ? line.split(/\s+/) : cols;
          const name = parts[0] || "";
          const employeeId = parts[1] || "";
          const email = parts[2] || "";
          const label = parts[3] || "";
          if (name || employeeId || email) {
            imported.push({
              id: "pf-" + Date.now() + "-" + i + "-" + Math.random().toString(36).slice(2, 5),
              name,
              employeeId,
              email,
              label,
              enabled: true,
              builtin: false
            });
          }
        });
      }

      if (!imported.length) {
        showToast("未解析出有效记录，请检查格式", "error");
        return;
      }
      const next = [...appState.profiles, ...imported];
      imported.forEach((p) => {
        selectedMultiProfileIds.add(p.id);
        selectedSchedProfileIds.add(p.id);
      });
      $("bulkImportText").value = "";
      $("importExportDrawer").classList.add("hidden");
      await saveProfiles(next);
      showToast(`成功导入 ${imported.length} 条内置配置`, "success");
    });

    $("btnExportCsv").addEventListener("click", () => {
      const header = "姓名,工号,邮箱,备注,启用\n";
      const rows = appState.profiles.map((p) =>
        [p.name, p.employeeId, p.email, p.label, p.enabled !== false ? "是" : "否"]
          .map((v) => `"${String(v || "").replace(/"/g, '""')}"`)
          .join(",")
      ).join("\n");
      downloadTextFile("wjx-profiles.csv", "\uFEFF" + header + rows, "text/csv;charset=utf-8");
    });

    $("btnExportJson").addEventListener("click", () => {
      downloadTextFile("wjx-profiles.json", JSON.stringify(appState.profiles, null, 2), "application/json");
    });

    $("btnResetDefaultProfiles").addEventListener("click", async () => {
      const defs = cloneDefaults().profiles;
      await saveProfiles(defs);
      showToast("已恢复默认示例配置", "success");
    });

    // URL rules form
    $("btnToggleNewRule").addEventListener("click", () => openRuleForm(null));
    $("btnCancelRuleForm").addEventListener("click", () => $("ruleFormDrawer").classList.add("hidden"));

    $("btnSaveRuleForm").addEventListener("click", async () => {
      const id = $("editRuleId").value;
      const name = $("rfName").value.trim() || "自定义规则";
      const matchType = $("rfMatchType").value;
      const pattern = $("rfPattern").value.trim();
      const launchUrl = $("rfLaunchUrl").value.trim();

      if (!pattern) {
        showToast("请填写目标 URL 或匹配表达式", "error");
        return;
      }

      let nextRules;
      if (id) {
        nextRules = appState.urlRules.map((r) =>
          r.id === id ? { ...r, name, matchType, pattern, launchUrl } : r
        );
      } else {
        const newRule = {
          id: "rule-" + Date.now(),
          name,
          matchType,
          pattern,
          launchUrl,
          enabled: true,
          isDefaultLaunch: false,
          builtin: false
        };
        nextRules = [newRule, ...appState.urlRules];
      }

      $("ruleFormDrawer").classList.add("hidden");
      await saveUrlRules(nextRules);
      showToast(id ? "规则已更新" : "已添加自定义 URL 规则", "success");
    });

    // Settings toggles
    $("setAutoFillOnLoad").addEventListener("change", (e) => saveSettings({ autoFillOnLoad: e.target.checked }));
    $("setAutoSubmitAfterFill").addEventListener("change", (e) => saveSettings({ autoSubmitAfterFill: e.target.checked }));
    $("setAutoSubmitDelaySec").addEventListener("input", (e) => {
      if (delayInputSaveTimer) clearTimeout(delayInputSaveTimer);
      const rawVal = e.target.value;
      delayInputSaveTimer = setTimeout(() => {
        delayInputSaveTimer = null;
        const sec = Math.max(0, Math.min(300, Number(rawVal) || 0));
        saveSettingsDirect({ autoSubmitDelayMs: Math.round(sec * 1000) });
      }, 200);
    });
    $("setAutoSubmitDelaySec").addEventListener("change", (e) => {
      if (delayInputSaveTimer) { clearTimeout(delayInputSaveTimer); delayInputSaveTimer = null; }
      const sec = Math.max(0, Math.min(300, Number(e.target.value) || 0));
      saveSettings({ autoSubmitDelayMs: Math.round(sec * 1000) });
    });
    document.querySelectorAll("[data-set-delay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = Number(btn.getAttribute("data-set-delay")) || 0;
        $("setAutoSubmitDelaySec").value = String(sec);
        saveSettings({ autoSubmitDelayMs: Math.round(sec * 1000) });
      });
    });
    $("setAutoSubmitJitterSec").addEventListener("change", (e) => {
      const sec = Math.max(0, Number(e.target.value) || 0);
      saveSettings({ autoSubmitJitterMs: Math.round(sec * 1000) });
    });
    $("setRequireAllRequiredFilled").addEventListener("change", (e) => saveSettings({ requireAllRequiredFilled: e.target.checked }));
    $("setAutoCheckPrivacyBox").addEventListener("change", (e) => saveSettings({ autoCheckPrivacyBox: e.target.checked }));
    $("setAutoFocusCaptchaTab").addEventListener("change", (e) => saveSettings({ autoFocusCaptchaTab: e.target.checked }));
    $("setSimulateHumanClick").addEventListener("change", (e) => saveSettings({ simulateHumanClick: e.target.checked }));
    $("setDebugLogging").addEventListener("change", (e) => saveSettings({ debugLogging: e.target.checked }));

    $("btnRefreshLogs").addEventListener("click", async () => {
      await refreshState(false);
      showToast("日志已刷新", "success");
    });

    $("btnCopyLogs").addEventListener("click", async () => {
      const logs = Array.isArray(appState.debugLogs) ? appState.debugLogs : [];
      if (!logs.length) {
        showToast("暂无日志可复制", "error");
        return;
      }
      const text = logs.map((item) =>
        `[${formatLogTimeShort(item.ts)}] [${item.scope || "日志"}${item.tabId ? "#T" + item.tabId : ""}] [${item.level || "info"}] ${item.msg}${item.detail ? " " + item.detail : ""}`
      ).join("\n");
      try {
        await navigator.clipboard.writeText(text);
        showToast(`已复制 ${logs.length} 条日志`, "success");
      } catch (_e) {
        showToast("复制失败", "error");
      }
    });

    $("btnClearLogs").addEventListener("click", async () => {
      await sendBg({ type: "CLEAR_DEBUG_LOGS" });
      await refreshState(false);
      showToast("已清空运行日志", "success");
    });
    $("setAutoEnterCountdown").addEventListener("change", (e) => saveSettings({ autoEnterCountdown: e.target.checked }));
    $("setCountdownBufferMs").addEventListener("change", (e) => saveSettings({ countdownBufferMs: Number(e.target.value) }));
    $("setAutoClickCoverStart").addEventListener("change", (e) => saveSettings({ autoClickCoverStart: e.target.checked }));
    $("setBindStrategy").addEventListener("change", (e) => saveSettings({ bindStrategy: e.target.value }));
    $("setDefaultProfileId").addEventListener("change", (e) => saveSettings({ defaultProfileId: e.target.value }));
    $("setStrictOneToOne").addEventListener("change", (e) => saveSettings({ strictOneToOne: e.target.checked }));
    $("setAllowAllUrls").addEventListener("change", (e) => saveSettings({ allowAllUrls: e.target.checked }));
    $("setShowFloatingPill").addEventListener("change", (e) => saveSettings({ showFloatingPill: e.target.checked }));
    $("setObserveDynamicDom").addEventListener("change", (e) => saveSettings({ observeDynamicDom: e.target.checked }));
    $("setFillDelayMs").addEventListener("change", (e) => saveSettings({ fillDelayMs: Number(e.target.value) }));

    const scheduleKeywordsSave = () => {
      if (keywordsInputSaveTimer) clearTimeout(keywordsInputSaveTimer);
      keywordsInputSaveTimer = setTimeout(() => {
        keywordsInputSaveTimer = null;
        saveKeywordsDirect();
      }, 250);
    };
    $("kwName").addEventListener("input", scheduleKeywordsSave);
    $("kwEmployeeId").addEventListener("input", scheduleKeywordsSave);
    $("kwEmail").addEventListener("input", scheduleKeywordsSave);

    $("btnSaveKeywords").addEventListener("click", async () => {
      if (keywordsInputSaveTimer) { clearTimeout(keywordsInputSaveTimer); keywordsInputSaveTimer = null; }
      const splitList = (val) => val.split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
      await saveSettings({
        customKeywords: {
          name: splitList($("kwName").value),
          employeeId: splitList($("kwEmployeeId").value),
          email: splitList($("kwEmail").value)
        }
      });
      showToast("智能识别词库已保存", "success");
    });
  }

  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "STATE_UPDATED") {
      scheduleRefresh(false);
    }
  });

  if (chrome.tabs && chrome.tabs.onActivated) {
    chrome.tabs.onActivated.addListener(() => scheduleRefresh(true, 0));
  }
  if (chrome.tabs && chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, info) => {
      if (info.status !== "complete") return;
      // 只有活动页加载完成才需要重新扫描字段；其余页面（多开的填报页）只刷新状态
      const isActive = Boolean(appState.activeTab) && tabId === appState.activeTab.id;
      scheduleRefresh(isActive, isActive ? 0 : 150);
    });
  }
  if (chrome.tabs && chrome.tabs.onRemoved) {
    chrome.tabs.onRemoved.addListener(() => refreshState(false));
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushDraftSave();
  });
  window.addEventListener("pagehide", flushDraftSave);

  document.addEventListener("DOMContentLoaded", async () => {
    bindUiEvents();
    await refreshState(true);
  });
})();
