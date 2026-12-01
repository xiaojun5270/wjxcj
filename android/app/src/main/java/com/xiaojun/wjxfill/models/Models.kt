package com.xiaojun.wjxfill.models

import androidx.compose.ui.graphics.Color
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID

data class Profile(
    val id: String = UUID.randomUUID().toString(),
    val label: String = "",
    val name: String,
    val employeeId: String,
    val email: String,
    val enabled: Boolean = true
) {
    val title: String get() = label.ifEmpty { name }
    val initial: String get() = name.firstOrNull()?.toString() ?: "?"

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("label", label)
        put("name", name)
        put("employeeId", employeeId)
        put("email", email)
        put("enabled", enabled)
    }

    companion object {
        fun fromJson(o: JSONObject): Profile = Profile(
            id = o.optString("id").ifEmpty { UUID.randomUUID().toString() },
            label = o.optString("label", ""),
            name = o.optString("name", ""),
            employeeId = o.optString("employeeId", ""),
            email = o.optString("email", ""),
            enabled = o.optBoolean("enabled", true)
        )
    }
}

data class SavedURL(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val url: String
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("url", url)
    }

    companion object {
        fun fromJson(o: JSONObject): SavedURL = SavedURL(
            id = o.optString("id").ifEmpty { UUID.randomUUID().toString() },
            name = o.optString("name", "问卷").ifEmpty { "问卷" },
            url = o.optString("url", "")
        )
    }
}

data class Keywords(
    val name: List<String>,
    val employeeId: List<String>,
    val email: List<String>
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("name", JSONArray(name))
        put("employeeId", JSONArray(employeeId))
        put("email", JSONArray(email))
    }

    companion object {
        val defaults = Keywords(
            name = listOf(
                "姓名", "真实姓名", "员工姓名", "本人姓名", "填表人姓名", "参与者姓名", "联系人姓名", "中文姓名", "填报人", "名字",
                "fullname", "full name", "your name", "realname", "real name"
            ),
            employeeId = listOf(
                "工号", "员工工号", "员工号", "员工编号", "职工号", "职工编号", "人员编号", "工作证号", "内网工号", "企业工号",
                "empid", "emp_id", "employeeid", "employee_id", "employee id", "staffid", "staff_id", "staff id",
                "jobnumber", "job_number", "workid", "work_id", "badge", "empno"
            ),
            email = listOf(
                "邮箱", "电子邮箱", "电子邮件", "企业邮箱", "工作邮箱", "个人邮箱", "联系邮箱", "公司邮箱", "邮件地址",
                "email", "e-mail", "mail", "email address"
            )
        )

        private fun readStringList(arr: JSONArray?, fallback: List<String>): List<String> {
            if (arr == null) return fallback
            val out = mutableListOf<String>()
            for (i in 0 until arr.length()) {
                val s = arr.optString(i).trim()
                if (s.isNotEmpty()) out.add(s)
            }
            return out
        }

        fun fromJson(o: JSONObject?): Keywords {
            if (o == null) return defaults
            return Keywords(
                name = readStringList(o.optJSONArray("name"), defaults.name),
                employeeId = readStringList(o.optJSONArray("employeeId"), defaults.employeeId),
                email = readStringList(o.optJSONArray("email"), defaults.email)
            )
        }
    }
}

enum class SourceChannel(val rawValue: String, val title: String) {
    WECHAT("wechat", "微信"),
    MOBILE_BROWSER("mobileBrowser", "手机浏览器");

    fun userAgent(seed: String): String {
        val hash = seed.fold(5381L) { acc, c -> ((acc shl 5) + acc) + c.code }
        val u = kotlin.math.abs(if (hash == Long.MIN_VALUE) 0L else hash)
        return when (this) {
            WECHAT -> {
                val versions = listOf(
                    "8.0.54.2780(0x28003632)",
                    "8.0.55.2790(0x2800372f)",
                    "8.0.56.2800(0x28003855)",
                    "8.0.57.2810(0x2800392d)"
                )
                val netTypes = listOf("WIFI", "5G", "4G")
                val v = versions[(u % versions.size).toInt()]
                val net = netTypes[((u / 7) % netTypes.size).toInt()]
                "Mozilla/5.0 (Linux; Android 15; Mobile; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.103 Mobile Safari/537.36 MicroMessenger/$v WeChat/arm64 Weixin NetType/$net Language/zh_CN"
            }
            MOBILE_BROWSER -> {
                "Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.103 Mobile Safari/537.36"
            }
        }
    }

