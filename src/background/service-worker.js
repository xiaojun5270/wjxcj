importScripts("../shared/defaults.js", "../shared/url-matcher.js");

const { cloneDefaults } = self.WJXDefaults;
const { findMatchingRule, normalizeHttpInput } = self.WJXUrlMatcher;

let lockChain = Promise.resolve();
function withLock(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.catch(() => {});
  return run;
}

const countdownTimers = new Map();
const lastReloadAt = new Map();
let schedulePrecisionTimer = null;
let schedulePreOpenTimer = null;
let scheduleExecuting = false;
let preOpeningInProgress = false;
let debugLoggingEnabled = true;

function formatLogTs(ts) {
  const d = new Date(ts || Date.now());
  const pad = (n, w) => String(n).padStart(w || 2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

async function appendDebugLog(entry) {
  if (!debugLoggingEnabled) return;
  try {
    const data = await chrome.storage.session.get(["debugLogs"]);
    const list = Array.isArray(data.debugLogs) ? data.debugLogs : [];
    list.push({
      ts: entry.ts || Date.now(),
      scope: entry.scope || "后台",
      level: entry.level || "info",
      tabId: entry.tabId || null,
      msg: String(entry.msg || ""),
      detail: entry.detail ? String(entry.detail).slice(0, 320) : ""
    });
    if (list.length > 120) list.splice(0, list.length - 120);
    await chrome.storage.session.set({ debugLogs: list });
  } catch (_e) {}
}

function swLog(level, msg, data, tabId) {
  if (!debugLoggingEnabled) return;
  const prefix = `[WJX后台 ${formatLogTs()}]`;
  const fn = level === "error" ? console.error : (level === "warn" ? console.warn : console.log);
  if (data !== undefined) {
    fn(prefix, msg, data);
  } else {
    fn(prefix, msg);
  }
  let detailStr = "";
  if (data !== undefined) {
    try {
      detailStr = typeof data === "string" ? data : JSON.stringify(data);
    } catch (_e) {
      detailStr = String(data);
    }
  }
  appendDebugLog({ scope: "后台", level, tabId: tabId || null, msg, detail: detailStr });
}

async function ensureStorageInitialized() {
  const defaults = cloneDefaults();
  const stored = await chrome.storage.local.get(["profiles", "urlRules", "settings", "scheduleTask", "migrations"]);
  const toSet = {};
  const migrations = (stored.migrations && typeof stored.migrations === "object") ? { ...stored.migrations } : {};

  if (!Array.isArray(stored.profiles)) {
    toSet.profiles = defaults.profiles;
    migrations.added10PresetsV141 = true;
    toSet.migrations = migrations;
  } else if (!migrations.added10PresetsV141) {
    const existingIds = new Set(stored.profiles.map((item) => item && item.id));
    const extras = defaults.profiles.filter((item) => item.id !== "preset-1" && item.id !== "preset-2" && item.id !== "preset-3" && !existingIds.has(item.id));
    if (extras.length > 0) {
      toSet.profiles = [...stored.profiles, ...extras];
    }
    migrations.added10PresetsV141 = true;
    toSet.migrations = migrations;
  }
  if (!Array.isArray(stored.urlRules)) {
    toSet.urlRules = defaults.urlRules;
  }
  if (!stored.settings || typeof stored.settings !== "object") {
    toSet.settings = defaults.settings;
  } else {
    const mergedSettings = {
      ...defaults.settings,
      ...stored.settings,
      customKeywords: {
        ...defaults.settings.customKeywords,
        ...(stored.settings.customKeywords || {})
      }
    };
    if (JSON.stringify(mergedSettings) !== JSON.stringify(stored.settings)) {
      toSet.settings = mergedSettings;
    }
  }
  if (!stored.scheduleTask || typeof stored.scheduleTask !== "object") {
    toSet.scheduleTask = defaults.scheduleTask;
  } else {
    const mergedSchedule = { ...defaults.scheduleTask, ...stored.scheduleTask };
    if (JSON.stringify(mergedSchedule) !== JSON.stringify(stored.scheduleTask)) {
      toSet.scheduleTask = mergedSchedule;
    }
  }

  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }

  const finalSettings = toSet.settings || stored.settings;
  debugLoggingEnabled = finalSettings ? finalSettings.debugLogging !== false : true;
  return {
    profiles: toSet.profiles || stored.profiles,
    urlRules: toSet.urlRules || stored.urlRules,
    settings: finalSettings,
    scheduleTask: toSet.scheduleTask || stored.scheduleTask
  };
}

async function readSessionState() {
  const data = await chrome.storage.session.get(["tabBindings", "tabCountdowns", "runnerWindowId"]);
  return {
    tabBindings: (data && data.tabBindings && typeof data.tabBindings === "object") ? { ...data.tabBindings } : {},
    tabCountdowns: (data && data.tabCountdowns && typeof data.tabCountdowns === "object") ? { ...data.tabCountdowns } : {},
    runnerWindowId: typeof data.runnerWindowId === "number" ? data.runnerWindowId : null
  };
}

async function getValidRunnerWindow() {
  const { runnerWindowId } = await readSessionState();
  if (!runnerWindowId) return null;
  try {
    const win = await chrome.windows.get(runnerWindowId, { populate: true });
    if (win && win.id) return win;
  } catch (_e) {
    await chrome.storage.session.set({ runnerWindowId: null });
  }
  return null;
}

async function createTabInRunnerOrCurrent(url, options) {
  const opts = options || {};
  if (!opts.useMinimizedWindow) {
    return await chrome.tabs.create({
      url,
      active: Boolean(opts.active)
    });
  }

  let win = await getValidRunnerWindow();
  if (win) {
    const wasMinimized = win.state === "minimized";
    const tab = await chrome.tabs.create({
      windowId: win.id,
      url,
      active: false
    });
    if (wasMinimized) {
      await chrome.windows.update(win.id, { state: "minimized" }).catch(() => {});
    }
    return tab;
  }

  let prevWinId = null;
  try {
    const prevWin = await chrome.windows.getLastFocused();
    if (prevWin && prevWin.id) prevWinId = prevWin.id;
  } catch (_e) {}

  // Create a brand-new runner window with the first URL directly; on Windows Edge,
  // HWND initialization flips state back to normal ~100ms after create, so enforce minimize cleanly.
  const createdWin = await chrome.windows.create({
    url,
    focused: false,
    width: 960,
    height: 700
  });
  await chrome.storage.session.set({ runnerWindowId: createdWin.id });
  // Minimize asynchronously after Windows HWND finishes showing, without delaying tab binding!
  (async () => {
    await sleep(180);
    await chrome.windows.update(createdWin.id, { state: "minimized" }).catch(() => {});
    if (prevWinId && prevWinId !== createdWin.id) {
      await chrome.windows.update(prevWinId, { focused: true }).catch(() => {});
    }
    await sleep(240);
    try {
      const w = await chrome.windows.get(createdWin.id);
      if (w && w.state !== "minimized") {
        await chrome.windows.update(createdWin.id, { state: "minimized" });
      }
      broadcastStateUpdated();
    } catch (_e) {}
  })();
  swLog("info", `已创建独立最小化后台窗口 #${createdWin.id}`, { url });
  const firstTab = (createdWin.tabs && createdWin.tabs[0]) || (await chrome.tabs.query({ windowId: createdWin.id }))[0];
  return firstTab;
}

async function ensureWindowRestoredAndFocused(windowId, tabId) {
  try {
    const win = await chrome.windows.get(windowId);
    const updateOpts = { focused: true };
    if (win && win.state === "minimized") {
      updateOpts.state = "normal";
    }
    await chrome.windows.update(windowId, updateOpts);
    if (tabId) {
      await chrome.tabs.update(tabId, { active: true });
    }
  } catch (_e) {}
}

async function writeSessionBindings(bindings) {
  await chrome.storage.session.set({ tabBindings: bindings });
}

async function writeSessionCountdowns(countdowns) {
  await chrome.storage.session.set({ tabCountdowns: countdowns });
}

async function getCleanState() {
  const { profiles, urlRules, settings, scheduleTask } = await ensureStorageInitialized();
  const [{ tabBindings: rawBindings, tabCountdowns: rawCountdowns }, tabs] = await Promise.all([
    readSessionState(),
    chrome.tabs.query({})
  ]);

  const openTabMap = new Map(tabs.map((t) => [String(t.id), t]));
  const profileMap = new Map(profiles.map((p) => [p.id, p]));

  const cleanBindings = {};
  const seenProfiles = new Set();
  let bindingsChanged = false;

  for (const [tabKey, binding] of Object.entries(rawBindings)) {
    if (!openTabMap.has(tabKey) || !binding || !profileMap.has(binding.profileId)) {
      bindingsChanged = true;
      continue;
    }
    if (settings.strictOneToOne && seenProfiles.has(binding.profileId)) {
      bindingsChanged = true;
      continue;
    }
    seenProfiles.add(binding.profileId);
    cleanBindings[tabKey] = binding;
  }

  const cleanCountdowns = {};
  let countdownsChanged = false;
  for (const [tabKey, cd] of Object.entries(rawCountdowns)) {
    if (!openTabMap.has(tabKey) || !cd || !cd.active) {
      countdownsChanged = true;
      continue;
    }
    cleanCountdowns[tabKey] = cd;
  }

  if (bindingsChanged) await writeSessionBindings(cleanBindings);
  if (countdownsChanged) await writeSessionCountdowns(cleanCountdowns);

  return {
    profiles,
    urlRules,
    settings,
    scheduleTask,
    tabBindings: cleanBindings,
    tabCountdowns: cleanCountdowns,
    tabs,
    openTabMap,
    profileMap
  };
}

function getProfileDisplayIndex(profiles, profileId) {
  const idx = profiles.findIndex((p) => p.id === profileId);
  return idx >= 0 ? idx + 1 : 0;
}

async function updateTabBadge(tabId, binding, profiles, statusOverride, countdown) {
  if (!tabId || tabId < 0) return;
  try {
    if (countdown && countdown.active) {
      const rem = countdown.targetAt ? Math.max(0, Math.ceil((countdown.targetAt - Date.now()) / 1000)) : null;
      const text = rem !== null && rem <= 99 ? `${rem}s` : "⏳";
      await chrome.action.setBadgeText({ tabId, text });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: countdown.paused ? "#64748B" : "#F59E0B" });
      return;
    }
    if (statusOverride === "FULL") {
      await chrome.action.setBadgeText({ tabId, text: "满" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#F59E0B" });
      return;
    }
    if (!binding) {
      await chrome.action.setBadgeText({ tabId, text: "" });
      return;
    }
    const idx = getProfileDisplayIndex(profiles, binding.profileId);
    const sub = binding.submitReport;
    if (sub && sub.status === "submitted") {
      await chrome.action.setBadgeText({ tabId, text: `${idx}✓` });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#059669" });
      return;
    }
    if (sub && sub.status === "delay_waiting") {
      const rem = sub.submitAt ? Math.max(0, Math.ceil((sub.submitAt - Date.now()) / 1000)) : null;
      await chrome.action.setBadgeText({ tabId, text: rem !== null && rem <= 99 ? `${rem}s` : "⏱" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#0891B2" });
      return;
    }
    if (sub && sub.status === "captcha_required") {
      await chrome.action.setBadgeText({ tabId, text: "验" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#F59E0B" });
      return;
    }
    if (sub && (sub.status === "missing_required" || sub.status === "validation_error")) {
      await chrome.action.setBadgeText({ tabId, text: `${idx}!` });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#F59E0B" });
      return;
    }
    if (binding.scheduledHold) {
      await chrome.action.setBadgeText({ tabId, text: `预${idx || ""}` });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#4F46E5" });
      return;
    }
    const filledCount = binding.fillReport ? (binding.fillReport.filledCount || 0) : 0;
    const text = filledCount > 0 ? `${idx}✓` : (binding.pendingAutoSubmit ? `${idx}⏰` : `#${idx || "?"}`);
    const color = filledCount > 0 ? "#10B981" : "#4F46E5";
    await chrome.action.setBadgeText({ tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color });
  } catch (_e) {}
}

async function refreshAllBadges() {
  const { profiles, tabBindings, tabCountdowns, tabs } = await getCleanState();
  for (const t of tabs) {
    const b = tabBindings[String(t.id)] || null;
    const cd = tabCountdowns[String(t.id)] || null;
    await updateTabBadge(t.id, b, profiles, null, cd);
  }
}

async function maybeFocusCaptchaQueue(triggerTabId, status) {
  try {
    const { settings, tabBindings, openTabMap } = await getCleanState();
    if (settings.autoFocusCaptchaTab === false) return;

    if (status === "captcha_required") {
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const activeBinding = activeTab ? tabBindings[String(activeTab.id)] : null;
      const activeAlreadyWaiting = Boolean(
        activeBinding && activeBinding.submitReport && activeBinding.submitReport.status === "captcha_required"
      );
      if (!activeAlreadyWaiting && openTabMap.has(String(triggerTabId))) {
        swLog("warn", `Tab #${triggerTabId} 弹出人机验证，自动切至前台提醒`, null, triggerTabId);
        const target = openTabMap.get(String(triggerTabId));
        await ensureWindowRestoredAndFocused(target.windowId, target.id);
      }
      return;
    }

    if (status === "submitted") {
      // Relay focus to the next tab waiting for manual human verification
      const nextEntry = Object.entries(tabBindings)
        .filter(([k, b]) => Number(k) !== Number(triggerTabId) && b && b.submitReport && b.submitReport.status === "captcha_required")
        .sort((a, b) => (a[1].boundAt || 0) - (b[1].boundAt || 0))[0];
      if (nextEntry && openTabMap.has(nextEntry[0])) {
        swLog("info", `Tab #${triggerTabId} 提交完成，自动接力切换至待验证 Tab #${nextEntry[0]}`, null, Number(nextEntry[0]));
        const target = openTabMap.get(nextEntry[0]);
        await ensureWindowRestoredAndFocused(target.windowId, target.id);
      }
    }
  } catch (_e) {}
}

function broadcastStateUpdated() {
  try {
    chrome.runtime.sendMessage({ type: "STATE_UPDATED" }).catch(() => {});
  } catch (_e) {}
}

function clearTabCountdownTimers(tabId) {
  const tid = Number(tabId);
  if (countdownTimers.has(tid)) {
    clearTimeout(countdownTimers.get(tid));
    countdownTimers.delete(tid);
  }
  try {
    if (chrome.alarms && chrome.alarms.clear) {
      chrome.alarms.clear("cd-wake-" + tid);
    }
  } catch (_e) {}
}

async function triggerCountdownReload(tabId, forceManual) {
  const tid = Number(tabId);
  const prevReload = lastReloadAt.get(tid) || 0;
  const elapsed = Date.now() - prevReload;
  if (!forceManual && elapsed < 700) {
    const retryAfterMs = Math.max(250, 750 - elapsed);
    swLog("warn", `Tab #${tid} 倒计时刷新命中去重冷却，${retryAfterMs}ms 后允许重试`, { elapsed }, tid);
    return { ok: false, deduped: true, retryAfterMs };
  }

  const { settings, tabCountdowns, openTabMap } = await getCleanState();
  if (!openTabMap.has(String(tid))) {
    clearTabCountdownTimers(tid);
    return { ok: false, reason: "TAB_CLOSED" };
  }

  const cd = tabCountdowns[String(tid)];
  if (!forceManual) {
    if (settings.autoEnterCountdown === false) return { ok: false, reason: "AUTO_ENTER_DISABLED" };
    if (cd && cd.paused) return { ok: false, reason: "PAUSED" };
  }

  lastReloadAt.set(tid, Date.now());
  clearTabCountdownTimers(tid);

  try {
    swLog("info", `Tab #${tid} 执行倒计时自动刷新`, { forceManual: Boolean(forceManual) }, tid);
    await chrome.tabs.reload(tid, { bypassCache: false });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e ? e.message : "刷新失败" };
  }
}

function scheduleTabCountdownReload(tabId, targetAt, bufferMs, paused) {
  const tid = Number(tabId);
  clearTabCountdownTimers(tid);
  if (paused || !targetAt) return;

  const fireAt = targetAt + Math.max(0, Number(bufferMs) || 0);
  const remaining = fireAt - Date.now();

  if (remaining <= 0) {
    triggerCountdownReload(tid, false);
    return;
  }

  // Always schedule direct timer for <= 65s so MV3 30s alarm minimum never causes late firing
  if (remaining <= 65000) {
    const timer = setTimeout(() => {
      countdownTimers.delete(tid);
      triggerCountdownReload(tid, false);
    }, remaining);
    countdownTimers.set(tid, timer);
  }
  if (remaining > 31000 && chrome.alarms && chrome.alarms.create) {
    const wakeAt = Math.max(Date.now() + 30500, fireAt - 35000);
    chrome.alarms.create("cd-wake-" + tid, { when: wakeAt });
  }
}

// ==========================================
// Scheduled Task Engine (Auto-Refresh + Fill + Submit)
// ==========================================

function normalizeScheduleMode(mode) {
  if (mode === "active_tab") return "active_tab";
  if (mode === "refresh_bound_only") return "refresh_bound_only";
  return "preopen_then_refresh";
}

function clearScheduleTimer() {
  if (schedulePrecisionTimer) {
    clearTimeout(schedulePrecisionTimer);
    schedulePrecisionTimer = null;
  }
  if (schedulePreOpenTimer) {
    clearTimeout(schedulePreOpenTimer);
    schedulePreOpenTimer = null;
  }
  try {
    if (chrome.alarms && chrome.alarms.clear) {
      chrome.alarms.clear("wjx-schedule-wake");
      chrome.alarms.clear("wjx-schedule-preopen-wake");
    }
  } catch (_e) {}
}

function armScheduleTimer(task) {
  clearScheduleTimer();
  if (!task || !task.enabled || !task.targetAt) return;

  const mode = normalizeScheduleMode(task.mode);
  const fireAt = Number(task.targetAt) + (Number(task.offsetMs) || 0);
  const remaining = fireAt - Date.now();

  if (remaining <= 0) {
    executeScheduledTask(false);
    return;
  }

  swLog("info", `已装填定时任务：目标 ${formatLogTs(fireAt)}（剩余 ${Math.round(remaining / 1000)}s）`, { mode, preOpenLeadSec: task.preOpenLeadSec, autoSubmit: task.autoSubmit });
  // Stage 1: Schedule Pre-Open Warm-Up (ahead of target time)
  const leadSec = task.preOpenLeadSec !== undefined && task.preOpenLeadSec !== null
    ? Number(task.preOpenLeadSec)
    : 30;
  if (mode === "preopen_then_refresh" && !task.preOpened && leadSec !== 0) {
    if (leadSec < 0) {
      // -1: immediately pre-open on arm
      preOpenScheduledTabs(false);
    } else {
      const preOpenAt = fireAt - leadSec * 1000;
      const preRemaining = preOpenAt - Date.now();
      if (preRemaining <= 1000) {
        preOpenScheduledTabs(false);
      } else {
        if (preRemaining <= 65000) {
          schedulePreOpenTimer = setTimeout(() => {
            schedulePreOpenTimer = null;
            preOpenScheduledTabs(false);
          }, preRemaining);
        }
        if (preRemaining > 31000 && chrome.alarms && chrome.alarms.create) {
          const wakePreAt = Math.max(Date.now() + 30500, preOpenAt - 35000);
          chrome.alarms.create("wjx-schedule-preopen-wake", { when: wakePreAt });
        }
      }
    }
  }

  // Stage 2: Schedule Exact On-Time Refresh (always pair setTimeout <= 65s with MV3 >=30s alarm)
  if (remaining <= 65000) {
    schedulePrecisionTimer = setTimeout(() => {
      schedulePrecisionTimer = null;
      executeScheduledTask(false);
    }, remaining);
  }
  if (remaining > 31000 && chrome.alarms && chrome.alarms.create) {
    const wakeAt = Math.max(Date.now() + 30500, fireAt - 35000);
    chrome.alarms.create("wjx-schedule-wake", { when: wakeAt });
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function urlsShareSamePage(urlA, urlB) {
  const a = normalizeHttpInput(urlA || "").split("#")[0].split("?")[0].replace(/\/+$/, "").toLowerCase();
  const b = normalizeHttpInput(urlB || "").split("#")[0].split("?")[0].replace(/\/+$/, "").toLowerCase();
  return Boolean(a && b && a === b);
}

async function preOpenScheduledTabs(isManualTrigger, overrideTask) {
  if (preOpeningInProgress) return { ok: false, error: "正在提前预打开网页..." };
  preOpeningInProgress = true;

  try {
    const state = await getCleanState();
    const { profiles, scheduleTask } = state;
    const task = overrideTask ? { ...scheduleTask, ...overrideTask } : { ...scheduleTask };
    if (!isManualTrigger && (!task || !task.enabled)) {
      return { ok: false, reason: "NOT_ENABLED" };
    }

    const launchUrl = normalizeHttpInput(task.url || "");
    if (!/^https?:\/\//i.test(launchUrl)) {
      return { ok: false, error: "请先配置有效的目标网页 URL" };
    }

    const enabledProfiles = profiles.filter((p) => p.enabled !== false);
    let selectedProfileIds = Array.isArray(task.profileIds)
      ? task.profileIds.filter((id) => profiles.some((p) => p.id === id))
      : [];
    if (!selectedProfileIds.length) {
      selectedProfileIds = enabledProfiles.map((p) => p.id);
    }
    if (!selectedProfileIds.length) {
      return { ok: false, error: "预设名单为空" };
    }

    const holdForSchedule = Boolean(task.enabled && task.targetAt);
    let openedCount = 0;
    let reusedCount = 0;

    for (let i = 0; i < selectedProfileIds.length; i++) {
      const pid = selectedProfileIds[i];
      let reused = false;

      await withLock(async () => {
        const fresh = await getCleanState();
        const existingEntry = Object.entries(fresh.tabBindings).find(([, b]) => b && b.profileId === pid);
        if (existingEntry) {
          const [existingKey, existingBinding] = existingEntry;
          const existingTab = fresh.openTabMap.get(existingKey);
          if (existingTab && urlsShareSamePage(existingTab.url, launchUrl)) {
            existingBinding.scheduledHold = holdForSchedule;
            existingBinding.scheduledTargetAt = holdForSchedule ? task.targetAt : null;
            existingBinding.pendingAutoSubmit = false;
            await writeSessionBindings(fresh.tabBindings);
            await updateTabBadge(Number(existingKey), existingBinding, fresh.profiles);
            reused = true;
            reusedCount++;
          }
        }
      });

      if (reused) continue;

      const newTab = await createTabInRunnerOrCurrent(launchUrl, {
        useMinimizedWindow: task.useMinimizedWindow !== false,
        active: false
      });

      await withLock(async () => {
        const fresh = await getCleanState();
        const { binding, displacedTabId } = await bindTabToProfileInternal(
          newTab.id, pid, "schedule-preopen", launchUrl,
          fresh.tabBindings, fresh.profiles, fresh.settings, fresh.tabCountdowns
        );
        binding.scheduledHold = holdForSchedule;
        binding.scheduledTargetAt = holdForSchedule ? task.targetAt : null;
        binding.pendingAutoSubmit = false;
        await writeSessionBindings(fresh.tabBindings);
        await updateTabBadge(newTab.id, binding, fresh.profiles);
        if (displacedTabId) {
          chrome.tabs.sendMessage(displacedTabId, {
            type: "BINDING_UPDATED",
            binding: null,
            profile: null,
            profiles: fresh.profiles,
            settings: fresh.settings
          }).catch(() => {});
        }
      });

      openedCount++;
      // Gentle stagger during warm-up so Chromium creates tabs smoothly without lag
      if (i < selectedProfileIds.length - 1) {
        await sleep(120);
      }
    }

    const totalReady = openedCount + reusedCount;
    const summary = `已提前打开/复用 ${totalReady} 个预热页面（新开 ${openedCount}，复用 ${reusedCount}），等待到点刷新`;
    swLog("info", summary, { launchUrl, selectedCount: selectedProfileIds.length });
    const latest = (await ensureStorageInitialized()).scheduleTask;
    const updatedTask = {
      ...latest,
      preOpened: true,
      preOpenedAt: Date.now(),
      status: latest.enabled ? "preopened" : latest.status,
      lastSummary: summary
    };
    await chrome.storage.local.set({ scheduleTask: updatedTask });
    broadcastStateUpdated();
    return { ok: true, openedCount, reusedCount, totalReady, summary, scheduleTask: updatedTask };
  } finally {
    preOpeningInProgress = false;
  }
}

async function releaseAllScheduledHolds() {
  await withLock(async () => {
    const { profiles, tabBindings, tabCountdowns } = await getCleanState();
    let changed = false;
    for (const [tabKey, b] of Object.entries(tabBindings)) {
      if (b && b.scheduledHold) {
        b.scheduledHold = false;
        b.scheduledTargetAt = null;
        changed = true;
        await updateTabBadge(Number(tabKey), b, profiles, null, tabCountdowns[tabKey]);
      }
    }
    if (changed) {
      await writeSessionBindings(tabBindings);
    }
  });
}

async function executeScheduledTask(isManualRun) {
  if (scheduleExecuting) return { ok: false, error: "定时任务正在执行中" };
  scheduleExecuting = true;
  clearScheduleTimer();

  try {
    const state = await getCleanState();
    const { profiles, settings, scheduleTask, tabBindings } = state;
    if (!isManualRun && (!scheduleTask || !scheduleTask.enabled)) {
      return { ok: false, reason: "NOT_ENABLED" };
    }

    const task = { ...scheduleTask };
    const wantAutoSubmit = Boolean(task.autoSubmit);
    const schedSubmitDelayMs = task.submitDelaySec !== undefined && task.submitDelaySec !== null && task.submitDelaySec !== ""
      ? Math.max(0, Math.round(Number(task.submitDelaySec) * 1000))
      : settings.autoSubmitDelayMs;
    const schedSubmitJitterMs = task.submitJitterSec !== undefined && task.submitJitterSec !== null && task.submitJitterSec !== ""
      ? Math.max(0, Math.round(Number(task.submitJitterSec) * 1000))
      : settings.autoSubmitJitterMs;
    const staggerMs = Math.max(0, Number(task.staggerMs) || 0);
    const launchUrl = normalizeHttpInput(task.url || "");
    const enabledProfiles = profiles.filter((p) => p.enabled !== false);

    let selectedProfileIds = Array.isArray(task.profileIds)
      ? task.profileIds.filter((id) => profiles.some((p) => p.id === id))
      : [];
    if (!selectedProfileIds.length) {
      selectedProfileIds = enabledProfiles.map((p) => p.id);
    }

    const mode = normalizeScheduleMode(task.mode);
    let summary = "";
    let refreshedCount = 0;
    let openedFallbackCount = 0;

    if (mode === "active_tab") {
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!activeTab || !/^https?:\/\//i.test(activeTab.url || "")) {
        summary = "执行失败：当前活动标签页不是可刷新网页";
      } else {
        await withLock(async () => {
          const fresh = await getCleanState();
          const key = String(activeTab.id);
          let b = fresh.tabBindings[key];
          if (!b) {
            const pickId = selectedProfileIds[0] || (enabledProfiles[0] && enabledProfiles[0].id);
            if (pickId) {
              const res = await bindTabToProfileInternal(
                activeTab.id, pickId, "schedule", activeTab.url,
                fresh.tabBindings, fresh.profiles, fresh.settings, fresh.tabCountdowns
              );
              b = res.binding;
            }
          }
          if (b) {
            b.scheduledHold = false;
            b.scheduledTargetAt = null;
            b.pendingAutoSubmit = wantAutoSubmit;
            b.pendingAutoSubmitDelayMs = schedSubmitDelayMs;
            b.pendingAutoSubmitJitterMs = schedSubmitJitterMs;
            b.fillReport = null;
            b.submitReport = null;
            await writeSessionBindings(fresh.tabBindings);
            await updateTabBadge(activeTab.id, b, fresh.profiles);
          }
        });
        lastReloadAt.set(activeTab.id, Date.now());
        await chrome.tabs.reload(activeTab.id, { bypassCache: false });
        refreshedCount = 1;
        summary = `已到点刷新当前页面${wantAutoSubmit ? "（填完自动提交）" : ""}`;
      }
    } else if (mode === "refresh_bound_only") {
      const boundIds = Object.keys(tabBindings).map(Number);
      if (!boundIds.length) {
        summary = "执行跳过：当前没有已绑定的打开页面";
      } else {
        await withLock(async () => {
          const fresh = await getCleanState();
          for (const tid of boundIds) {
            const b = fresh.tabBindings[String(tid)];
            if (b) {
              b.scheduledHold = false;
              b.scheduledTargetAt = null;
              b.pendingAutoSubmit = wantAutoSubmit;
              b.pendingAutoSubmitDelayMs = schedSubmitDelayMs;
              b.pendingAutoSubmitJitterMs = schedSubmitJitterMs;
              b.fillReport = null;
              b.submitReport = null;
              await updateTabBadge(tid, b, fresh.profiles);
            }
          }
          await writeSessionBindings(fresh.tabBindings);
        });

        for (let i = 0; i < boundIds.length; i++) {
          const tid = boundIds[i];
          lastReloadAt.set(tid, Date.now());
          clearTabCountdownTimers(tid);
          chrome.tabs.reload(tid, { bypassCache: false }).catch(() => {});
          refreshedCount++;
          if (staggerMs > 0 && i < boundIds.length - 1) await sleep(staggerMs);
        }
        summary = `已到点刷新 ${refreshedCount} 个已绑定页面${wantAutoSubmit ? "（填完自动提交）" : ""}`;
      }
    } else {
      // preopen_then_refresh: refresh all pre-opened/bound pages first (instant cache-warm reload!),
      // and only open tabs for any selected profiles not yet open
      const refreshTabIds = [];
      const missingProfileIds = [];

      await withLock(async () => {
        const fresh = await getCleanState();
        const usedTabKeys = new Set();
        for (const pid of selectedProfileIds) {
          const hit = Object.entries(fresh.tabBindings).find(([k, b]) => !usedTabKeys.has(k) && b && b.profileId === pid);
          if (hit) {
            const [tabKey, b] = hit;
            usedTabKeys.add(tabKey);
            b.scheduledHold = false;
            b.scheduledTargetAt = null;
            b.pendingAutoSubmit = wantAutoSubmit;
            b.pendingAutoSubmitDelayMs = schedSubmitDelayMs;
            b.pendingAutoSubmitJitterMs = schedSubmitJitterMs;
            b.fillReport = null;
            b.submitReport = null;
            refreshTabIds.push(Number(tabKey));
            await updateTabBadge(Number(tabKey), b, fresh.profiles);
          } else {
            missingProfileIds.push(pid);
          }
        }
        // Also refresh any other held tabs
        for (const [tabKey, b] of Object.entries(fresh.tabBindings)) {
          if (!usedTabKeys.has(tabKey) && b && b.scheduledHold) {
            b.scheduledHold = false;
            b.scheduledTargetAt = null;
            b.pendingAutoSubmit = wantAutoSubmit;
            b.pendingAutoSubmitDelayMs = schedSubmitDelayMs;
            b.pendingAutoSubmitJitterMs = schedSubmitJitterMs;
            b.fillReport = null;
            b.submitReport = null;
            refreshTabIds.push(Number(tabKey));
            await updateTabBadge(Number(tabKey), b, fresh.profiles);
          }
        }
        await writeSessionBindings(fresh.tabBindings);
      });

      // 1. Instant reload on all pre-opened warm tabs!
      for (let i = 0; i < refreshTabIds.length; i++) {
        const tid = refreshTabIds[i];
        lastReloadAt.set(tid, Date.now());
        clearTabCountdownTimers(tid);
        chrome.tabs.reload(tid, { bypassCache: false }).catch(() => {});
        refreshedCount++;
        if (staggerMs > 0 && (i < refreshTabIds.length - 1 || missingProfileIds.length > 0)) {
          await sleep(staggerMs);
        }
      }

      // 2. Fallback open any missing preset profiles if they weren't pre-opened
      if (missingProfileIds.length > 0 && /^https?:\/\//i.test(launchUrl)) {
        const openInBackground = task.openInBackground !== false;
        for (let i = 0; i < missingProfileIds.length; i++) {
          const pid = missingProfileIds[i];
          const newTab = await createTabInRunnerOrCurrent(launchUrl, {
            useMinimizedWindow: task.useMinimizedWindow !== false,
            active: !openInBackground && refreshedCount === 0 && i === 0
          });
          await withLock(async () => {
            const fresh = await getCleanState();
            const { binding, displacedTabId } = await bindTabToProfileInternal(
              newTab.id, pid, "schedule", launchUrl,
              fresh.tabBindings, fresh.profiles, fresh.settings, fresh.tabCountdowns
            );
            binding.scheduledHold = false;
            binding.pendingAutoSubmit = wantAutoSubmit;
            binding.pendingAutoSubmitDelayMs = schedSubmitDelayMs;
            binding.pendingAutoSubmitJitterMs = schedSubmitJitterMs;
            await writeSessionBindings(fresh.tabBindings);
            await updateTabBadge(newTab.id, binding, fresh.profiles);
            if (displacedTabId) {
              chrome.tabs.sendMessage(displacedTabId, {
                type: "BINDING_UPDATED",
                binding: null,
                profile: null,
                profiles: fresh.profiles,
                settings: fresh.settings
              }).catch(() => {});
            }
          });
          openedFallbackCount++;
          if (staggerMs > 0 && i < missingProfileIds.length - 1) await sleep(staggerMs);
        }
      }

      const total = refreshedCount + openedFallbackCount;
      if (total === 0) {
        summary = "执行失败：请检查目标 URL 与预设名单";
      } else if (openedFallbackCount === 0) {
        summary = `已整点刷新 ${refreshedCount} 个预热页面${wantAutoSubmit ? "（填完自动提交）" : ""}`;
      } else {
        summary = `已刷新 ${refreshedCount} 个预热页并补开 ${openedFallbackCount} 页${wantAutoSubmit ? "（填完自动提交）" : ""}`;
      }
    }

    const updatedTask = {
      ...task,
      enabled: false,
      preOpened: false,
      status: "triggered",
      lastRunAt: Date.now(),
      lastSummary: summary
    };
    swLog("info", `定时任务触发完成：${summary}`, { refreshedCount, openedFallbackCount, autoSubmit: wantAutoSubmit, submitDelayMs: schedSubmitDelayMs });
    await chrome.storage.local.set({ scheduleTask: updatedTask });
    broadcastStateUpdated();
    return { ok: (refreshedCount + openedFallbackCount) > 0, affectedCount: refreshedCount + openedFallbackCount, refreshedCount, openedFallbackCount, summary, scheduleTask: updatedTask };
  } finally {
    scheduleExecuting = false;
  }
}

async function rehydrateScheduleOnWake() {
  const { scheduleTask } = await ensureStorageInitialized();
  if (scheduleTask && scheduleTask.enabled && scheduleTask.targetAt) {
    const fireAt = Number(scheduleTask.targetAt) + (Number(scheduleTask.offsetMs) || 0);
    if (fireAt <= Date.now() - 60000) {
      await releaseAllScheduledHolds();
      const expired = { ...scheduleTask, enabled: false, preOpened: false, status: "idle", lastSummary: "上次定时已过期未执行" };
      await chrome.storage.local.set({ scheduleTask: expired });
    } else {
      armScheduleTimer(scheduleTask);
    }
  }
}

async function sendMessageToTabWithFallback(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (_err) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: [
          "src/shared/defaults.js",
          "src/shared/url-matcher.js",
          "src/content/smart-matcher.js",
          "src/content/content.js"
        ]
      });
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (injectErr) {
      return { ok: false, error: injectErr ? injectErr.message : "页面不支持脚本注入" };
    }
  }
}

function findNextAvailableProfile(profiles, tabBindings, settings) {
  const enabledProfiles = profiles.filter((p) => p.enabled !== false);
  if (!enabledProfiles.length) return null;

  const usedIds = new Set(Object.values(tabBindings).map((b) => b.profileId));
  if (settings.strictOneToOne) {
    return enabledProfiles.find((p) => !usedIds.has(p.id)) || null;
  }

  const unused = enabledProfiles.find((p) => !usedIds.has(p.id));
  if (unused) return unused;

  const counts = new Map(enabledProfiles.map((p) => [p.id, 0]));
  for (const b of Object.values(tabBindings)) {
    if (counts.has(b.profileId)) {
      counts.set(b.profileId, counts.get(b.profileId) + 1);
    }
  }
  let best = enabledProfiles[0];
  let bestCount = Infinity;
  for (const p of enabledProfiles) {
    const c = counts.get(p.id) || 0;
    if (c < bestCount) {
      bestCount = c;
      best = p;
    }
  }
  return best;
}

async function handleCheckAndGetAutofill(msg, sender) {
  return withLock(async () => {
    const tab = sender && sender.tab;
    if (!tab || !tab.id) {
      return { ok: false, matched: false, shouldFill: false };
    }

    const tabId = tab.id;
    const tabKey = String(tabId);
    const pageUrl = (msg && msg.url) || tab.url || "";
    const state = await getCleanState();
    const { profiles, urlRules, settings, tabBindings, tabCountdowns, profileMap } = state;

    const matchedRule = findMatchingRule(pageUrl, urlRules);
    const isUrlAllowed = Boolean(matchedRule) || Boolean(settings.allowAllUrls);
    let binding = tabBindings[tabKey] || null;

    if (!isUrlAllowed && !binding) {
      return {
        ok: true,
        matched: false,
        shouldFill: false,
        shouldAutoSubmit: false,
        tabId,
        settings
      };
    }

    // 倒计时是整个标签页共用的状态，只能由顶层文档的重新加载来清除。
    // 页面里的 iframe 加载时也会发来本消息，不能让它们把顶层的倒计时清掉。
    const fromTopFrame = !sender || sender.frameId === 0;
    if (fromTopFrame && tabCountdowns[tabKey]) {
      delete tabCountdowns[tabKey];
      await writeSessionCountdowns(tabCountdowns);
      clearTabCountdownTimers(tabId);
    }

    let exhausted = false;

    if (!binding && settings.autoFillOnLoad) {
      if (settings.bindStrategy === "sequential") {
        const picked = findNextAvailableProfile(profiles, tabBindings, settings);
        if (picked) {
          binding = {
            profileId: picked.id,
            boundAt: Date.now(),
            source: "auto-seq",
            url: pageUrl,
            fillReport: null,
            submitReport: null,
            pendingAutoSubmit: false
          };
          tabBindings[tabKey] = binding;
          await writeSessionBindings(tabBindings);
        } else {
          exhausted = true;
        }
      } else if (settings.bindStrategy === "default") {
        const def = profileMap.get(settings.defaultProfileId) || profiles.find((p) => p.enabled !== false) || profiles[0];
        if (def) {
          const usedIds = new Set(Object.values(tabBindings).map((b) => b.profileId));
          if (!settings.strictOneToOne || !usedIds.has(def.id)) {
            binding = {
              profileId: def.id,
              boundAt: Date.now(),
              source: "default",
              url: pageUrl,
              fillReport: null,
              submitReport: null,
              pendingAutoSubmit: false
            };
            tabBindings[tabKey] = binding;
            await writeSessionBindings(tabBindings);
          } else {
            exhausted = true;
          }
        }
      }
    }

    const profile = binding ? (profileMap.get(binding.profileId) || null) : null;
    if (exhausted) {
      await updateTabBadge(tabId, null, profiles, "FULL");
    } else {
      await updateTabBadge(tabId, binding, profiles, null, tabCountdowns[tabKey]);
    }

    const isScheduledHold = Boolean(binding && binding.scheduledHold);
    const shouldFill = Boolean(!isScheduledHold && settings.autoFillOnLoad && profile);
    const shouldAutoSubmit = Boolean(
      !isScheduledHold && profile && ((binding && binding.pendingAutoSubmit) || settings.autoSubmitAfterFill)
    );
    const autoSubmitDelayMs = (binding && binding.pendingAutoSubmit && binding.pendingAutoSubmitDelayMs !== undefined)
      ? binding.pendingAutoSubmitDelayMs
      : settings.autoSubmitDelayMs;
    const autoSubmitJitterMs = (binding && binding.pendingAutoSubmit && binding.pendingAutoSubmitJitterMs !== undefined)
      ? binding.pendingAutoSubmitJitterMs
      : (settings.autoSubmitJitterMs || 0);
    const profileIndex = profile ? getProfileDisplayIndex(profiles, profile.id) : 0;

    return {
      ok: true,
      matched: isUrlAllowed || Boolean(binding),
      scheduledHold: isScheduledHold,
      scheduledTargetAt: (binding && binding.scheduledTargetAt) || null,
      shouldFill,
      shouldAutoSubmit,
      autoSubmitDelayMs,
      autoSubmitJitterMs,
      exhausted,
      tabId,
      matchedRule,
      binding,
      profile,
      profileIndex,
      profiles,
      settings
    };
  });
}

async function bindTabToProfileInternal(tabId, profileId, source, urlHint, tabBindings, profiles, settings, tabCountdowns) {
  const tabKey = String(tabId);
  const profile = profiles.find((p) => p.id === profileId);
  if (!profile) {
    throw new Error("未找到指定的内置配置");
  }

  let displacedTabId = null;
  if (settings.strictOneToOne) {
    for (const [otherKey, b] of Object.entries(tabBindings)) {
      if (otherKey !== tabKey && b.profileId === profileId) {
        delete tabBindings[otherKey];
        displacedTabId = Number(otherKey);
        await updateTabBadge(displacedTabId, null, profiles, null, tabCountdowns ? tabCountdowns[otherKey] : null);
      }
    }
  }

  const prev = tabBindings[tabKey];
  const binding = {
    profileId,
    boundAt: Date.now(),
    source: source || "manual",
    url: urlHint || "",
    fillReport: null,
    submitReport: null,
    pendingAutoSubmit: Boolean(prev && prev.pendingAutoSubmit)
  };
  tabBindings[tabKey] = binding;
  await writeSessionBindings(tabBindings);
  await updateTabBadge(tabId, binding, profiles, null, tabCountdowns ? tabCountdowns[tabKey] : null);

  return { binding, profile, displacedTabId };
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (!alarm || !alarm.name) return;

    if (alarm.name === "wjx-schedule-preopen-wake") {
      const { scheduleTask } = await ensureStorageInitialized();
      if (scheduleTask && scheduleTask.enabled && !scheduleTask.preOpened) {
        armScheduleTimer(scheduleTask);
      }
      return;
    }

    if (alarm.name === "wjx-schedule-wake") {
      const { scheduleTask } = await ensureStorageInitialized();
      if (scheduleTask && scheduleTask.enabled && scheduleTask.targetAt) {
        armScheduleTimer(scheduleTask);
      }
      return;
    }

    if (alarm.name.startsWith("cd-wake-")) {
      const tabId = Number(alarm.name.slice("cd-wake-".length));
      const { settings, tabCountdowns } = await getCleanState();
      const cd = tabCountdowns[String(tabId)];
      if (!cd || !cd.active || cd.paused || settings.autoEnterCountdown === false) return;
      scheduleTabCountdownReload(tabId, cd.targetAt, settings.countdownBufferMs, cd.paused);
    }
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureStorageInitialized();
  try {
    if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    }
  } catch (_e) {}
  await rehydrateScheduleOnWake();
  await refreshAllBadges();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureStorageInitialized();
  await rehydrateScheduleOnWake();
  await refreshAllBadges();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== "complete") return;
  const u = changeInfo.url || (tab && tab.url) || "";
  if (/completemobile|complete\.aspx|join\/complete/i.test(u)) {
    await withLock(async () => {
      const { profiles, tabBindings } = await getCleanState();
      const key = String(tabId);
      if (tabBindings[key]) {
        tabBindings[key].submitReport = {
          status: "submitted",
          message: "已跳转到提交完成页",
          updatedAt: Date.now()
        };
        tabBindings[key].pendingAutoSubmit = false;
        await writeSessionBindings(tabBindings);
        await updateTabBadge(tabId, tabBindings[key], profiles);
        broadcastStateUpdated();
        setTimeout(() => maybeFocusCaptchaQueue(tabId, "submitted"), 120);
      }
    });
  }
});

