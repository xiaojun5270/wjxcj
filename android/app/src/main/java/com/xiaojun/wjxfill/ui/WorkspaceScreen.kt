@file:OptIn(ExperimentalMaterial3Api::class)

package com.xiaojun.wjxfill.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xiaojun.wjxfill.engine.FormSession
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.AppStore
import com.xiaojun.wjxfill.models.SessionPhase
import com.xiaojun.wjxfill.models.TimeFormat
import com.xiaojun.wjxfill.models.formatCompact
import com.xiaojun.wjxfill.models.urlHostOrNull
import kotlinx.coroutines.launch

@Composable
fun WorkspaceScreen(
    store: AppStore,
    manager: SessionManager,
    onNavigateToSchedule: () -> Unit,
    onOpenSession: (FormSession) -> Unit
) {
    val scope = rememberCoroutineScope()
    var launchExpanded by remember { mutableStateOf(false) }
    var launching by remember { mutableStateOf(false) }
    var showURLPicker by remember { mutableStateOf(false) }
    var topMenuExpanded by remember { mutableStateOf(false) }
    var pickMenuExpanded by remember { mutableStateOf(false) }

    val delays = remember { listOf(0.0, 0.5, 2.0, 3.0, 5.0, 8.0) }
    val enabledIds = store.enabledProfiles.map { it.id }.toSet()
    val selectedIds = store.workspaceLaunch.profileIds.filter { it in enabledIds }.toSet()

    fun setSelection(ids: Set<String>) {
        val ordered = store.enabledProfiles.map { it.id }.filter { it in ids }
        store.updateWorkspaceLaunch { it.copy(profileIds = ordered, hasCustomSelection = true) }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = {
                Text(
                    "表单助手",
                    style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold)
                )
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
            actions = {
                Box {
                    IconButton(
                        onClick = { topMenuExpanded = true },
                        enabled = manager.sessions.isNotEmpty()
                    ) {
                        Icon(Icons.Rounded.MoreVert, contentDescription = "更多操作")
                    }
                    DropdownMenu(
                        expanded = topMenuExpanded,
                        onDismissRequest = { topMenuExpanded = false }
                    ) {
                        DropdownMenuItem(
                            text = { Text("全部重新填写") },
                            leadingIcon = { Icon(Icons.Rounded.AutoFixHigh, contentDescription = null) },
                            onClick = { topMenuExpanded = false; manager.refillAll() }
                        )
                        DropdownMenuItem(
                            text = { Text("全部刷新") },
                            leadingIcon = { Icon(Icons.Rounded.Refresh, contentDescription = null) },
                            onClick = { topMenuExpanded = false; manager.reloadAll() }
                        )
                        DropdownMenuItem(
                            text = { Text("全部立即提交") },
                            leadingIcon = { Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null) },
                            onClick = { topMenuExpanded = false; manager.submitAll() }
                        )
                        HorizontalDivider()
                        DropdownMenuItem(
                            text = { Text("一键关闭全部窗口", color = AppColors.Red) },
                            leadingIcon = { Icon(Icons.Rounded.Cancel, contentDescription = null, tint = AppColors.Red) },
                            onClick = { topMenuExpanded = false; manager.closeAll() }
                        )
                    }
                }
            }
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Overview card
            val s = manager.summary
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(0.9f)) {
                            Text(
                                "当前时间",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            ClockText(
                                style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold)
                            )
                        }

                        Box(
                            modifier = Modifier
                                .padding(horizontal = 10.dp)
                                .width(1.dp)
                                .height(34.dp)
                                .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f))
                        )

                        Column(
                            modifier = Modifier
                                .weight(1.3f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable(onClick = onNavigateToSchedule)
                                .padding(vertical = 2.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                val accent = if (manager.scheduleArmed) AppColors.Orange else MaterialTheme.colorScheme.primary
                                Icon(
                                    imageVector = Icons.Rounded.Alarm,
                                    contentDescription = null,
                                    tint = accent,
                                    modifier = Modifier.size(14.dp)
                                )
                                Text(
                                    "开始填写",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                val badgeColor = if (manager.scheduleArmed) AppColors.Orange else AppColors.Slate
                                Surface(
                                    shape = CircleShape,
                                    color = badgeColor.copy(alpha = 0.14f)
                                ) {
                                    Text(
                                        text = if (manager.scheduleArmed) "已启动" else "未启动",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = badgeColor,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp)
                                    )
                                }
                            }
                            Text(
                                text = TimeFormat.startLabel(manager.fireAtMillis),
                                style = MaterialTheme.typography.titleLarge.copy(
                                    fontWeight = FontWeight.Bold,
                                    fontFeatureSettings = "tnum"
                                ),
                                color = if (manager.scheduleArmed) AppColors.Orange else MaterialTheme.colorScheme.primary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    if (manager.scheduleArmed) {
                        CountdownText(
                            targetMillis = manager.fireAtMillis,
                            prefix = if (manager.schedulePreOpened) "已预热 · 距离开始 " else "距离开始 ",
                            style = MaterialTheme.typography.bodySmall,
                            color = AppColors.Orange
                        )
                    } else {
                        Text(
                            text = "${store.enabledProfiles.size} 个启用名单 · ${manager.freeProfiles.size} 个空闲 · 渠道：${store.settings.sourceChannel.title}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }

                    Row(modifier = Modifier.fillMaxWidth()) {
                        StatTile(s.total, "会话", AppColors.Indigo, Modifier.weight(1f))
                        StatTile(s.waiting, "等待", AppColors.Orange, Modifier.weight(1f))
                        StatTile(s.submitted, "已提交", AppColors.Green, Modifier.weight(1f))
                        StatTile(s.attention, "需处理", AppColors.Red, Modifier.weight(1f))
                    }
                }
            }

            // Target URL card
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader(
                        title = "目标问卷",
                        icon = Icons.Rounded.Link,
                        trailing = {
                            FilledTonalButton(
                                onClick = { showURLPicker = true },
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                                modifier = Modifier.height(32.dp)
                            ) {
                                Text("管理", style = MaterialTheme.typography.labelMedium)
                            }
                        }
                    )
                    URLField(
                        text = store.targetURL,
                        onTextChange = { store.updateTargetURL(it) },
                        store = store
                    )
                }
            }

            // Collapsible Multi-Open card
            val cfg = store.workspaceLaunch
            val summaryText = buildString {
                append("已选 ${selectedIds.size} 人 · ")
                if (cfg.autoSubmit) {
                    append(if (cfg.delaySec == 0.0) "自动立即提交" else "自动提交(${cfg.delaySec.formatCompact()}秒)")
                } else {
                    append("仅自动填写")
                }
            }

            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(if (launchExpanded) 14.dp else 0.dp)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .clickable { launchExpanded = !launchExpanded },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(Icons.Rounded.Layers, contentDescription = null, modifier = Modifier.size(20.dp))
                                Text(
                                    "多开填报",
                                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)
                                )
                            }
                            if (!launchExpanded) {
                                Text(
                                    summaryText,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }

                        if (launchExpanded) {
                            Box {
                                FilledTonalButton(
                                    onClick = { pickMenuExpanded = true },
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                    modifier = Modifier.height(32.dp)
                                ) {
                                    Text("已选 ${selectedIds.size}", style = MaterialTheme.typography.labelMedium)
                                }
                                DropdownMenu(
                                    expanded = pickMenuExpanded,
                                    onDismissRequest = { pickMenuExpanded = false }
                                ) {
                                    DropdownMenuItem(
                                        text = { Text("选择空闲") },
                                        onClick = {
                                            pickMenuExpanded = false
                                            setSelection(manager.freeProfiles.map { it.id }.toSet())
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("全选") },
                                        onClick = {
                                            pickMenuExpanded = false
                                            setSelection(store.enabledProfiles.map { it.id }.toSet())
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("清空") },
                                        onClick = {
                                            pickMenuExpanded = false
                                            setSelection(emptySet())
                                        }
                                    )
                                }
                            }
                            Spacer(Modifier.width(6.dp))
                        }

                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                if (!launchExpanded) {
                                    Text("展开", style = MaterialTheme.typography.labelMedium)
                                }
                                Icon(
                                    imageVector = if (launchExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }

                    AnimatedVisibility(visible = launchExpanded) {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            ProfilePickerGrid(
                                store = store,
                                manager = manager,
                                selection = selectedIds,
                                onToggle = { pid ->
                                    val next = if (pid in selectedIds) selectedIds - pid else selectedIds + pid
                                    setSelection(next)
                                }
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    Icons.AutoMirrored.Rounded.Send,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.width(8.dp))
                                Text("填完自动提交", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                                Switch(
                                    checked = cfg.autoSubmit,
                                    onCheckedChange = { checked ->
                                        store.updateWorkspaceLaunch { it.copy(autoSubmit = checked) }
                                    }
                                )
                            }

                            AnimatedVisibility(visible = cfg.autoSubmit) {
                                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(
                                        "提交延时",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    ChipRow(
                                        options = delays,
                                        selected = cfg.delaySec,
                                        label = { if (it == 0.0) "立即" else "${it.formatCompact()}秒" },
                                        onSelect = { d ->
                                            store.updateWorkspaceLaunch { it.copy(delaySec = d) }
                                        }
                                    )
                                }
                            }

                            Button(
                                onClick = {
                                    launching = true
                                    scope.launch {
                                        val orderedIds = store.enabledProfiles.map { it.id }.filter { it in selectedIds }
                                        val n = manager.launch(
                                            profileIds = orderedIds,
                                            url = store.targetURL,
                                            autoSubmit = cfg.autoSubmit,
                                            delaySec = cfg.delaySec,
                                            staggerMs = 180
                                        )
                                        launching = false
                                        if (n > 0) launchExpanded = false
                                    }
                                },
                                enabled = selectedIds.isNotEmpty() && !launching,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp),
                                shape = RoundedCornerShape(14.dp)
                            ) {
                                if (launching) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        strokeWidth = 2.dp,
                                        color = Color.White
                                    )
                                } else {
                                    Icon(Icons.Rounded.Bolt, contentDescription = null)
                                }
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    "一键多开（${selectedIds.size} 个）",
                                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold)
                                )
                            }
                        }
                    }
                }
            }

            // Sessions header with direct One-Click Close button
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "会话",
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)
                )
                if (manager.sessions.isNotEmpty()) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "${manager.sessions.size} 个",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Spacer(Modifier.weight(1f))
                if (manager.sessions.isNotEmpty()) {
                    FilledTonalButton(
                        onClick = { manager.closeAll() },
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = AppColors.Red.copy(alpha = 0.14f),
                            contentColor = AppColors.Red
                        ),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                        modifier = Modifier.height(34.dp)
                    ) {
                        Icon(Icons.Rounded.Cancel, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("一键关闭", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold))
                    }
                }
            }

            if (manager.sessions.isEmpty()) {
                GlassCard {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            Icons.Rounded.Layers,
                            contentDescription = null,
                            modifier = Modifier.size(36.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
                        )
                        Text("还没有打开的会话", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                        Text(
                            "展开「多开填报」选择名单后点击「一键多开」，每个名单会在独立窗口中打开问卷并自动识别填写。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center
                        )
                    }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    manager.sessions.forEach { session ->
                        SessionRowCard(
                            session = session,
                            onClick = { onOpenSession(session) },
                            onClose = { manager.close(session) }
                        )
                    }
                }
            }
        }
    }

    if (showURLPicker) {
        URLPickerSheet(
            currentUrl = store.targetURL,
            store = store,
            onSelect = {
                store.updateTargetURL(it)
                showURLPicker = false
            },
            onDismiss = { showURLPicker = false }
        )
    }
}