    companion object {
        fun fromRaw(raw: String?): SourceChannel =
            entries.firstOrNull { it.rawValue == raw } ?: WECHAT
    }
}

data class AppSettings(
    val autoFillOnLoad: Boolean = true,
    val autoEnterCountdown: Boolean = true,
    val countdownBufferMs: Int = 250,
    val autoClickCoverStart: Boolean = true,
    val autoSubmitDelayMs: Int = 350,
    val autoSubmitJitterMs: Int = 0,
    val requireAllRequiredFilled: Boolean = true,
    val autoCheckPrivacyBox: Boolean = true,
    val simulateHumanClick: Boolean = true,
    val observeDynamicDom: Boolean = true,
    val fillDelayMs: Int = 180,
    val triggerBlurValidation: Boolean = true,
    val overwriteFilledFields: Boolean = false,
    val keepScreenAwake: Boolean = true,
    val sourceChannel: SourceChannel = SourceChannel.WECHAT,
    val customKeywords: Keywords = Keywords.defaults
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("autoFillOnLoad", autoFillOnLoad)
        put("autoEnterCountdown", autoEnterCountdown)
        put("countdownBufferMs", countdownBufferMs)
        put("autoClickCoverStart", autoClickCoverStart)
        put("autoSubmitDelayMs", autoSubmitDelayMs)
        put("autoSubmitJitterMs", autoSubmitJitterMs)
        put("requireAllRequiredFilled", requireAllRequiredFilled)
        put("autoCheckPrivacyBox", autoCheckPrivacyBox)
        put("simulateHumanClick", simulateHumanClick)
        put("observeDynamicDom", observeDynamicDom)
        put("fillDelayMs", fillDelayMs)
        put("triggerBlurValidation", triggerBlurValidation)
        put("overwriteFilledFields", overwriteFilledFields)
        put("keepScreenAwake", keepScreenAwake)
        put("sourceChannel", sourceChannel.rawValue)
        put("customKeywords", customKeywords.toJson())
    }

    companion object {
        fun fromJson(o: JSONObject?): AppSettings {
            if (o == null) return AppSettings()
            val d = AppSettings()
            return AppSettings(
                autoFillOnLoad = o.optBoolean("autoFillOnLoad", d.autoFillOnLoad),
                autoEnterCountdown = o.optBoolean("autoEnterCountdown", d.autoEnterCountdown),
                countdownBufferMs = o.optInt("countdownBufferMs", d.countdownBufferMs),
                autoClickCoverStart = o.optBoolean("autoClickCoverStart", d.autoClickCoverStart),
                autoSubmitDelayMs = o.optInt("autoSubmitDelayMs", d.autoSubmitDelayMs),
                autoSubmitJitterMs = o.optInt("autoSubmitJitterMs", d.autoSubmitJitterMs),
                requireAllRequiredFilled = o.optBoolean("requireAllRequiredFilled", d.requireAllRequiredFilled),
                autoCheckPrivacyBox = o.optBoolean("autoCheckPrivacyBox", d.autoCheckPrivacyBox),
                simulateHumanClick = o.optBoolean("simulateHumanClick", d.simulateHumanClick),
                observeDynamicDom = o.optBoolean("observeDynamicDom", d.observeDynamicDom),
                fillDelayMs = o.optInt("fillDelayMs", d.fillDelayMs),
                triggerBlurValidation = o.optBoolean("triggerBlurValidation", d.triggerBlurValidation),
                overwriteFilledFields = o.optBoolean("overwriteFilledFields", d.overwriteFilledFields),
                keepScreenAwake = o.optBoolean("keepScreenAwake", d.keepScreenAwake),
                sourceChannel = SourceChannel.fromRaw(o.optString("sourceChannel", d.sourceChannel.rawValue)),
                customKeywords = Keywords.fromJson(o.optJSONObject("customKeywords"))
            )
        }
    }
}