if (chrome.windows && chrome.windows.onRemoved) {
  chrome.windows.onRemoved.addListener(async (windowId) => {
    const { runnerWindowId } = await readSessionState();
    if (runnerWindowId && runnerWindowId === windowId) {
      await chrome.storage.session.set({ runnerWindowId: null });
      swLog("info", `独立后台窗口 #${windowId} 已关闭`);
      broadcastStateUpdated();
    }
  });
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  clearTabCountdownTimers(tabId);
  lastReloadAt.delete(Number(tabId));
  await withLock(async () => {
    const { tabBindings, tabCountdowns } = await readSessionState();
    const key = String(tabId);
    let dirty = false;
    if (tabBindings[key]) {
      delete tabBindings[key];
      await writeSessionBindings(tabBindings);
      dirty = true;
    }
    if (tabCountdowns[key]) {
      delete tabCountdowns[key];
      await writeSessionCountdowns(tabCountdowns);
      dirty = true;
    }
    if (dirty) broadcastStateUpdated();
  });
});

// Rehydrate timer whenever SW starts up
rehydrateScheduleOnWake().catch(() => {});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  (async () => {
    switch (msg.type) {
      case "APPEND_DEBUG_LOG": {
        const tid = (sender && sender.tab && sender.tab.id) || msg.tabId || null;
        await appendDebugLog({
          ts: msg.ts || Date.now(),
          scope: msg.scope || "页面",
          level: msg.level || "info",
          tabId: tid,
          msg: msg.msg || "",
          detail: msg.detail || ""
        });
        return { ok: true };
      }

      case "CLEAR_DEBUG_LOGS": {
        await chrome.storage.session.set({ debugLogs: [] });
        broadcastStateUpdated();
        return { ok: true };
      }

      // 表单草稿（定时表单、多开选项）即时落盘，重开面板后恢复
      case "SAVE_UI_DRAFTS": {
        const { uiDrafts: prev } = await chrome.storage.local.get(["uiDrafts"]);
        const incoming = (msg.drafts && typeof msg.drafts === "object") ? msg.drafts : {};
        const next = {
          ...(prev && typeof prev === "object" ? prev : {}),
          ...incoming
        };
        await chrome.storage.local.set({ uiDrafts: next });
        return { ok: true, uiDrafts: next };
      }

      case "CHECK_AND_GET_AUTOFILL": {
        return await handleCheckAndGetAutofill(msg, sender);
      }

      case "SAVE_SCHEDULE_TASK": {
        const { scheduleTask: prev } = await ensureStorageInitialized();
        const incoming = msg.scheduleTask || {};
        const nextTask = {
          ...prev,
          ...incoming,
          mode: normalizeScheduleMode(incoming.mode || prev.mode),
          preOpened: false,
          preOpenedAt: null,
          status: incoming.enabled ? "armed" : "idle"
        };
        if (nextTask.enabled) {
          const fireAt = Number(nextTask.targetAt) + (Number(nextTask.offsetMs) || 0);
          if (!nextTask.targetAt || Number.isNaN(fireAt) || fireAt <= Date.now() + 500) {
            return { ok: false, error: "定时目标时间必须晚于当前时间" };
          }
        }
        await chrome.storage.local.set({ scheduleTask: nextTask });
        if (nextTask.enabled) {
          armScheduleTimer(nextTask);
        } else {
          clearScheduleTimer();
          await releaseAllScheduledHolds();
        }
        broadcastStateUpdated();
        return { ok: true, scheduleTask: nextTask };
      }

      case "PREOPEN_SCHEDULE_NOW": {
        return await preOpenScheduledTabs(true, msg.scheduleTask || null);
      }

      case "CHECK_SCHEDULE_DUE": {
        const { scheduleTask } = await ensureStorageInitialized();
        if (scheduleTask && scheduleTask.enabled && scheduleTask.targetAt) {
          const fireAt = Number(scheduleTask.targetAt) + (Number(scheduleTask.offsetMs) || 0);
          if (Date.now() >= fireAt) {
            return await executeScheduledTask(false);
          }
        } else {
          await releaseAllScheduledHolds();
        }
        return { ok: true };
      }

      case "CANCEL_SCHEDULE_TASK": {
        clearScheduleTimer();
        await releaseAllScheduledHolds();
        const { scheduleTask: prev } = await ensureStorageInitialized();
        const nextTask = { ...prev, enabled: false, preOpened: false, status: "idle" };
        await chrome.storage.local.set({ scheduleTask: nextTask });
        broadcastStateUpdated();
        return { ok: true, scheduleTask: nextTask };
      }

      case "RUN_SCHEDULE_NOW": {
        const { scheduleTask: current } = await ensureStorageInitialized();
        // 试跑会立即刷新并提交同一批页面，还会清掉已装填的定时器；
        // 定时待命中必须拒绝，否则一次试跑就把定时静默取消掉了
        if (current && current.enabled && current.targetAt) {
          return { ok: false, error: "定时任务待命中，试跑会打断定时。请先取消定时再试跑" };
        }
        if (msg.scheduleTask) {
          await chrome.storage.local.set({
            scheduleTask: { ...current, ...msg.scheduleTask, enabled: false }
          });
        }
        return await executeScheduledTask(true);
      }

      case "CONSUME_AUTO_SUBMIT": {
        return await withLock(async () => {
          const tabId = (sender && sender.tab && sender.tab.id) || msg.tabId;
          if (!tabId) return { ok: false };
          const { tabBindings } = await getCleanState();
          const key = String(tabId);
          if (tabBindings[key] && tabBindings[key].pendingAutoSubmit) {
            tabBindings[key].pendingAutoSubmit = false;
            await writeSessionBindings(tabBindings);
          }
          return { ok: true };
        });
      }

      case "REPORT_SUBMIT_STATUS": {
        return await withLock(async () => {
          const tabId = (sender && sender.tab && sender.tab.id) || msg.tabId;
          if (!tabId) return { ok: false };
          const { profiles, tabBindings } = await getCleanState();
          const key = String(tabId);
          if (tabBindings[key]) {
            tabBindings[key] = {
              ...tabBindings[key],
              submitReport: msg.submitReport || null
            };
            await writeSessionBindings(tabBindings);
            await updateTabBadge(tabId, tabBindings[key], profiles);
            broadcastStateUpdated();
            if (msg.submitReport && (msg.submitReport.status === "captcha_required" || msg.submitReport.status === "submitted")) {
              setTimeout(() => maybeFocusCaptchaQueue(tabId, msg.submitReport.status), 80);
            }
          }
          return { ok: true };
        });
      }

      case "TRIGGER_TAB_SUBMIT": {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false, error: "缺少标签页 ID" };
        const { settings } = await getCleanState();
        return await sendMessageToTabWithFallback(tabId, {
          type: "SUBMIT_NOW",
          immediate: msg.immediate !== false,
          submitDelayMs: msg.submitDelayMs,
          submitJitterMs: msg.submitJitterMs,
          settings
        });
      }

      case "CANCEL_TAB_AUTO_SUBMIT": {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false };
        await withLock(async () => {
          const { profiles, tabBindings } = await getCleanState();
          const b = tabBindings[String(tabId)];
          if (b) {
            b.pendingAutoSubmit = false;
            await writeSessionBindings(tabBindings);
            await updateTabBadge(tabId, b, profiles);
          }
        });
        return await sendMessageToTabWithFallback(tabId, { type: "CANCEL_AUTO_SUBMIT" });
      }

      case "REPORT_COUNTDOWN": {
        return await withLock(async () => {
          const tabId = (sender && sender.tab && sender.tab.id) || msg.tabId;
          if (!tabId) return { ok: false };
          const { profiles, settings, tabBindings, tabCountdowns } = await getCleanState();
          const key = String(tabId);
          const existing = tabCountdowns[key];
          const cd = {
            active: true,
            targetAt: msg.targetAt || (Date.now() + Math.max(0, Number(msg.leftSeconds) || 0) * 1000),
            targetTimeText: msg.targetTimeText || "",
            message: msg.message || "",
            paused: msg.paused !== undefined ? Boolean(msg.paused) : Boolean(existing && existing.paused),
            url: msg.url || ""
          };
          tabCountdowns[key] = cd;
          await writeSessionCountdowns(tabCountdowns);
          if (settings.autoEnterCountdown !== false && !cd.paused) {
            scheduleTabCountdownReload(tabId, cd.targetAt, settings.countdownBufferMs, cd.paused);
          }
          await updateTabBadge(tabId, tabBindings[key] || null, profiles, null, cd);
          broadcastStateUpdated();
          return { ok: true, countdown: cd };
        });
      }

      case "REQUEST_COUNTDOWN_RELOAD": {
        const tabId = (sender && sender.tab && sender.tab.id) || msg.tabId;
        if (!tabId) return { ok: false };
        return await triggerCountdownReload(tabId, Boolean(msg.forceManual));
      }

      case "TOGGLE_TAB_COUNTDOWN_PAUSE": {
        return await withLock(async () => {
          const tabId = msg.tabId;
          if (!tabId) return { ok: false };
          const { profiles, settings, tabBindings, tabCountdowns } = await getCleanState();
          const key = String(tabId);
          const cd = tabCountdowns[key];
          if (!cd) return { ok: false };
          cd.paused = !cd.paused;
          await writeSessionCountdowns(tabCountdowns);
          if (cd.paused) {
            clearTabCountdownTimers(tabId);
          } else if (settings.autoEnterCountdown !== false) {
            scheduleTabCountdownReload(tabId, cd.targetAt, settings.countdownBufferMs, false);
          }
          await updateTabBadge(tabId, tabBindings[key] || null, profiles, null, cd);
          chrome.tabs.sendMessage(tabId, { type: "COUNTDOWN_STATE_UPDATED", countdown: cd }).catch(() => {});
          broadcastStateUpdated();
          return { ok: true, countdown: cd };
        });
      }

      case "RELOAD_TAB_NOW": {
        if (!msg.tabId) return { ok: false };
        return await triggerCountdownReload(msg.tabId, true);
      }

      case "REPORT_FILL_STATUS": {
        return await withLock(async () => {
          const tabId = (sender && sender.tab && sender.tab.id) || msg.tabId;
          if (!tabId) return { ok: false };
          const { profiles, tabBindings, tabCountdowns } = await getCleanState();
          const key = String(tabId);
          const current = tabBindings[key];
          // 页面内 iframe 与本标签页共用同一绑定，它们通常扫描不到字段：
          // 子 frame 的空报告既不能顶掉顶层已填充的结果，也不能结束整个标签页的倒计时
          const fromSubFrame = Boolean(sender && sender.frameId);
          const incoming = msg.fillReport || null;
          const isEmptyReport = !incoming || (incoming.filledCount || 0) === 0;
          const ignoreReport = fromSubFrame && isEmptyReport;

          if (!ignoreReport && tabCountdowns[key]) {
            delete tabCountdowns[key];
            await writeSessionCountdowns(tabCountdowns);
            clearTabCountdownTimers(tabId);
          }
          if (current) {
            if (!ignoreReport || !(current.fillReport && (current.fillReport.filledCount || 0) > 0)) {
              tabBindings[key] = {
                ...current,
                url: msg.url || current.url,
                fillReport: incoming
              };
              await writeSessionBindings(tabBindings);
              await updateTabBadge(tabId, tabBindings[key], profiles, null, tabCountdowns[key]);
              broadcastStateUpdated();
            }
          }
          return { ok: true };
        });
      }

      case "GET_DASHBOARD_STATE": {
        const state = await getCleanState();
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const openTabsSummary = state.tabs
          .filter((t) => /^https?:\/\//i.test(t.url || ""))
          .map((t) => ({
            id: t.id,
            windowId: t.windowId,
            index: t.index,
            title: t.title || t.url,
            url: t.url || "",
            active: t.active,
            favIconUrl: t.favIconUrl || ""
          }));

        const [logData, runnerWin, draftData] = await Promise.all([
          chrome.storage.session.get(["debugLogs"]),
          getValidRunnerWindow(),
          chrome.storage.local.get(["uiDrafts"])
        ]);
        return {
          ok: true,
          swVersion: "1.4.2",
          uiDrafts: (draftData && draftData.uiDrafts && typeof draftData.uiDrafts === "object") ? draftData.uiDrafts : {},
          runnerWindow: runnerWin ? { id: runnerWin.id, state: runnerWin.state, tabCount: (runnerWin.tabs || []).length } : null,
          debugLogs: Array.isArray(logData.debugLogs) ? logData.debugLogs : [],
          profiles: state.profiles,
          urlRules: state.urlRules,
          settings: state.settings,
          scheduleTask: state.scheduleTask,
          tabBindings: state.tabBindings,
          tabCountdowns: state.tabCountdowns,
          openTabs: openTabsSummary,
          activeTab: activeTab
            ? {
                id: activeTab.id,
                windowId: activeTab.windowId,
                title: activeTab.title || "",
                url: activeTab.url || "",
                matchedRule: findMatchingRule(activeTab.url || "", state.urlRules)
              }
            : null
        };
      }

      case "SAVE_PROFILES": {
        return await withLock(async () => {
          const nextProfiles = Array.isArray(msg.profiles) ? msg.profiles : [];
          await chrome.storage.local.set({ profiles: nextProfiles });
          const state = await getCleanState();
          if (!nextProfiles.some((p) => p.id === state.settings.defaultProfileId)) {
            const nextDefault = nextProfiles[0] ? nextProfiles[0].id : "";
            await chrome.storage.local.set({
              settings: { ...state.settings, defaultProfileId: nextDefault }
            });
          }
          await refreshAllBadges();
          broadcastStateUpdated();
          return { ok: true, profiles: nextProfiles };
        });
      }

      case "SAVE_URL_RULES": {
        return await withLock(async () => {
          const nextRules = Array.isArray(msg.urlRules) ? msg.urlRules : [];
          await chrome.storage.local.set({ urlRules: nextRules });
          broadcastStateUpdated();
          return { ok: true, urlRules: nextRules };
        });
      }

      case "SAVE_SETTINGS": {
        return await withLock(async () => {
          const { settings } = await ensureStorageInitialized();
          const merged = {
            ...settings,
            ...(msg.settings || {}),
            customKeywords: {
              ...settings.customKeywords,
              ...((msg.settings && msg.settings.customKeywords) || {})
            }
          };
          await chrome.storage.local.set({ settings: merged });
          const clean = await getCleanState();
          for (const [tabKey, cd] of Object.entries(clean.tabCountdowns)) {
            if (merged.autoEnterCountdown !== false && !cd.paused) {
              scheduleTabCountdownReload(Number(tabKey), cd.targetAt, merged.countdownBufferMs, false);
            } else {
              clearTabCountdownTimers(Number(tabKey));
            }
          }
          await refreshAllBadges();
          for (const t of clean.tabs) {
            if (/^https?:\/\//i.test(t.url || "")) {
              chrome.tabs.sendMessage(t.id, { type: "SETTINGS_UPDATED", settings: merged }).catch(() => {});
            }
          }
          broadcastStateUpdated();
          return { ok: true, settings: merged };
        });
      }

      case "ADD_CURRENT_URL_RULE": {
        return await withLock(async () => {
          const { urlRules } = await ensureStorageInitialized();
          const rawUrl = normalizeHttpInput(msg.url || "");
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
            return { ok: false, error: "当前页面不是有效的 HTTP/HTTPS 地址" };
          }
          const cleanUrl = rawUrl.split("#")[0];
          const existing = urlRules.find((r) => r.pattern === cleanUrl && r.matchType === "prefix");
          if (existing) {
            existing.enabled = true;
            await chrome.storage.local.set({ urlRules });
            broadcastStateUpdated();
            return { ok: true, rule: existing, urlRules };
          }
          const newRule = {
            id: "rule-" + Date.now(),
            name: (msg.name || "自定义页面").slice(0, 40),
            pattern: cleanUrl,
            launchUrl: cleanUrl,
            matchType: "prefix",
            enabled: true,
            isDefaultLaunch: false,
            builtin: false
          };
          const updated = [newRule, ...urlRules];
          await chrome.storage.local.set({ urlRules: updated });
          broadcastStateUpdated();
          return { ok: true, rule: newRule, urlRules: updated };
        });
      }

      case "BIND_TAB_PROFILE": {
        const result = await withLock(async () => {
          const tabId = msg.tabId || (sender && sender.tab && sender.tab.id);
          if (!tabId) throw new Error("缺少标签页 ID");
          const { profiles, settings, tabBindings, tabCountdowns, openTabMap } = await getCleanState();
          const tabInfo = openTabMap.get(String(tabId));
          const { binding, profile, displacedTabId } = await bindTabToProfileInternal(
            tabId,
            msg.profileId,
            msg.source || "manual",
            tabInfo ? tabInfo.url : "",
            tabBindings,
            profiles,
            settings,
            tabCountdowns
          );
          if (displacedTabId) {
            chrome.tabs.sendMessage(displacedTabId, {
              type: "BINDING_UPDATED",
              binding: null,
              profile: null,
              profiles,
              settings
            }).catch(() => {});
          }
          return { binding, profile, profiles, settings, tabId };
        });

        let fillRes = null;
        if (msg.fillNow !== false) {
          fillRes = await sendMessageToTabWithFallback(result.tabId, {
            type: "FILL_NOW",
            profile: result.profile,
            binding: result.binding,
            profileIndex: getProfileDisplayIndex(result.profiles, result.profile.id),
            profiles: result.profiles,
            settings: result.settings,
            force: true,
            autoSubmit: Boolean(msg.autoSubmit),
            submitDelayMs: msg.submitDelayMs,
            submitJitterMs: msg.submitJitterMs
          });
        } else {
          await sendMessageToTabWithFallback(result.tabId, {
            type: "BINDING_UPDATED",
            binding: result.binding,
            profile: result.profile,
            profileIndex: getProfileDisplayIndex(result.profiles, result.profile.id),
            profiles: result.profiles,
            settings: result.settings
          });
        }
        broadcastStateUpdated();
        return { ok: true, ...result, fillRes };
      }

      case "UNBIND_TAB": {
        return await withLock(async () => {
          const tabId = msg.tabId || (sender && sender.tab && sender.tab.id);
          if (!tabId) return { ok: false };
          const { profiles, settings, tabBindings, tabCountdowns } = await getCleanState();
          delete tabBindings[String(tabId)];
          await writeSessionBindings(tabBindings);
          await updateTabBadge(tabId, null, profiles, null, tabCountdowns[String(tabId)]);
          chrome.tabs.sendMessage(tabId, {
            type: "BINDING_UPDATED",
            binding: null,
            profile: null,
            profiles,
            settings
          }).catch(() => {});
          broadcastStateUpdated();
          return { ok: true };
        });
      }

      case "UNBIND_ALL_TABS": {
        return await withLock(async () => {
          const { profiles, settings, tabBindings, tabCountdowns } = await getCleanState();
          const tabIds = Object.keys(tabBindings).map(Number);
          await writeSessionBindings({});
          for (const id of tabIds) {
            await updateTabBadge(id, null, profiles, null, tabCountdowns[String(id)]);
            chrome.tabs.sendMessage(id, {
              type: "BINDING_UPDATED",
              binding: null,
              profile: null,
              profiles,
              settings
            }).catch(() => {});
          }
          broadcastStateUpdated();
          return { ok: true };
        });
      }

      case "OPEN_MULTI_TABS": {
        const launchUrl = normalizeHttpInput(msg.url || "");
        if (!/^https?:\/\//i.test(launchUrl)) {
          return { ok: false, error: "请输入有效的 http:// 或 https:// 网址" };
        }
        const profileIds = Array.isArray(msg.profileIds) ? msg.profileIds : [];
        if (!profileIds.length) {
          return { ok: false, error: "请至少选择一个内置配置" };
        }

        const createdTabs = [];
        const openInBackground = msg.openInBackground !== false;
        const useMinimizedWindow = Boolean(msg.useMinimizedWindow);
        const autoSubmit = Boolean(msg.autoSubmit);
        const submitDelayMs = msg.submitDelayMs !== undefined ? Math.max(0, Number(msg.submitDelayMs) || 0) : undefined;
        const submitJitterMs = msg.submitJitterMs !== undefined ? Math.max(0, Number(msg.submitJitterMs) || 0) : undefined;

        for (let i = 0; i < profileIds.length; i++) {
          const pid = profileIds[i];
          const shouldActivate = !openInBackground && i === 0;
          const newTab = await createTabInRunnerOrCurrent(launchUrl, {
            useMinimizedWindow,
            active: shouldActivate
          });

          await withLock(async () => {
            const { profiles, settings, tabBindings, tabCountdowns } = await getCleanState();
            if (profiles.some((p) => p.id === pid)) {
              const { binding, displacedTabId } = await bindTabToProfileInternal(
                newTab.id,
                pid,
                "multi-open",
                launchUrl,
                tabBindings,
                profiles,
                settings,
                tabCountdowns
              );
              if (autoSubmit) {
                binding.pendingAutoSubmit = true;
                if (submitDelayMs !== undefined) binding.pendingAutoSubmitDelayMs = submitDelayMs;
                if (submitJitterMs !== undefined) binding.pendingAutoSubmitJitterMs = submitJitterMs;
                await writeSessionBindings(tabBindings);
                await updateTabBadge(newTab.id, binding, profiles);
              }
              if (displacedTabId) {
                chrome.tabs.sendMessage(displacedTabId, {
                  type: "BINDING_UPDATED",
                  binding: null,
                  profile: null,
                  profiles,
                  settings
                }).catch(() => {});
              }
            }
          });

          createdTabs.push({ tabId: newTab.id, profileId: pid });
        }

        broadcastStateUpdated();
        return { ok: true, createdTabs };
      }

      case "OPEN_PROFILE_TAB": {
        const launchUrl = normalizeHttpInput(msg.url || "");
        if (!/^https?:\/\//i.test(launchUrl)) {
          return { ok: false, error: "请输入有效的 http:// 或 https:// 网址" };
        }
        const newTab = await chrome.tabs.create({
          url: launchUrl,
          active: msg.active !== false
        });
        await withLock(async () => {
          const { profiles, settings, tabBindings, tabCountdowns } = await getCleanState();
          const { binding, displacedTabId } = await bindTabToProfileInternal(
            newTab.id,
            msg.profileId,
            "multi-open",
            launchUrl,
            tabBindings,
            profiles,
            settings,
            tabCountdowns
          );
          if (msg.autoSubmit) {
            binding.pendingAutoSubmit = true;
            await writeSessionBindings(tabBindings);
            await updateTabBadge(newTab.id, binding, profiles);
          }
          if (displacedTabId) {
            chrome.tabs.sendMessage(displacedTabId, {
              type: "BINDING_UPDATED",
              binding: null,
              profile: null,
              profiles,
              settings
            }).catch(() => {});
          }
        });
        broadcastStateUpdated();
        return { ok: true, tabId: newTab.id };
      }

      case "TRIGGER_TAB_SCAN": {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false, error: "缺少标签页 ID" };
        const { settings } = await getCleanState();
        const res = await sendMessageToTabWithFallback(tabId, {
          type: "SCAN_FIELDS",
          settings
        });
        return res || { ok: false, error: "无法扫描当前页面" };
      }

      case "TRIGGER_TAB_FILL": {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false, error: "缺少标签页 ID" };
        const state = await getCleanState();
        let binding = state.tabBindings[String(tabId)] || null;
        let profile = binding ? state.profileMap.get(binding.profileId) : null;
        if (!profile && msg.profileId) {
          profile = state.profileMap.get(msg.profileId);
        }
        if (!profile) {
          return { ok: false, error: "请先为该页面绑定或选择一个内置配置" };
        }
        const res = await sendMessageToTabWithFallback(tabId, {
          type: "FILL_NOW",
          profile,
          binding,
          profileIndex: getProfileDisplayIndex(state.profiles, profile.id),
          profiles: state.profiles,
          settings: state.settings,
          force: msg.force !== false,
          autoSubmit: Boolean(msg.autoSubmit),
          submitDelayMs: msg.submitDelayMs,
          submitJitterMs: msg.submitJitterMs
        });
        return res || { ok: false, error: "页面填充通信失败" };
      }

      case "CLEAR_TAB_FIELDS": {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false };
        return await sendMessageToTabWithFallback(tabId, { type: "CLEAR_FIELDS" });
      }

      case "HIGHLIGHT_TAB_FIELD": {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false };
        return await sendMessageToTabWithFallback(tabId, {
          type: "HIGHLIGHT_FIELD",
          fieldType: msg.fieldType
        });
      }

      case "FOCUS_TAB": {
        const tab = await chrome.tabs.get(msg.tabId);
        if (tab) {
          await ensureWindowRestoredAndFocused(tab.windowId, tab.id);
        }
        return { ok: true };
      }

      case "SHOW_RUNNER_WINDOW": {
        const win = await getValidRunnerWindow();
        if (!win) return { ok: false, error: "当前没有运行中的独立后台窗口" };
        await chrome.windows.update(win.id, { state: "normal", focused: true });
        broadcastStateUpdated();
        return { ok: true };
      }

      case "MINIMIZE_RUNNER_WINDOW": {
        const win = await getValidRunnerWindow();
        if (!win) return { ok: false, error: "当前没有运行中的独立后台窗口" };
        await chrome.windows.update(win.id, { state: "minimized" });
        broadcastStateUpdated();
        return { ok: true };
      }

      case "CLOSE_RUNNER_WINDOW": {
        const win = await getValidRunnerWindow();
        if (!win) return { ok: true };
        await chrome.windows.remove(win.id);
        await chrome.storage.session.set({ runnerWindowId: null });
        broadcastStateUpdated();
        return { ok: true };
      }

      case "CLOSE_ALL_OPENED_TABS": {
        const snapshot = await withLock(async () => {
          const { tabBindings, tabCountdowns, openTabMap } = await getCleanState();
          const runnerWin = await getValidRunnerWindow();
          const runnerTabIds = new Set(
            runnerWin && Array.isArray(runnerWin.tabs) ? runnerWin.tabs.map((t) => t.id) : []
          );
          const boundTabIds = Object.keys(tabBindings).map(Number).filter((id) => Number.isFinite(id));
          const extraTabIds = boundTabIds.filter((id) => openTabMap.has(String(id)) && !runnerTabIds.has(id));
          const allTargetIds = new Set([
            ...boundTabIds.filter((id) => openTabMap.has(String(id))),
            ...runnerTabIds
          ]);

          for (const id of allTargetIds) {
            clearTabCountdownTimers(id);
            lastReloadAt.delete(id);
          }

          await writeSessionBindings({});
          const remainingCountdowns = {};
          for (const [k, cd] of Object.entries(tabCountdowns)) {
            if (!allTargetIds.has(Number(k))) {
              remainingCountdowns[k] = cd;
            }
          }
          await writeSessionCountdowns(remainingCountdowns);
          if (runnerWin) {
            await chrome.storage.session.set({ runnerWindowId: null });
          }
          return { runnerWinId: runnerWin ? runnerWin.id : null, extraTabIds, totalCount: allTargetIds.size };
        });

        let closedWindow = false;
        if (snapshot.runnerWinId) {
          try {
            await chrome.windows.remove(snapshot.runnerWinId);
            closedWindow = true;
          } catch (_e) {}
        }

        if (snapshot.extraTabIds.length > 0) {
          try {
            await chrome.tabs.remove(snapshot.extraTabIds);
          } catch (_e) {
            for (const id of snapshot.extraTabIds) {
              try {
                await chrome.tabs.remove(id);
              } catch (_err) {}
            }
          }
        }

        await refreshAllBadges();
        broadcastStateUpdated();
        swLog("info", `已一键关闭全部已打开窗口/页面`, {
          closedTabs: snapshot.totalCount,
          closedWindow
        });
        return { ok: true, closedTabs: snapshot.totalCount, closedWindow };
      }

      case "CLOSE_TAB": {
        await chrome.tabs.remove(msg.tabId);
        return { ok: true };
      }

      default:
        return { ok: false, error: "未知指令: " + msg.type };
    }
  })()
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, error: err ? err.message : String(err) }));

  return true;
});