@Composable
private fun SessionRowCard(
    session: FormSession,
    onClick: () -> Unit,
    onClose: () -> Unit
) {
    GlassCard(
        tint = if (session.phase.needsAttention) AppColors.Red else null,
        cornerRadius = 20.dp,
        contentPadding = PaddingValues(14.dp),
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            AvatarCircle(text = session.profile.initial, tint = session.phase.tint)
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        session.profile.name,
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (session.profile.employeeId.isNotEmpty()) {
                        Text(
                            session.profile.employeeId,
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                when {
                    session.phase == SessionPhase.COUNTDOWN && session.countdownTargetMillis != null -> {
                        CountdownText(
                            targetMillis = session.countdownTargetMillis!!,
                            prefix = "距离开放 ",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    session.phase == SessionPhase.WAITING_SUBMIT && session.submitAtMillis != null -> {
                        CountdownText(
                            targetMillis = session.submitAtMillis!!,
                            suffix = " 后提交",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    session.message.isNotEmpty() -> {
                        Text(
                            session.message,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    else -> {
                        Text(
                            session.title.ifEmpty { session.launchURL.urlHostOrNull() ?: "" },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
            StatusBadge(phase = session.phase)
            IconButton(
                onClick = onClose,
                modifier = Modifier.size(30.dp)
            ) {
                Icon(
                    Icons.Rounded.Close,
                    contentDescription = "关闭",
                    modifier = Modifier.size(16.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        if (session.isLoading) {
            Spacer(Modifier.height(8.dp))
            LinearProgressIndicator(
                progress = { session.progress.toFloat().coerceIn(0f, 1f) },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(3.dp)
                    .clip(CircleShape)
            )
        }
    }
}