enum class ScheduleMode(val rawValue: String, val title: String) {
    PREOPEN_THEN_REFRESH("preopenThenRefresh", "提前预开 + 准点刷新"),
    REFRESH_OPEN_ONLY("refreshOpenOnly", "仅刷新已打开会话");

    companion object {
        fun fromRaw(raw: String?): ScheduleMode =
            entries.firstOrNull { it.rawValue == raw } ?: PREOPEN_THEN_REFRESH
    }
}

data class WorkspaceLaunchConfig(
    val profileIds: List<String> = emptyList(),
    val autoSubmit: Boolean = false,
    val delaySec: Double = 0.5,
    val hasCustomSelection: Boolean = false
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("profileIds", JSONArray(profileIds))
        put("autoSubmit", autoSubmit)
        put("delaySec", delaySec)
        put("hasCustomSelection", hasCustomSelection)
    }

    companion object {
        fun fromJson(o: JSONObject?): WorkspaceLaunchConfig {
            if (o == null) return WorkspaceLaunchConfig()
            val ids = mutableListOf<String>()
            val arr = o.optJSONArray("profileIds")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val s = arr.optString(i)
                    if (s.isNotEmpty()) ids.add(s)
                }
            }
            return WorkspaceLaunchConfig(
                profileIds = ids,
                autoSubmit = o.optBoolean("autoSubmit", false),
                delaySec = o.optDouble("delaySec", 0.5).let { if (it.isNaN()) 0.5 else it },
                hasCustomSelection = if (o.has("hasCustomSelection")) o.optBoolean("hasCustomSelection", false) else ids.isNotEmpty()
            )
        }
    }
}

data class ScheduleConfig(
    val targetAtMillis: Long = defaultTimeMillis(),
    val mode: ScheduleMode = ScheduleMode.PREOPEN_THEN_REFRESH,
    val preOpenLeadSec: Int = 30,
    val profileIds: List<String> = emptyList(),
    val hasCustomProfiles: Boolean = false,
    val url: String = Defaults.targetURL,
    val autoSubmit: Boolean = true,
    val submitDelaySec: Double = 0.5,
    val submitJitterSec: Double = 0.0,
    val offsetMs: Int = 0,
    val staggerMs: Int = 0
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("targetAtMillis", targetAtMillis)
        put("mode", mode.rawValue)
        put("preOpenLeadSec", preOpenLeadSec)
        put("profileIds", JSONArray(profileIds))
        put("hasCustomProfiles", hasCustomProfiles)
        put("url", url)
        put("autoSubmit", autoSubmit)
        put("submitDelaySec", submitDelaySec)
        put("submitJitterSec", submitJitterSec)
        put("offsetMs", offsetMs)
        put("staggerMs", staggerMs)
    }

    companion object {
        const val DEFAULT_HOUR = 13

        fun defaultTimeMillis(nowMillis: Long = System.currentTimeMillis()): Long {
            val cal = Calendar.getInstance().apply {
                timeInMillis = nowMillis
                set(Calendar.HOUR_OF_DAY, DEFAULT_HOUR)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            if (cal.timeInMillis > nowMillis + 5_000L) return cal.timeInMillis
            cal.add(Calendar.DAY_OF_YEAR, 1)
            return cal.timeInMillis
        }

        fun nextOccurrenceMillis(savedMillis: Long, nowMillis: Long = System.currentTimeMillis()): Long {
            if (savedMillis > nowMillis + 5_000L) return savedMillis
            val src = Calendar.getInstance().apply { timeInMillis = savedMillis }
            val next = Calendar.getInstance().apply {
                timeInMillis = nowMillis
                set(Calendar.HOUR_OF_DAY, src.get(Calendar.HOUR_OF_DAY))
                set(Calendar.MINUTE, src.get(Calendar.MINUTE))
                set(Calendar.SECOND, src.get(Calendar.SECOND))
                set(Calendar.MILLISECOND, 0)
            }
            if (next.timeInMillis > nowMillis + 5_000L) return next.timeInMillis
            next.add(Calendar.DAY_OF_YEAR, 1)
            return next.timeInMillis
        }

        fun fromJson(o: JSONObject?): ScheduleConfig {
            if (o == null) return ScheduleConfig()
            val d = ScheduleConfig()
            val ids = mutableListOf<String>()
            val arr = o.optJSONArray("profileIds")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val s = arr.optString(i)
                    if (s.isNotEmpty()) ids.add(s)
                }
            }
            return ScheduleConfig(
                targetAtMillis = o.optLong("targetAtMillis", d.targetAtMillis),
                mode = ScheduleMode.fromRaw(o.optString("mode", d.mode.rawValue)),
                preOpenLeadSec = o.optInt("preOpenLeadSec", d.preOpenLeadSec),
                profileIds = ids,
                hasCustomProfiles = if (o.has("hasCustomProfiles")) o.optBoolean("hasCustomProfiles", false) else ids.isNotEmpty(),
                url = o.optString("url", d.url),
                autoSubmit = o.optBoolean("autoSubmit", d.autoSubmit),
                submitDelaySec = o.optDouble("submitDelaySec", d.submitDelaySec).let { if (it.isNaN()) d.submitDelaySec else it },
                submitJitterSec = o.optDouble("submitJitterSec", d.submitJitterSec).let { if (it.isNaN()) d.submitJitterSec else it },
                offsetMs = o.optInt("offsetMs", d.offsetMs),
                staggerMs = o.optInt("staggerMs", d.staggerMs)
            )
        }
    }
}

