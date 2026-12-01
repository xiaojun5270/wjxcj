package com.xiaojun.wjxfill.engine

import android.content.Context
import android.webkit.CookieManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.xiaojun.wjxfill.models.AppStore
import com.xiaojun.wjxfill.models.LogEntry
import com.xiaojun.wjxfill.models.Profile
import com.xiaojun.wjxfill.models.ScheduleMode
import com.xiaojun.wjxfill.models.SessionPhase
import com.xiaojun.wjxfill.models.TimeFormat
import com.xiaojun.wjxfill.models.normalizedUrl
import com.xiaojun.wjxfill.models.urlHostOrNull
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class SessionSummary(
    val total: Int,
    val submitted: Int,
    val attention: Int,
    val waiting: Int
)

class SessionManager(
    context: Context,
    val store: AppStore
) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    var sessions by mutableStateOf<List<FormSession>>(emptyList())
        private set
    var logs by mutableStateOf<List<LogEntry>>(emptyList())
        private set
    var scheduleArmed by mutableStateOf(false)
        private set
    var schedulePreOpened by mutableStateOf(false)
        private set
    var scheduleSummary by mutableStateOf("")
        private set
    var lastRunAtMillis by mutableStateOf<Long?>(null)
        private set

    private var tickerJob: Job? = null
    private var fired = false
    private val pendingLogs = mutableListOf<LogEntry>()
    private var logFlushJob: Job? = null

    val shouldKeepScreenAwake: Boolean
        get() = scheduleArmed && store.settings.keepScreenAwake

    fun sessionFor(profileId: String): FormSession? =
        sessions.firstOrNull { it.profile.id == profileId }

    fun isBound(profileId: String): Boolean = sessionFor(profileId) != null

    val freeProfiles: List<Profile>
        get() = store.enabledProfiles.filter { !isBound(it.id) }

    val summary: SessionSummary
        get() = SessionSummary(
            total = sessions.size,
            submitted = sessions.count { it.phase == SessionPhase.SUBMITTED },
            attention = sessions.count { it.phase.needsAttention },
            waiting = sessions.count {
                it.phase == SessionPhase.HELD ||
                    it.phase == SessionPhase.COUNTDOWN ||
                    it.phase == SessionPhase.WAITING_SUBMIT
            }
        )

    fun open(
        profile: Profile,
        url: String,
        held: Boolean = false,
        autoSubmit: Boolean = false,
        delayMs: Int? = null,
        jitterMs: Int? = null
    ): FormSession? {
        val norm = url.normalizedUrl()
        val lower = norm.lowercase()
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            log(LogEntry.Level.ERROR, "系统", "无效的网址：$url")
            return null
        }
        if (norm.urlHostOrNull() == null) {
            log(LogEntry.Level.ERROR, "系统", "无效的网址：$url")
            return null
        }
        store.rememberURL(norm)
        sessionFor(profile.id)?.let { close(it) }
        val s = FormSession(
            context = appContext,
            profile = profile,
            launchURL = norm,
            held = held,
            autoSubmit = autoSubmit,
            submitDelayMs = delayMs,
            submitJitterMs = jitterMs,
            manager = this
        )
        sessions = sessions + s
        log(LogEntry.Level.INFO, profile.name, if (held) "预热打开 $norm" else "打开 $norm")
        return s
    }

    suspend fun launch(
        profileIds: List<String>,
        url: String,
        autoSubmit: Boolean,
        delaySec: Double,
        staggerMs: Int
    ): Int {
        val list = profileIds.mapNotNull { store.profile(it) }
        if (sessions.isEmpty()) {
            runCatching { CookieManager.getInstance().removeAllCookies(null) }
        }
        var count = 0
        for ((i, p) in list.withIndex()) {
            if (open(profile = p, url = url, autoSubmit = autoSubmit, delayMs = (delaySec * 1000).toInt()) != null) {
                count++
            }
            if (i < list.lastIndex && staggerMs > 0) {
                delay(staggerMs.toLong())
            }
        }
        return count
    }

    fun close(session: FormSession) {
        session.teardown()
        sessions = sessions.filterNot { it.id == session.id }
        if (sessions.isEmpty()) schedulePreOpened = false
    }

    fun closeAll() {
        val count = sessions.size
        if (count == 0) return
        sessions.forEach { it.teardown() }
        sessions = emptyList()
        schedulePreOpened = false
        runCatching { CookieManager.getInstance().removeAllCookies(null) }
        log(LogEntry.Level.INFO, "系统", "已一键关闭 $count 个窗口")
    }

    fun refillAll() = sessions.forEach { it.fillNow() }
    fun reloadAll() = sessions.forEach { it.reload() }
    fun submitAll() = sessions.forEach { it.submitNow() }

    // MARK: - Schedule

    val fireAtMillis: Long
        get() = store.schedule.targetAtMillis + store.schedule.offsetMs.toLong()

    val preOpenAtMillis: Long?
        get() {
            val s = store.schedule
            if (s.mode != ScheduleMode.PREOPEN_THEN_REFRESH || s.preOpenLeadSec == 0) return null
            return if (s.preOpenLeadSec < 0) 0L else fireAtMillis - s.preOpenLeadSec * 1000L
        }

    fun armSchedule(): String? {
        val s = store.schedule
        if (fireAtMillis <= System.currentTimeMillis()) return "目标时间必须晚于当前时间"
        if (s.profileIds.mapNotNull { store.profile(it) }.isEmpty()) return "请至少选择一个名单"
        if (s.url.urlHostOrNull() == null) return "请填写有效的问卷网址"
        store.rememberURL(s.url)
        scheduleArmed = true
        schedulePreOpened = false
        fired = false
        scheduleSummary = ""
        startTicker()
        log(LogEntry.Level.INFO, "定时", "已启动定时：${TimeFormat.clock(fireAtMillis)}，${s.profileIds.size} 人")
        return null
    }

    fun cancelSchedule() {
        scheduleArmed = false
        schedulePreOpened = false
        stopTicker()
        log(LogEntry.Level.INFO, "定时", "已取消定时任务")
    }

    fun preOpenNow() {
        val s = store.schedule
        val norm = s.url.normalizedUrl()
        var opened = 0
        for (p in s.profileIds.mapNotNull { store.profile(it) }) {
            val existing = sessionFor(p.id)
            if (existing != null && existing.launchURL == norm) {
                existing.held = true
                existing.phase = SessionPhase.HELD
                continue
            }
            if (open(profile = p, url = norm, held = true) != null) opened++
        }
        schedulePreOpened = true
        log(LogEntry.Level.INFO, "定时", "预热完成：新开 $opened 个页面")
    }

    suspend fun runScheduleNow() {
        fired = true
        val s = store.schedule
        val delayMs = (s.submitDelaySec * 1000).toInt()
        val jitterMs = (s.submitJitterSec * 1000).toInt()
        var refreshed = 0
        var openedNew = 0
        val targets = s.profileIds.mapNotNull { store.profile(it) }

        for ((i, p) in targets.withIndex()) {
            val existing = sessionFor(p.id)
            if (existing != null) {
                existing.release(autoSubmit = s.autoSubmit, delayMs = delayMs, jitterMs = jitterMs)
                refreshed++
            } else if (s.mode == ScheduleMode.PREOPEN_THEN_REFRESH) {
                if (open(
                        profile = p,
                        url = s.url,
                        autoSubmit = s.autoSubmit,
                        delayMs = delayMs,
                        jitterMs = jitterMs
                    ) != null
                ) {
                    openedNew++
                }
            }
            if (s.staggerMs > 0 && i < targets.lastIndex) {
                delay(s.staggerMs.toLong())
            }
        }

        lastRunAtMillis = System.currentTimeMillis()
        stopTicker()
        scheduleArmed = false
        schedulePreOpened = false
        val suffix = if (s.autoSubmit) "（填完自动提交）" else ""
        scheduleSummary = if (openedNew == 0) {
            "已准点刷新 $refreshed 个预热页面$suffix"
        } else {
            "已刷新 $refreshed 个预热页并补开 $openedNew 页$suffix"
        }
        log(LogEntry.Level.INFO, "定时", scheduleSummary)
    }

    private fun startTicker() {
        stopTicker()
        tickerJob = scope.launch {
            while (isActive && scheduleArmed && !fired) {
                val now = System.currentTimeMillis()
                val pre = preOpenAtMillis
                if (!schedulePreOpened && pre != null && now >= pre) {
                    preOpenNow()
                }
                if (now >= fireAtMillis) {
                    fired = true
                    runScheduleNow()
                    break
                }
                delay(20L)
            }
        }
    }

    private fun stopTicker() {
        tickerJob?.cancel()
        tickerJob = null
    }

    // MARK: - Logs

    fun log(level: LogEntry.Level, source: String, message: String) {
        pendingLogs.add(LogEntry(level = level, source = source, message = message))
        if (logFlushJob?.isActive == true) return
        logFlushJob = scope.launch {
            delay(250L)
            if (pendingLogs.isEmpty()) return@launch
            val combined = (logs + pendingLogs).takeLast(500)
            pendingLogs.clear()
            logs = combined
        }
    }

    fun clearLogs() {
        pendingLogs.clear()
        logs = emptyList()
    }
}
