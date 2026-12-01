@file:OptIn(ExperimentalMaterial3Api::class)

package com.xiaojun.wjxfill.ui

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.FileDownload
import androidx.compose.material.icons.rounded.FileUpload
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.AlertDialog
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
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.AppStore
import com.xiaojun.wjxfill.models.Profile

@Composable
fun ProfilesScreen(
    store: AppStore,
    manager: SessionManager
) {
    val context = LocalContext.current
    var search by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<Profile?>(null) }
    var showImport by remember { mutableStateOf(false) }
    var confirmClear by remember { mutableStateOf(false) }
    var menuExpanded by remember { mutableStateOf(false) }

    val q = search.trim().lowercase()
    val filtered = if (q.isEmpty()) {
        store.profiles
    } else {
        store.profiles.filter { p ->
            listOf(p.name, p.employeeId, p.email, p.label).any { it.lowercase().contains(q) }
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = {
                Text(
                    "名单",
                    style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold)
                )
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
            actions = {
                if (store.profiles.isNotEmpty()) {
                    FilledTonalButton(
                        onClick = { confirmClear = true },
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = AppColors.Red.copy(alpha = 0.14f),
                            contentColor = AppColors.Red
                        ),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        modifier = Modifier.height(34.dp)
                    ) {
                        Icon(Icons.Rounded.DeleteSweep, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("一键清除", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold))
                    }
                }
                Box {
                    IconButton(onClick = { menuExpanded = true }) {
                        Icon(Icons.Rounded.MoreVert, contentDescription = "导入导出")
                    }
                    DropdownMenu(
                        expanded = menuExpanded,
                        onDismissRequest = { menuExpanded = false }
                    ) {
                        DropdownMenuItem(
                            text = { Text("批量导入") },
                            leadingIcon = { Icon(Icons.Rounded.FileDownload, contentDescription = null) },
                            onClick = { menuExpanded = false; showImport = true }
                        )
                        DropdownMenuItem(
                            text = { Text("导出 CSV") },
                            enabled = store.profiles.isNotEmpty(),
                            leadingIcon = { Icon(Icons.Rounded.FileUpload, contentDescription = null) },
                            onClick = {
                                menuExpanded = false
                                val csv = store.exportCsv()
                                val intent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, "名单.csv")
                                    putExtra(Intent.EXTRA_TEXT, csv)
                                }
                                context.startActivity(Intent.createChooser(intent, "导出名单 CSV"))
                            }
                        )
                        HorizontalDivider()
                        DropdownMenuItem(
                            text = { Text("一键清除全部名单", color = AppColors.Red) },
                            enabled = store.profiles.isNotEmpty(),
                            leadingIcon = { Icon(Icons.Rounded.DeleteSweep, contentDescription = null, tint = AppColors.Red) },
                            onClick = { menuExpanded = false; confirmClear = true }
                        )
                    }
                }
                IconButton(onClick = {
                    editing = Profile(label = store.nextDefaultLabel(), name = "", employeeId = "", email = "")
                }) {
                    Icon(Icons.Rounded.Add, contentDescription = "新增名单")
                }
            }
        )

        OutlinedTextField(
            value = search,
            onValueChange = { search = it },
            placeholder = { Text("搜索姓名 / 工号 / 邮箱 / 备注") },
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
            trailingIcon = {
                if (search.isNotEmpty()) {
                    IconButton(onClick = { search = "" }) {
                        Icon(Icons.Rounded.Close, contentDescription = "清空")
                    }
                }
            },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 10.dp)
        )

        if (store.profiles.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 12.dp)
            ) {
                GlassCard {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            Icons.Rounded.PersonAdd,
                            contentDescription = null,
                            modifier = Modifier.size(36.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.65f)
                        )
                        Text("暂无名单", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                        Text(
                            "点击右上角「+」手动添加名单，或通过菜单批量导入。备注名将自动生成，也可手动修改。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center
                        )
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(filtered, key = { it.id }) { p ->
                    val bound = manager.isBound(p.id)
                    GlassCard(
                        cornerRadius = 20.dp,
                        contentPadding = PaddingValues(12.dp),
                        modifier = Modifier
                            .alpha(if (p.enabled) 1f else 0.6f)
                            .clip(RoundedCornerShape(20.dp))
                            .clickable { editing = p }
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            AvatarCircle(
                                text = p.initial,
                                size = 38.dp,
                                tint = if (p.enabled) AppColors.Indigo else AppColors.Slate
                            )
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(
                                        p.name.ifEmpty { "未命名" },
                                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (p.label.isNotEmpty()) {
                                        Text(
                                            p.label,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (bound) {
                                        Icon(
                                            Icons.Rounded.Link,
                                            contentDescription = "已绑定",
                                            tint = AppColors.Green,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                                Text(
                                    listOf(p.employeeId, p.email).filter { it.isNotEmpty() }.joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Switch(
                                checked = p.enabled,
                                onCheckedChange = { store.toggleProfileEnabled(p.id) }
                            )
                            IconButton(
                                onClick = { store.deleteProfile(p.id) },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    Icons.Rounded.Delete,
                                    contentDescription = "删除",
                                    tint = AppColors.Red.copy(alpha = 0.85f),
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
                item {
                    Text(
                        "共 ${store.profiles.size} 人，启用 ${store.enabledProfiles.size} 人。点击卡片可编辑详细信息。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp)
                    )
                }
            }
        }
    }

    editing?.let { target ->
        ProfileEditorSheet(
            initial = target,
            isNew = store.profile(target.id) == null,
            onSave = { updated ->
                store.upsertProfile(updated)
                editing = null
            },
            onDismiss = { editing = null }
        )
    }

    if (showImport) {
        ImportProfilesSheet(
            onImport = { raw ->
                val count = store.importProfiles(raw)
                if (count > 0) showImport = false
                count
            },
            onDismiss = { showImport = false }
        )
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("一键清除名单") },
            text = { Text("确定清除全部 ${store.profiles.size} 个名单？清除后可手动新增或批量导入。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        store.clearProfiles()
                        confirmClear = false
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = AppColors.Red)
                ) { Text("一键清除") }
            },
            dismissButton = {
                TextButton(onClick = { confirmClear = false }) { Text("取消") }
            }
        )
    }
}

@Composable
private fun ProfileEditorSheet(
    initial: Profile,
    isNew: Boolean,
    onSave: (Profile) -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember(initial.id) { mutableStateOf(initial.name) }
    var emp by remember(initial.id) { mutableStateOf(initial.employeeId) }
    var email by remember(initial.id) { mutableStateOf(initial.email) }
    var label by remember(initial.id) { mutableStateOf(initial.label) }
    var enabled by remember(initial.id) { mutableStateOf(initial.enabled) }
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
            Text(
                if (isNew) "新增名单" else "编辑名单",
                style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold)
            )
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("姓名 *") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = emp,
                onValueChange = { emp = it },
                label = { Text("工号") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("邮箱") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = label,
                onValueChange = { label = it },
                label = { Text("备注（自动生成，可手动修改）") },
                supportingText = { Text("不修改或留空保存将按默认备注保存") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("启用", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Switch(checked = enabled, onCheckedChange = { enabled = it })
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                FilledTonalButton(
                    onClick = onDismiss,
                    modifier = Modifier.weight(1f)
                ) { Text("取消") }
                Button(
                    onClick = {
                        onSave(
                            initial.copy(
                                name = name.trim(),
                                employeeId = emp.trim(),
                                email = email.trim(),
                                label = label.trim(),
                                enabled = enabled
                            )
                        )
                    },
                    enabled = name.trim().isNotEmpty(),
                    modifier = Modifier.weight(1f)
                ) { Text("保存") }
            }
        }
    }
}

@Composable
private fun ImportProfilesSheet(
    onImport: (String) -> Int,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var text by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }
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
            Text("批量导入", style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold))
            Text(
                "每行一人：姓名, 工号, 邮箱, 备注。支持逗号、制表符、分号或空格分隔，也支持 JSON 数组，可直接从 Excel 复制粘贴。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            OutlinedTextField(
                value = text,
                onValueChange = { text = it; errorMsg = null },
                placeholder = { Text("张三,E20001,zhangsan@company.com\n李四\tE20002\tlisi@company.com") },
                minLines = 6,
                maxLines = 10,
                modifier = Modifier.fillMaxWidth()
            )
            errorMsg?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = AppColors.Red)
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                FilledTonalButton(
                    onClick = {
                        val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        val pasted = cb?.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString()
                        if (!pasted.isNullOrEmpty()) text = pasted
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.ContentPaste, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("粘贴剪贴板")
                }
                Button(
                    onClick = {
                        val n = onImport(text)
                        if (n == 0) errorMsg = "未解析出有效记录，请检查格式"
                    },
                    enabled = text.trim().isNotEmpty(),
                    modifier = Modifier.weight(1f)
                ) {
                    Text("导入")
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