object Defaults {
    const val targetURL = "https://v.wjx.cn/vm/tghWxdt.aspx"

    val profiles: List<Profile> = listOf(
        Triple("张伟", "E10001", "zhangwei"),
        Triple("李敏", "E10002", "limin"),
        Triple("王强", "E10003", "wangqiang"),
        Triple("刘洋", "E10004", "liuyang"),
        Triple("陈静", "E10005", "chenjing"),
        Triple("杨帆", "E10006", "yangfan"),
        Triple("赵敏", "E10007", "zhaomin"),
        Triple("黄磊", "E10008", "huanglei"),
        Triple("周婷", "E10009", "zhouting"),
        Triple("吴涛", "E10010", "wutao"),
        Triple("徐雯", "E10011", "xuwen"),
        Triple("孙浩", "E10012", "sunhao"),
        Triple("马丽", "E10013", "mali")
    ).mapIndexed { idx, item ->
        Profile(
            id = "preset-${idx + 1}",
            label = String.format(Locale.US, "内置 %02d", idx + 1),
            name = item.first,
            employeeId = item.second,
            email = "${item.third}@company.com"
        )
    }

    val savedURLs: List<SavedURL> = listOf(
        SavedURL(id = "url-default", name = "活动问卷 (默认)", url = targetURL)
    )
}

data class LogEntry(
    val id: String = UUID.randomUUID().toString(),
    val timeMillis: Long = System.currentTimeMillis(),
    val level: Level,
    val source: String,
    val message: String
) {
    enum class Level { INFO, WARN, ERROR }
}

data class Detection(
    val fieldType: String,
    val fieldLabel: String,
    val labelText: String,
    val score: Int,
    val currentValue: String
)

