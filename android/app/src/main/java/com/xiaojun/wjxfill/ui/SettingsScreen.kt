@file:OptIn(ExperimentalMaterial3Api::class)

package com.xiaojun.wjxfill.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.Restore
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.xiaojun.wjxfill.BuildConfig
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.AppStore
import com.xiaojun.wjxfill.models.Keywords
import com.xiaojun.wjxfill.models.LogEntry
import com.xiaojun.wjxfill.models.SourceChannel
import com.xiaojun.wjxfill.models.TimeFormat
import com.xiaojun.wjxfill.models.normalizedUrl

private enum class SettingsSubPage { MAIN, KEYWORDS, LOGS, SAVED_URLS }

@Composable
fun SettingsScreen(
    store: AppStore,
    manager: SessionManager
) {
    var subPage by remember { mutableStateOf(SettingsSubPage.MAIN) }

    BackHandler(enabled = subPage != SettingsSubPage.MAIN) {
        subPage = SettingsSubPage.MAIN
    }

    when (subPage) {
        SettingsSubPage.MAIN -> SettingsMainScreen(
            store = store,
            manager = manager,
            onOpenSubPage = { subPage = it }
        )
        SettingsSubPage.KEYWORDS -> KeywordsSubScreen(
            store = store,
            onBack = { subPage = SettingsSubPage.MAIN }
        )
        SettingsSubPage.LOGS -> LogsSubScreen(
            manager = manager,
            onBack = { subPage = SettingsSubPage.MAIN }
        )
        SettingsSubPage.SAVED_URLS -> SavedURLsSubScreen(
            store = store,
            onBack = { subPage = SettingsSubPage.MAIN }
        )
    }
}

