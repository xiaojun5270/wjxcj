@file:OptIn(ExperimentalMaterial3Api::class)

package com.xiaojun.wjxfill.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.List
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.CenterFocusStrong
import androidx.compose.material.icons.rounded.CleaningServices
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.xiaojun.wjxfill.engine.FormSession
import com.xiaojun.wjxfill.engine.ParkingLot
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.SessionPhase

@Composable
fun SessionDetailScreen(
    initial: FormSession,
    manager: SessionManager,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var current by remember(initial.id) { mutableStateOf(initial) }
    var showFields by remember { mutableStateOf(false) }
    var menuExpanded by remember { mutableStateOf(false) }

    LaunchedEffect(manager.sessions) {
        if (manager.sessions.none { it.id == current.id }) {
            val next = manager.sessions.firstOrNull()
            if (next != null) current = next else onDismiss()
        }
    }

    BackHandler {
        if (current.webView.canGoBack()) {
            current.webView.goBack()
        } else {
            onDismiss()
        }
    }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Top bar + profile switcher
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface)
                    .statusBarsPadding()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f)
                    ) {
                        IconButton(onClick = onDismiss, modifier = Modifier.size(38.dp)) {
                            Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "返回")
                        }
                    }

                    Surface(
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f),
                        modifier = Modifier.weight(1f)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            AvatarCircle(text = current.profile.initial, size = 28.dp, tint = current.phase.tint)
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    current.profile.name,
                                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    current.title.ifEmpty { current.currentURL },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            StatusBadge(phase = current.phase)
                        }
                    }

                    Box {
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f)
                        ) {
                            IconButton(onClick = { menuExpanded = true }, modifier = Modifier.size(38.dp)) {
                                Icon(Icons.Rounded.MoreVert, contentDescription = "更多")
                            }
                        }
                        DropdownMenu(
                            expanded = menuExpanded,
                            onDismissRequest = { menuExpanded = false }
                        ) {
                            DropdownMenuItem(
                                text = { Text("刷新页面") },
                                leadingIcon = { Icon(Icons.Rounded.Refresh, contentDescription = null) },
                                onClick = { menuExpanded = false; current.reload() }
                            )
                            DropdownMenuItem(
                                text = { Text("后退") },
                                enabled = current.webView.canGoBack(),
                                leadingIcon = { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null) },
                                onClick = { menuExpanded = false; current.webView.goBack() }
                            )
                            DropdownMenuItem(
                                text = { Text("强制进入（跳过倒计时）") },
                                leadingIcon = { Icon(Icons.Rounded.SkipNext, contentDescription = null) },
                                onClick = { menuExpanded = false; current.enterNow() }
                            )
                            DropdownMenuItem(
                                text = { Text("查看识别字段") },
                                leadingIcon = { Icon(Icons.AutoMirrored.Rounded.List, contentDescription = null) },
                                onClick = { menuExpanded = false; showFields = true }
                            )
                            DropdownMenuItem(
                                text = { Text("复制当前网址") },
                                leadingIcon = { Icon(Icons.Rounded.ContentCopy, contentDescription = null) },
                                onClick = {
                                    menuExpanded = false
                                    val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                    cb?.setPrimaryClip(ClipData.newPlainText("url", current.currentURL))
                                    Toast.makeText(context, "已复制当前网址", Toast.LENGTH_SHORT).show()
                                }
                            )
                            HorizontalDivider()
                            DropdownMenuItem(
                                text = { Text("关闭会话", color = AppColors.Red) },
                                leadingIcon = { Icon(Icons.Rounded.Close, contentDescription = null, tint = AppColors.Red) },
                                onClick = { menuExpanded = false; manager.close(current) }
                            )
                            if (manager.sessions.size > 1) {
                                DropdownMenuItem(
                                    text = { Text("一键关闭全部窗口（${manager.sessions.size}）", color = AppColors.Red) },
                                    leadingIcon = { Icon(Icons.Rounded.Cancel, contentDescription = null, tint = AppColors.Red) },
                                    onClick = { menuExpanded = false; manager.closeAll() }
                                )
                            }
                        }
                    }
                }

                if (manager.sessions.size > 1) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        manager.sessions.forEach { s ->
                            val on = s.id == current.id
                            Surface(
                                shape = CircleShape,
                                color = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f),
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .clickable { current = s }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(7.dp)
                                            .clip(CircleShape)
                                            .background(if (on) Color.White else s.phase.tint)
                                    )
                                    Text(
                                        s.profile.name,
                                        style = MaterialTheme.typography.labelMedium.copy(
                                            fontWeight = if (on) FontWeight.Bold else FontWeight.Normal
                                        ),
                                        color = if (on) Color.White else MaterialTheme.colorScheme.onSurface
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Live WebView body
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                LiveWebViewContainer(
                    session = current,
                    modifier = Modifier.fillMaxSize()
                )
            }

            // Bottom status banner + action bar
            Surface(
                tonalElevation = 4.dp,
                shadowElevation = 8.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val bannerText = when (current.phase) {
                        SessionPhase.COUNTDOWN -> "页面倒计时中"
                        SessionPhase.WAITING_SUBMIT -> current.message
                        SessionPhase.CAPTCHA -> "请在页面中完成人机验证，通过后会自动继续"
                        SessionPhase.MISSING_REQUIRED,
                        SessionPhase.VALIDATION_ERROR,
                        SessionPhase.NO_SUBMIT_BUTTON,
                        SessionPhase.FAILED,
                        SessionPhase.SUBMITTED,
                        SessionPhase.HELD -> current.message.ifEmpty { current.phase.label }
                        else -> null
                    }
                    if (bannerText != null) {
                        Surface(
                            shape = CircleShape,
                            color = current.phase.tint.copy(alpha = 0.14f),
                            modifier = Modifier.align(Alignment.CenterHorizontally)
                        ) {
                            Box(modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)) {
                                when {
                                    current.phase == SessionPhase.COUNTDOWN && current.countdownTargetMillis != null -> {
                                        CountdownText(
                                            targetMillis = current.countdownTargetMillis!!,
                                            prefix = "距离开放 ",
                                            suffix = "，到点自动进入",
                                            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                                            color = current.phase.tint
                                        )
                                    }
                                    current.phase == SessionPhase.WAITING_SUBMIT && current.submitAtMillis != null -> {
                                        CountdownText(
                                            targetMillis = current.submitAtMillis!!,
                                            suffix = " 后自动提交",
                                            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                                            color = current.phase.tint
                                        )
                                    }
                                    else -> {
                                        Text(
                                            bannerText,
                                            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                                            color = current.phase.tint
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (current.phase == SessionPhase.WAITING_SUBMIT) {
                            FilledTonalButton(
                                onClick = { current.cancelSubmit() },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = AppColors.Red.copy(alpha = 0.14f),
                                    contentColor = AppColors.Red
                                ),
                                contentPadding = PaddingValues(horizontal = 10.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(44.dp)
                            ) {
                                Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("取消提交")
                            }
                        } else {
                            FilledTonalButton(
                                onClick = { current.fillNow() },
                                contentPadding = PaddingValues(horizontal = 10.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(44.dp)
                            ) {
                                Icon(Icons.Rounded.AutoFixHigh, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("填写")
                            }
                        }

                        Button(
                            onClick = { current.fillNow(submit = true) },
                            contentPadding = PaddingValues(horizontal = 10.dp),
                            modifier = Modifier
                                .weight(1.2f)
                                .height(44.dp)
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("填并提交", fontWeight = FontWeight.SemiBold)
                        }

                        FilledTonalButton(
                            onClick = { current.clearFields() },
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.size(44.dp)
                        ) {
                            Icon(Icons.Rounded.CleaningServices, contentDescription = "清空", modifier = Modifier.size(18.dp))
                        }

                        FilledTonalButton(
                            onClick = { showFields = true },
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.size(44.dp)
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.List, contentDescription = "识别字段", modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }
    }

    if (showFields) {
        FieldsSheet(session = current, onDismiss = { showFields = false })
    }
}

@Composable
private fun LiveWebViewContainer(
    session: FormSession,
    modifier: Modifier = Modifier
) {
    var containerRef by remember { mutableStateOf<FrameLayout?>(null) }

    DisposableEffect(session.id) {
        onDispose {
            containerRef?.let { box ->
                for (i in box.childCount - 1 downTo 0) {
                    val child = box.getChildAt(i)
                    if (child is WebView) ParkingLot.park(child)
                }
            }
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            FrameLayout(ctx).also { box ->
                containerRef = box
                attachWebView(session.webView, box)
            }
        },
        update = { box ->
            containerRef = box
            if (session.webView.parent !== box) {
                for (i in box.childCount - 1 downTo 0) {
                    val child = box.getChildAt(i)
                    if (child is WebView) ParkingLot.park(child)
                }
                attachWebView(session.webView, box)
            }
        }
    )
}

private fun attachWebView(webView: WebView, container: FrameLayout) {
    (webView.parent as? ViewGroup)?.removeView(webView)
    webView.layoutParams = FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
    )
    container.addView(webView)
}

@Composable
private fun FieldsSheet(
    session: FormSession,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("识别字段", style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold))
                Spacer(Modifier.weight(1f))
                TextButton(onClick = { session.rescan() }) {
                    Icon(Icons.Rounded.CenterFocusStrong, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("重新扫描")
                }
            }

            Surface(
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.05f),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text("当前名单", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("姓名：${session.profile.name}")
                    Text("工号：${session.profile.employeeId}", fontFamily = FontFamily.Monospace)
                    Text("邮箱：${session.profile.email}", fontFamily = FontFamily.Monospace)
                }
            }

            Text(
                "页面识别结果（${session.detections.size}）",
                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold)
            )
            if (session.detections.isEmpty()) {
                Text("未识别到姓名 / 工号 / 邮箱字段", color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                session.detections.forEach { d ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.05f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Row(modifier = Modifier.fillMaxWidth()) {
                                Text(d.fieldLabel, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                                Spacer(Modifier.weight(1f))
                                Text(
                                    "匹配分 ${d.score}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Text(
                                d.labelText.ifEmpty { "（无标签）" },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (d.currentValue.isNotEmpty()) {
                                Text(
                                    "当前值：${d.currentValue}",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace)
                                )
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