enum class SessionPhase(val label: String, val tint: Color, val needsAttention: Boolean = false) {
    LOADING("加载中", Color(0xFF2563EB)),
    HELD("已预热 · 等待定时", Color(0xFFEA580C)),
    COUNTDOWN("倒计时", Color(0xFFEA580C)),
    NO_FIELDS("未识别字段", Color(0xFF64748B)),
    DETECTED("已识别", Color(0xFF2563EB)),
    FILLED("已填写", Color(0xFF4F46E5)),
    WAITING_SUBMIT("等待提交", Color(0xFF9333EA)),
    SUBMITTING("提交中", Color(0xFF4F46E5)),
    CLICKED("已点击提交", Color(0xFF4F46E5)),
    CAPTCHA("需人工验证", Color(0xFFDC2626), true),
    MISSING_REQUIRED("有未填必填项", Color(0xFFDC2626), true),
    VALIDATION_ERROR("校验未通过", Color(0xFFDC2626), true),
    NO_SUBMIT_BUTTON("无提交按钮", Color(0xFFDC2626), true),
    SUBMITTED("已提交", Color(0xFF16A34A)),
    CANCELLED("已取消提交", Color(0xFF64748B)),
    FAILED("加载失败", Color(0xFFDC2626), true);

    companion object {
        fun fromSubmitStatus(status: String): SessionPhase = when (status) {
            "delay_waiting" -> WAITING_SUBMIT
            "submitting" -> SUBMITTING
            "clicked" -> CLICKED
            "captcha_required" -> CAPTCHA
            "missing_required" -> MISSING_REQUIRED
            "validation_error" -> VALIDATION_ERROR
            "no_submit_button" -> NO_SUBMIT_BUTTON
            "submitted" -> SUBMITTED
            "cancelled" -> CANCELLED
            "skipped_no_fields" -> NO_FIELDS
            else -> FILLED
        }
    }
}

private val schemeRegex = Regex("^[a-zA-Z][a-zA-Z\\d+\\-.]*:")

fun String.normalizedUrl(): String {
    val t = trim()
    if (t.isEmpty()) return ""
    if (schemeRegex.containsMatchIn(t)) return t
    if (t.startsWith("//")) return "https:$t"
    return "https://$t"
}

fun String.urlHostOrNull(): String? = try {
    URI(this.normalizedUrl()).host?.takeIf { it.isNotBlank() }
} catch (_: Exception) {
    null
}

object TimeFormat {
    private val hmsFormat = SimpleDateFormat("HH:mm:ss", Locale.US)
    private val hmsMsFormat = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)
    private val mdHmsFormat = SimpleDateFormat("M月d日 HH:mm:ss", Locale.CHINA)
    private val ymdFormat = SimpleDateFormat("yyyy年M月d日", Locale.CHINA)
    private val hmFormat = SimpleDateFormat("HH:mm", Locale.US)

    @Synchronized
    fun clock(millis: Long): String = hmsFormat.format(Date(millis))

    @Synchronized
    fun logTime(millis: Long): String = hmsMsFormat.format(Date(millis))

    @Synchronized
    fun dateLabel(millis: Long): String = ymdFormat.format(Date(millis))

    @Synchronized
    fun hmLabel(millis: Long): String = hmFormat.format(Date(millis))

    @Synchronized
    fun startLabel(millis: Long): String {
        val now = Calendar.getInstance()
        val target = Calendar.getInstance().apply { timeInMillis = millis }
        val sameYear = now.get(Calendar.YEAR) == target.get(Calendar.YEAR)
        val dayDiff = target.get(Calendar.DAY_OF_YEAR) - now.get(Calendar.DAY_OF_YEAR)
        return when {
            sameYear && dayDiff == 0 -> hmsFormat.format(Date(millis))
            sameYear && dayDiff == 1 -> "明天 " + hmsFormat.format(Date(millis))
            else -> mdHmsFormat.format(Date(millis))
        }
    }
}

fun formatDurationMillis(diffMillis: Long): String {
    val t = diffMillis.coerceAtLeast(0L)
    val totalSec = t / 1000L
    val h = totalSec / 3600L
    val m = (totalSec % 3600L) / 60L
    val s = totalSec % 60L
    val tenth = (t % 1000L) / 100L
    return if (h > 0) {
        String.format(Locale.US, "%d:%02d:%02d", h, m, s)
    } else {
        String.format(Locale.US, "%02d:%02d.%d", m, s, tenth)
    }
}

fun Double.formatCompact(): String {
    return if (this % 1.0 == 0.0) toInt().toString() else toString()
}