@Composable
private fun SettingsMainScreen(
    store: AppStore,
    manager: SessionManager,
    onOpenSubPage: (SettingsSubPage) -> Unit
) {
    val s = store.settings
    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = {
                Text(
                    "设置",
                    style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold)
                )
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent)
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // 智能填写
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader("智能填写", Icons.Rounded.AutoFixHigh)
                    ToggleRow("页面加载后自动填写", s.autoFillOnLoad) { v ->
                        store.updateSettings { it.copy(autoFillOnLoad = v) }
                    }
                    ToggleRow("监听动态加载的题目", s.observeDynamicDom) { v ->
                        store.updateSettings { it.copy(observeDynamicDom = v) }
                    }
                    ToggleRow("自动点击封面「开始作答」", s.autoClickCoverStart) { v ->
                        store.updateSettings { it.copy(autoClickCoverStart = v) }
                    }
                    ToggleRow("覆盖已有内容", s.overwriteFilledFields) { v ->
                        store.updateSettings { it.copy(overwriteFilledFields = v) }
                    }
                    ToggleRow("填写后触发失焦校验", s.triggerBlurValidation) { v ->
                        store.updateSettings { it.copy(triggerBlurValidation = v) }
                    }
                    StepperRow(
                        label = "填写延时 ${s.fillDelayMs} ms",
                        canDec = s.fillDelayMs > 0,
                        canInc = s.fillDelayMs < 3000,
                        onDec = { store.updateSettings { it.copy(fillDelayMs = (it.fillDelayMs - 20).coerceAtLeast(0)) } },
                        onInc = { store.updateSettings { it.copy(fillDelayMs = (it.fillDelayMs + 20).coerceAtMost(3000)) } }
                    )
                }
            }

            // 倒计时
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader("倒计时", Icons.Rounded.Schedule)
                    ToggleRow("倒计时结束自动进入", s.autoEnterCountdown) { v ->
                        store.updateSettings { it.copy(autoEnterCountdown = v) }
                    }
                    StepperRow(
                        label = "进入缓冲 ${s.countdownBufferMs} ms",
                        canDec = s.countdownBufferMs > 0,
                        canInc = s.countdownBufferMs < 3000,
                        onDec = { store.updateSettings { it.copy(countdownBufferMs = (it.countdownBufferMs - 50).coerceAtLeast(0)) } },
                        onInc = { store.updateSettings { it.copy(countdownBufferMs = (it.countdownBufferMs + 50).coerceAtMost(3000)) } }
                    )
                }
            }

            // 提交
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader("提交", Icons.AutoMirrored.Rounded.Send)
                    ToggleRow("提交前检查必填项", s.requireAllRequiredFilled) { v ->
                        store.updateSettings { it.copy(requireAllRequiredFilled = v) }
                    }
                    ToggleRow("自动勾选隐私协议", s.autoCheckPrivacyBox) { v ->
                        store.updateSettings { it.copy(autoCheckPrivacyBox = v) }
                    }
                    ToggleRow("模拟真人点击", s.simulateHumanClick) { v ->
                        store.updateSettings { it.copy(simulateHumanClick = v) }
                    }
                    StepperRow(
                        label = "默认提交延时 ${s.autoSubmitDelayMs} ms",
                        canDec = s.autoSubmitDelayMs > 0,
                        canInc = s.autoSubmitDelayMs < 20000,
                        onDec = { store.updateSettings { it.copy(autoSubmitDelayMs = (it.autoSubmitDelayMs - 50).coerceAtLeast(0)) } },
                        onInc = { store.updateSettings { it.copy(autoSubmitDelayMs = (it.autoSubmitDelayMs + 50).coerceAtMost(20000)) } }
                    )
                    StepperRow(
                        label = "随机抖动 ${s.autoSubmitJitterMs} ms",
                        canDec = s.autoSubmitJitterMs > 0,
                        canInc = s.autoSubmitJitterMs < 10000,
                        onDec = { store.updateSettings { it.copy(autoSubmitJitterMs = (it.autoSubmitJitterMs - 50).coerceAtLeast(0)) } },
                        onInc = { store.updateSettings { it.copy(autoSubmitJitterMs = (it.autoSubmitJitterMs + 50).coerceAtMost(10000)) } }
                    )
                    Text(
                        "遇到人机验证时会暂停并提醒，需要你手动完成。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            // 运行（含 渠道来源）
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader("运行", Icons.Rounded.PhoneAndroid)
                    Text("渠道来源", style = MaterialTheme.typography.bodyMedium)
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        SourceChannel.entries.forEachIndexed { idx, ch ->
                            SegmentedButton(
                                selected = s.sourceChannel == ch,
                                onClick = { store.updateSettings { it.copy(sourceChannel = ch) } },
                                shape = SegmentedButtonDefaults.itemShape(idx, SourceChannel.entries.size)
                            ) {
                                Text(ch.title)
                            }
                        }
                    }
                    Text(
                        "选择「微信」时会模拟微信内置浏览器打开问卷（后台来源渠道显示为微信），切换后对新打开的窗口生效。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    HorizontalDivider(modifier = Modifier.padding(vertical = 2.dp))
                    ToggleRow("定时期间保持屏幕常亮", s.keepScreenAwake) { v ->
                        store.updateSettings { it.copy(keepScreenAwake = v) }
                    }
                }
            }

            // 高级
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    CardHeader("高级", Icons.Rounded.Tune)
                    Spacer(Modifier.height(4.dp))
                    NavRow(Icons.Rounded.Search, "识别关键词") { onOpenSubPage(SettingsSubPage.KEYWORDS) }
                    HorizontalDivider()
                    NavRow(Icons.Rounded.Description, "运行日志", trailing = "${manager.logs.size}") {
                        onOpenSubPage(SettingsSubPage.LOGS)
                    }
                    HorizontalDivider()
                    NavRow(Icons.Rounded.Link, "常用问卷", trailing = "${store.savedURLs.size}") {
                        onOpenSubPage(SettingsSubPage.SAVED_URLS)
                    }
                }
            }

            // 恢复默认设置
            FilledTonalButton(
                onClick = { store.resetSettings() },
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = AppColors.Red.copy(alpha = 0.12f),
                    contentColor = AppColors.Red
                ),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Rounded.Restore, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("恢复默认设置")
            }

            Text(
                "版本 ${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.align(Alignment.CenterHorizontally)
            )
        }
    }
}

