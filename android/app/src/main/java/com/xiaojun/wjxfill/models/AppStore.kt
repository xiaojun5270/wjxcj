package com.xiaojun.wjxfill.models

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale

class AppStore(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences("wjxfill_store", Context.MODE_PRIVATE)
    private val snapshotFile = File(appContext.filesDir, "wjxfill_store_v1.json")

    var profiles by mutableStateOf(Defaults.profiles)
        private set
    var savedURLs by mutableStateOf(Defaults.savedURLs)
        private set
    var settings by mutableStateOf(AppSettings())
        private set
    var targetURL by mutableStateOf(Defaults.targetURL)
        private set
    var schedule by mutableStateOf(ScheduleConfig())
        private set
    var recentURLs by mutableStateOf<List<String>>(emptyList())
        private set
    var workspaceLaunch by mutableStateOf(WorkspaceLaunchConfig())
        private set

    init {
        loadAll()
    }

    val enabledProfiles: List<Profile> get() = profiles.filter { it.enabled }

    fun profile(id: String): Profile? = profiles.firstOrNull { it.id == id }

    fun nextDefaultLabel(excludingId: String? = null, extraUsed: Set<String> = emptySet()): String {
        val others = profiles.filter { it.id != excludingId }
        val used = extraUsed + others.map { it.label.trim() }
        var maxNum = others.size + extraUsed.size
        for (lbl in used) {
            if (lbl.startsWith("名单")) {
                val num = lbl.removePrefix("名单").trim().toIntOrNull()
                if (num != null && num > maxNum) maxNum = num
            }
        }
        var n = maxOf(1, maxNum + 1)
        while (String.format(Locale.US, "名单 %02d", n) in used) {
            n++
        }
        return String.format(Locale.US, "名单 %02d", n)
    }

    fun updateProfiles(next: List<Profile>) {
        profiles = next
        persistAll()
    }

    fun upsertProfile(p: Profile) {
        val trimmedLabel = p.label.trim()
        val item = p.copy(
            name = p.name.trim(),
            employeeId = p.employeeId.trim(),
            email = p.email.trim(),
            label = trimmedLabel.ifEmpty { nextDefaultLabel(excludingId = p.id) }
        )
        val idx = profiles.indexOfFirst { it.id == item.id }
        profiles = if (idx >= 0) {
            profiles.toMutableList().apply { this[idx] = item }
        } else {
            profiles + item
        }
        persistAll()
    }

    fun deleteProfile(id: String) {
        profiles = profiles.filterNot { it.id == id }
        if (id in workspaceLaunch.profileIds) {
            workspaceLaunch = workspaceLaunch.copy(
                profileIds = workspaceLaunch.profileIds.filterNot { it == id },
                hasCustomSelection = true
            )
        }
        if (id in schedule.profileIds) {
            schedule = schedule.copy(
                profileIds = schedule.profileIds.filterNot { it == id },
                hasCustomProfiles = true
            )
        }
        persistAll()
    }

    fun toggleProfileEnabled(id: String) {
        profiles = profiles.map { if (it.id == id) it.copy(enabled = !it.enabled) else it }
        persistAll()
    }

    fun clearProfiles() {
        profiles = emptyList()
        workspaceLaunch = workspaceLaunch.copy(profileIds = emptyList(), hasCustomSelection = true)
        schedule = schedule.copy(profileIds = emptyList(), hasCustomProfiles = true)
        persistAll()
    }

    fun updateSavedURLs(next: List<SavedURL>) {
        savedURLs = next
        persistAll()
    }

    fun addSavedURL(name: String, url: String) {
        val n = url.normalizedUrl()
        if (n.isEmpty()) return
        val label = name.trim().ifEmpty { n.urlHostOrNull() ?: "问卷" }
        savedURLs = savedURLs + SavedURL(name = label, url = n)
        persistAll()
    }

    fun deleteSavedURL(id: String) {
        savedURLs = savedURLs.filterNot { it.id == id }
        persistAll()
    }

    fun saveAsFavorite(url: String) {
        val n = url.normalizedUrl()
        if (n.isEmpty() || savedURLs.any { it.url == n }) return
        savedURLs = savedURLs + SavedURL(name = n.urlHostOrNull() ?: "问卷", url = n)
        persistAll()
    }

    fun updateTargetURL(next: String) {
        if (targetURL == next) return
        targetURL = next
        persistAll()
    }

    fun rememberURL(url: String) {
        val n = url.normalizedUrl()
        if (n.isEmpty()) return
        val host = n.urlHostOrNull() ?: return
        if (!host.contains(".")) return
        if (recentURLs.firstOrNull() == n) return
        recentURLs = (listOf(n) + recentURLs.filterNot { it == n }).take(10)
        persistAll()
    }

    fun updateSettings(transform: (AppSettings) -> AppSettings) {
        settings = transform(settings)
        persistAll()
    }

    fun resetSettings() {
        settings = AppSettings()
        persistAll()
    }

    fun updateSchedule(transform: (ScheduleConfig) -> ScheduleConfig) {
        schedule = transform(schedule)
        persistAll()
    }

    fun updateWorkspaceLaunch(transform: (WorkspaceLaunchConfig) -> WorkspaceLaunchConfig) {
        workspaceLaunch = transform(workspaceLaunch)
        persistAll()
    }

    fun importProfiles(raw: String): Int {
        val text = raw.trim()
        if (text.isEmpty()) return 0
        val imported = mutableListOf<Profile>()
        val assignedLabels = mutableSetOf<String>()

        fun resolvedLabel(rawLabel: String): String {
            val trimmed = rawLabel.trim()
            if (trimmed.isNotEmpty()) {
                assignedLabels.add(trimmed)
                return trimmed
            }
            val generated = nextDefaultLabel(extraUsed = assignedLabels)
            assignedLabels.add(generated)
            return generated
        }

        if (text.startsWith("[")) {
            try {
                val arr = JSONArray(text)
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val name = item.optString("name", "").trim()
                    val emp = item.optString("employeeId", "").trim()
                    val email = item.optString("email", "").trim()
                    if (name.isEmpty() && emp.isEmpty() && email.isEmpty()) continue
                    imported.add(
                        Profile(
                            label = resolvedLabel(item.optString("label", "")),
                            name = name,
                            employeeId = emp,
                            email = email,
                            enabled = item.optBoolean("enabled", true)
                        )
                    )
                }
            } catch (_: Exception) {}
        }

        if (imported.isEmpty()) {
            val sepRegex = Regex("[\t,，;；]+")
            for (line in text.lines()) {
                val l = line.trim()
                if (l.isEmpty()) continue
                var parts = l.split(sepRegex).map { it.trim() }
                if (parts.size == 1) {
                    parts = l.split(Regex("\\s+")).map { it.trim() }
                }
                val name = parts.getOrNull(0) ?: ""
                if (name == "姓名") continue
                val emp = parts.getOrNull(1) ?: ""
                val email = parts.getOrNull(2) ?: ""
                val rawLabel = parts.getOrNull(3) ?: ""
                if (name.isEmpty() && emp.isEmpty() && email.isEmpty()) continue
                imported.add(Profile(label = resolvedLabel(rawLabel), name = name, employeeId = emp, email = email))
            }
        }

        if (imported.isNotEmpty()) {
            profiles = profiles + imported
            persistAll()
        }
        return imported.size
    }

    fun exportCsv(): String {
        fun esc(s: String): String =
            if (s.contains(",") || s.contains("\"")) "\"" + s.replace("\"", "\"\"") + "\"" else s
        val sb = StringBuilder("\uFEFF姓名,工号,邮箱,备注,启用\n")
        for (p in profiles) {
            sb.append(
                listOf(p.name, p.employeeId, p.email, p.label, if (p.enabled) "是" else "否")
                    .joinToString(",") { esc(it) }
            ).append('\n')
        }
        return sb.toString()
    }

    fun flush() {
        persistAll()
    }

    private fun loadAll() {
        val raw = runCatching {
            if (snapshotFile.exists()) snapshotFile.readText(Charsets.UTF_8) else null
        }.getOrNull() ?: prefs.getString("snapshot_json", null)

        val root = raw?.let { runCatching { JSONObject(it) }.getOrNull() }

        val loadedProfiles = root?.optJSONArray("profiles")?.let { arr ->
            List(arr.length()) { i -> arr.optJSONObject(i)?.let { Profile.fromJson(it) } }.filterNotNull()
        } ?: Defaults.profiles
        profiles = loadedProfiles

        savedURLs = root?.optJSONArray("savedURLs")?.let { arr ->
            List(arr.length()) { i -> arr.optJSONObject(i)?.let { SavedURL.fromJson(it) } }.filterNotNull()
        } ?: Defaults.savedURLs

        settings = AppSettings.fromJson(root?.optJSONObject("settings"))
        targetURL = if (root != null && root.has("targetURL")) root.optString("targetURL", Defaults.targetURL) else Defaults.targetURL

        recentURLs = root?.optJSONArray("recentURLs")?.let { arr ->
            List(arr.length()) { i -> arr.optString(i) }.filter { it.isNotEmpty() }
        } ?: emptyList()

        val defaultIds = loadedProfiles.filter { it.enabled }.take(3).map { it.id }

        val schedObj = root?.optJSONObject("schedule")
        schedule = if (schedObj != null) {
            val loaded = ScheduleConfig.fromJson(schedObj)
            val fixedIds = if (!loaded.hasCustomProfiles && loaded.profileIds.isEmpty()) defaultIds else loaded.profileIds
            loaded.copy(
                profileIds = fixedIds,
                targetAtMillis = ScheduleConfig.nextOccurrenceMillis(loaded.targetAtMillis)
            )
        } else {
            ScheduleConfig(profileIds = defaultIds)
        }

        val launchObj = root?.optJSONObject("workspaceLaunch")
        workspaceLaunch = if (launchObj != null) {
            val loaded = WorkspaceLaunchConfig.fromJson(launchObj)
            val fixedIds = if (!loaded.hasCustomSelection && loaded.profileIds.isEmpty()) defaultIds else loaded.profileIds
            loaded.copy(profileIds = fixedIds)
        } else {
            WorkspaceLaunchConfig(profileIds = defaultIds)
        }
    }

    private fun persistAll() {
        val root = JSONObject().apply {
            put("profiles", JSONArray().apply { profiles.forEach { put(it.toJson()) } })
            put("savedURLs", JSONArray().apply { savedURLs.forEach { put(it.toJson()) } })
            put("settings", settings.toJson())
            put("targetURL", targetURL)
            put("schedule", schedule.toJson())
            put("recentURLs", JSONArray(recentURLs))
            put("workspaceLaunch", workspaceLaunch.toJson())
        }
        val text = root.toString()
        prefs.edit().putString("snapshot_json", text).apply()
        runCatching {
            val tmp = File(appContext.filesDir, "wjxfill_store_v1.json.tmp")
            tmp.writeText(text, Charsets.UTF_8)
            if (!tmp.renameTo(snapshotFile)) {
                snapshotFile.writeText(text, Charsets.UTF_8)
            }
        }
    }
}
