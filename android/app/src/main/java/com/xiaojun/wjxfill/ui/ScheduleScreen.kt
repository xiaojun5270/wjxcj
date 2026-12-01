@file:OptIn(ExperimentalMaterial3Api::class)

package com.xiaojun.wjxfill.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.People
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.Whatshot
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.AppStore
import com.xiaojun.wjxfill.models.ScheduleConfig
import com.xiaojun.wjxfill.models.ScheduleMode
import com.xiaojun.wjxfill.models.TimeFormat
import com.xiaojun.wjxfill.models.formatCompact
import kotlinx.coroutines.launch
import java.util.Calendar

@Composable
fun ScheduleScreen(
    store: AppStore,
    manager: SessionManager
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var errorText by remember { mutableStateOf<String?>(null) }
    var advancedExpanded by remember { mutableStateOf(false) }
    var pickMenuExpanded by remember { mutableStateOf(false) }

    val leadOptions = remember { listOf(-1, 0, 10, 30, 60, 120) }
    val delayOptions = remember { listOf(0.0, 0.5, 1.0, 2.0, 3.0, 5.0, 8.0, 10.0) }
    val sched = store.schedule
    val locked = manager.scheduleArmed

    fun align(field: Int) {
        val cal = Calendar.getInstance().apply {
            set(Calendar.MILLISECOND, 0)
            set(Calendar.SECOND, 0)
            if (field == Calendar.HOUR_OF_DAY) {
                set(Calendar.MINUTE, 0)
                add(Calendar.HOUR_OF_DAY, 1)
            } else {
                add(Calendar.MINUTE, 1)
            }
        }
        store.updateSchedule { it.copy(targetAtMillis = cal.timeInMillis) }
    }

    fun pickDate() {
        val cal = Calendar.getInstance().apply { timeInMillis = sched.targetAtMillis }
        DatePickerDialog(
            context,
            { _, year, month, day ->
                val next = Calendar.getInstance().apply {
                    timeInMillis = sched.targetAtMillis
                    set(Calendar.YEAR, year)
                    set(Calendar.MONTH, month)
                    set(Calendar.DAY_OF_MONTH, day)
                }
                store.updateSchedule { it.copy(targetAtMillis = next.timeInMillis) }
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show()
    }

    fun pickTime() {
        val cal = Calendar.getInstance().apply { timeInMillis = sched.targetAtMillis }
        TimePickerDialog(
            context,
            { _, hour, minute ->
                val next = Calendar.getInstance().apply {
                    timeInMillis = sched.targetAtMillis
                    set(Calendar.HOUR_OF_DAY, hour)
                    set(Calendar.MINUTE, minute)
                    set(Calendar.SECOND, 0)
                    set(Calendar.MILLISECOND, 0)
                }
                store.updateSchedule { it.copy(targetAtMillis = next.timeInMillis) }
            },
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE),
            true
        ).show()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = {
                Text(
                    "定时填报",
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
            // Countdown hero card
            GlassCard(tint = if (manager.scheduleArmed) AppColors.Orange else null) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = when {
                            manager.scheduleArmed && manager.schedulePreOpened -> "已预热，等待准点刷新"
                            manager.scheduleArmed -> "定时已启动"
                            else -> "定时未启动"
                        },
                        style = MaterialTheme.typography.labelLarge,
                        color = if (manager.scheduleArmed) AppColors.Orange else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    CountdownText(
                        targetMillis = manager.fireAtMillis,
                        style = MaterialTheme.typography.displayLarge.copy(
                            fontSize = 48.sp,
                            fontWeight = FontWeight.Bold
                        ),
                        color = if (manager.scheduleArmed) AppColors.Orange else MaterialTheme.colorScheme.onSurface
                    )
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("当前", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        ClockText(style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium))
                        Text("·", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("开始填写", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            text = TimeFormat.startLabel(manager.fireAtMillis),
                            style = MaterialTheme.typography.bodySmall.copy(
                                fontWeight = FontWeight.SemiBold,
                                fontFeatureSettings = "tnum"
                            ),
                            color = if (manager.scheduleArmed) AppColors.Orange else MaterialTheme.colorScheme.primary
                        )
                    }
                    if (manager.scheduleSummary.isNotEmpty()) {
                        Spacer(Modifier.height(4.dp))
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = AppColors.Green, modifier = Modifier.size(16.dp))
                            Text(manager.scheduleSummary, style = MaterialTheme.typography.bodySmall, color = AppColors.Green)
                        }
                    }
                }
            }

            // Open time card (only 13:00整, 下一整分, 下一整点 — no +10s/+30s/+1m/+5m!)
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader("开放时间", Icons.Rounded.Schedule)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("开始填写时间", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable(enabled = !locked) { pickDate() }
                            ) {
                                Text(
                                    text = TimeFormat.dateLabel(sched.targetAtMillis),
                                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable(enabled = !locked) { pickTime() }
                            ) {
                                Text(
                                    text = TimeFormat.hmLabel(sched.targetAtMillis),
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        fontWeight = FontWeight.Medium,
                                        fontFeatureSettings = "tnum"
                                    ),
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        PillChip(title = "13:00整", enabled = !locked) {
                            store.updateSchedule { it.copy(targetAtMillis = ScheduleConfig.defaultTimeMillis()) }
                        }
                        PillChip(title = "下一整分", enabled = !locked) { align(Calendar.MINUTE) }
                        PillChip(title = "下一整点", enabled = !locked) { align(Calendar.HOUR_OF_DAY) }
                    }
                }
            }

            // Survey & Profiles card
            val validEnabledIds = store.enabledProfiles.map { it.id }.toSet()
            val selectedScheduleIds = sched.profileIds.filter { it in validEnabledIds }.toSet()
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader(
                        title = "问卷与名单",
                        icon = Icons.Rounded.People,
                        trailing = {
                            Box {
                                FilledTonalButton(
                                    onClick = { pickMenuExpanded = true },
                                    enabled = !locked,
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                    modifier = Modifier.height(32.dp)
                                ) {
                                    Text("已选 ${selectedScheduleIds.size}", style = MaterialTheme.typography.labelMedium)
                                }
                                DropdownMenu(
                                    expanded = pickMenuExpanded,
                                    onDismissRequest = { pickMenuExpanded = false }
                                ) {
                                    DropdownMenuItem(
                                        text = { Text("全选") },
                                        onClick = {
                                            pickMenuExpanded = false
                                            store.updateSchedule {
                                                it.copy(
                                                    profileIds = store.enabledProfiles.map { p -> p.id },
                                                    hasCustomProfiles = true
                                                )
                                            }
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("清空") },
                                        onClick = {
                                            pickMenuExpanded = false
                                            store.updateSchedule { it.copy(profileIds = emptyList(), hasCustomProfiles = true) }
                                        }
                                    )
                                }
                            }
                        }
                    )
                    URLField(
                        text = sched.url,
                        onTextChange = { next -> store.updateSchedule { it.copy(url = next) } },
                        store = store,
                        showWorkspaceOption = true,
                        enabled = !locked
                    )
                    ProfilePickerGrid(
                        store = store,
                        manager = manager,
                        selection = sched.profileIds.toSet(),
                        enabled = !locked,
                        onToggle = { pid ->
                            val cur = sched.profileIds.toSet()
                            val nextSet = if (pid in cur) cur - pid else cur + pid
                            val ordered = store.enabledProfiles.map { it.id }.filter { it in nextSet }
                            store.updateSchedule { it.copy(profileIds = ordered, hasCustomProfiles = true) }
                        }
                    )
                }
            }

            // Execution mode & auto-submit card
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader("执行方式", Icons.Rounded.Settings)
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        ScheduleMode.entries.forEachIndexed { index, mode ->
                            SegmentedButton(
                                selected = sched.mode == mode,
                                onClick = { store.updateSchedule { it.copy(mode = mode) } },
                                enabled = !locked,
                                shape = SegmentedButtonDefaults.itemShape(index, ScheduleMode.entries.size)
                            ) {
                                Text(mode.title, style = MaterialTheme.typography.labelMedium, maxLines = 1)
                            }
                        }
                    }

                    if (sched.mode == ScheduleMode.PREOPEN_THEN_REFRESH) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("提前预开", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            ChipRow(
                                options = leadOptions,
                                selected = sched.preOpenLeadSec,
                                enabled = !locked,
                                label = { v ->
                                    when {
                                        v < 0 -> "立即"
                                        v == 0 -> "不预开"
                                        v >= 60 -> "${v / 60}分钟"
                                        else -> "${v}秒"
                                    }
                                },
                                onSelect = { v -> store.updateSchedule { it.copy(preOpenLeadSec = v) } }
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("填完自动提交", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        Switch(
                            checked = sched.autoSubmit,
                            enabled = !locked,
                            onCheckedChange = { v -> store.updateSchedule { it.copy(autoSubmit = v) } }
                        )
                    }

                    AnimatedVisibility(visible = sched.autoSubmit) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("提交延时", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            ChipRow(
                                options = delayOptions,
                                selected = sched.submitDelaySec,
                                enabled = !locked,
                                label = { if (it == 0.0) "立即" else "${it.formatCompact()}秒" },
                                onSelect = { v -> store.updateSchedule { it.copy(submitDelaySec = v) } }
                            )
                        }
                    }
                }
            }

            // Advanced parameters card
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(if (advancedExpanded) 12.dp else 0.dp)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { advancedExpanded = !advancedExpanded },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.Tune, contentDescription = null, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            "高级参数",
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                            modifier = Modifier.weight(1f)
                        )
                        Icon(
                            imageVector = if (advancedExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                            contentDescription = null
                        )
                    }
                    AnimatedVisibility(visible = advancedExpanded) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            StepperRow(
                                label = "时间偏移 ${sched.offsetMs} ms",
                                enabled = !locked,
                                canDec = sched.offsetMs > -5000,
                                canInc = sched.offsetMs < 5000,
                                onDec = { store.updateSchedule { it.copy(offsetMs = (it.offsetMs - 50).coerceAtLeast(-5000)) } },
                                onInc = { store.updateSchedule { it.copy(offsetMs = (it.offsetMs + 50).coerceAtMost(5000)) } }
                            )
                            StepperRow(
                                label = "会话间隔 ${sched.staggerMs} ms",
                                enabled = !locked,
                                canDec = sched.staggerMs > 0,
                                canInc = sched.staggerMs < 5000,
                                onDec = { store.updateSchedule { it.copy(staggerMs = (it.staggerMs - 50).coerceAtLeast(0)) } },
                                onInc = { store.updateSchedule { it.copy(staggerMs = (it.staggerMs + 50).coerceAtMost(5000)) } }
                            )
                            StepperRow(
                                label = "随机抖动 ${sched.submitJitterSec.formatCompact()} 秒",
                                enabled = !locked,
                                canDec = sched.submitJitterSec > 0.0,
                                canInc = sched.submitJitterSec < 10.0,
                                onDec = { store.updateSchedule { it.copy(submitJitterSec = (it.submitJitterSec - 0.5).coerceAtLeast(0.0)) } },
                                onInc = { store.updateSchedule { it.copy(submitJitterSec = (it.submitJitterSec + 0.5).coerceAtMost(10.0)) } }
                            )
                        }
                    }
                }
            }

            // Action bar
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (manager.scheduleArmed) {
                    Button(
                        onClick = { manager.cancelSchedule() },
                        colors = ButtonDefaults.buttonColors(containerColor = AppColors.Red),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                    ) {
                        Icon(Icons.Rounded.Close, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("取消定时", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                    }
                } else {
                    Button(
                        onClick = { errorText = manager.armSchedule() },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                    ) {
                        Icon(Icons.Rounded.Alarm, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("启动定时", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    FilledTonalButton(
                        onClick = { manager.preOpenNow() },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(46.dp)
                    ) {
                        Icon(Icons.Rounded.Whatshot, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("现在预开")
                    }
                    FilledTonalButton(
                        onClick = { scope.launch { manager.runScheduleNow() } },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(46.dp)
                    ) {
                        Icon(Icons.Rounded.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("立即试跑")
                    }
                }

                if (manager.sessions.isNotEmpty()) {
                    FilledTonalButton(
                        onClick = { manager.closeAll() },
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = AppColors.Red.copy(alpha = 0.14f),
                            contentColor = AppColors.Red
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(46.dp)
                    ) {
                        Icon(Icons.Rounded.Cancel, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "一键关闭已打开窗口（${manager.sessions.size} 个）",
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }

                Text(
                    "定时运行时请保持 App 在前台，系统会在后台暂停网页计时。",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }

    errorText?.let { msg ->
        AlertDialog(
            onDismissRequest = { errorText = null },
            title = { Text("无法启动") },
            text = { Text(msg) },
            confirmButton = {
                TextButton(onClick = { errorText = null }) { Text("好") }
            }
        )
    }
}

@Composable
fun StepperRow(
    label: String,
    enabled: Boolean = true,
    canDec: Boolean = true,
    canInc: Boolean = true,
    onDec: () -> Unit,
    onInc: () -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.07f)),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(
                onClick = onDec,
                enabled = enabled && canDec,
                modifier = Modifier.size(34.dp)
            ) {
                Icon(Icons.Rounded.Remove, contentDescription = "减少", modifier = Modifier.size(18.dp))
            }
            Box(
                modifier = Modifier
                    .width(1.dp)
                    .height(18.dp)
                    .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.14f))
            )
            IconButton(
                onClick = onInc,
                enabled = enabled && canInc,
                modifier = Modifier.size(34.dp)
            ) {
                Icon(Icons.Rounded.Add, contentDescription = "增加", modifier = Modifier.size(18.dp))
            }
        }
    }
}