@Composable
private fun ToggleRow(
    title: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

@Composable
private fun NavRow(
    icon: ImageVector,
    title: String,
    trailing: String? = null,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.width(10.dp))
        Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        if (trailing != null) {
            Text(trailing, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(4.dp))
        }
        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun KeywordsSubScreen(
    store: AppStore,
    onBack: () -> Unit
) {
    val kw = store.settings.customKeywords
    var nameText by remember { mutableStateOf(kw.name.joinToString(", ")) }
    var empText by remember { mutableStateOf(kw.employeeId.joinToString(", ")) }
    var emailText by remember { mutableStateOf(kw.email.joinToString(", ")) }

    fun split(s: String): List<String> =
        s.split(Regex("[,，\n]+")).map { it.trim() }.filter { it.isNotEmpty() }

    fun saveNow(n: String = nameText, e: String = empText, m: String = emailText) {
        store.updateSettings {
            it.copy(customKeywords = Keywords(name = split(n), employeeId = split(e), email = split(m)))
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text("识别关键词") },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "返回")
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent)
        )
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = nameText,
                        onValueChange = { nameText = it; saveNow(n = it) },
                        label = { Text("姓名关键词") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = empText,
                        onValueChange = { empText = it; saveNow(e = it) },
                        label = { Text("工号关键词") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = emailText,
                        onValueChange = { emailText = it; saveNow(m = it) },
                        label = { Text("邮箱关键词") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(
                        "用逗号或换行分隔，编辑即时保存。页面字段的标题、占位符、name/id 中包含这些词时会被识别。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    FilledTonalButton(
                        onClick = {
                            nameText = Keywords.defaults.name.joinToString(", ")
                            empText = Keywords.defaults.employeeId.joinToString(", ")
                            emailText = Keywords.defaults.email.joinToString(", ")
                            saveNow()
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("恢复默认关键词") }
                }
            }
        }
    }
}

@Composable
private fun LogsSubScreen(
    manager: SessionManager,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text("运行日志") },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "返回")
                }
            },
            actions = {
                IconButton(onClick = {
                    val text = manager.logs.joinToString("\n") {
                        "[${TimeFormat.logTime(it.timeMillis)}] [${it.source}] ${it.message}"
                    }
                    val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    cb?.setPrimaryClip(ClipData.newPlainText("logs", text))
                    Toast.makeText(context, "已复制 ${manager.logs.size} 条日志", Toast.LENGTH_SHORT).show()
                }) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = "复制")
                }
                IconButton(onClick = { manager.clearLogs() }) {
                    Icon(Icons.Rounded.Delete, contentDescription = "清空")
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent)
        )

        if (manager.logs.isEmpty()) {
            Column(
                modifier = Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("暂无日志", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(manager.logs.asReversed(), key = { it.id }) { log ->
                    GlassCard(cornerRadius = 14.dp, contentPadding = PaddingValues(12.dp)) {
                        Row(modifier = Modifier.fillMaxWidth()) {
                            Text(
                                log.source,
                                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold)
                            )
                            Spacer(Modifier.weight(1f))
                            Text(
                                TimeFormat.logTime(log.timeMillis),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Spacer(Modifier.height(4.dp))
                        val col = when (log.level) {
                            LogEntry.Level.INFO -> MaterialTheme.colorScheme.onSurface
                            LogEntry.Level.WARN -> AppColors.Orange
                            LogEntry.Level.ERROR -> AppColors.Red
                        }
                        Text(log.message, style = MaterialTheme.typography.bodySmall, color = col)
                    }
                }
            }
        }
    }
}

@Composable
private fun SavedURLsSubScreen(
    store: AppStore,
    onBack: () -> Unit
) {
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text("常用问卷") },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "返回")
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent)
        )
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            store.savedURLs.forEach { item ->
                GlassCard(cornerRadius = 16.dp, contentPadding = PaddingValues(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(item.name, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                            Text(
                                item.url,
                                style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        IconButton(onClick = { store.deleteSavedURL(item.id) }) {
                            Icon(Icons.Rounded.Delete, contentDescription = "删除", tint = AppColors.Red)
                        }
                    }
                }
            }

            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("添加常用问卷", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("名称") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = url,
                        onValueChange = { url = it },
                        label = { Text("https://...") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            store.addSavedURL(name, url)
                            name = ""
                            url = ""
                        },
                        enabled = url.normalizedUrl().isNotEmpty(),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("添加")
                    }
                }
            }
        }
    }
}
