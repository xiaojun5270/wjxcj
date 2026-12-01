package com.xiaojun.wjxfill.ui

import android.widget.FrameLayout
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.People
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.xiaojun.wjxfill.engine.FormSession
import com.xiaojun.wjxfill.engine.ParkingLot
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.AppStore

enum class AppTab(val label: String) {
    WORKSPACE("工作台"),
    SCHEDULE("定时"),
    PROFILES("名单"),
    SETTINGS("设置")
}

@Composable
fun RootScreen(
    store: AppStore,
    manager: SessionManager
) {
    val focusManager = LocalFocusManager.current
    var tab by remember { mutableStateOf(AppTab.WORKSPACE) }
    var openSession by remember { mutableStateOf<FormSession?>(null) }

    Box(modifier = Modifier.fillMaxSize()) {
        // Hidden 1x1 ParkingLot keeps background WebViews attached so timers don't throttle.
        AndroidView(
            modifier = Modifier.size(1.dp),
            factory = { ctx ->
                FrameLayout(ctx).apply {
                    clipChildren = true
                    clipToPadding = true
                    ParkingLot.attachHost(this)
                }
            }
        )

        AppBackground(
            modifier = Modifier.pointerInput(Unit) {
                detectTapGestures(onTap = { focusManager.clearFocus() })
            }
        ) {
            Scaffold(
                containerColor = Color.Transparent,
                bottomBar = {
                    NavigationBar {
                        NavigationBarItem(
                            selected = tab == AppTab.WORKSPACE,
                            onClick = { focusManager.clearFocus(); tab = AppTab.WORKSPACE },
                            icon = {
                                val attention = manager.summary.attention
                                BadgedBox(badge = {
                                    if (attention > 0) Badge { Text("$attention") }
                                }) {
                                    Icon(Icons.Rounded.Dashboard, contentDescription = AppTab.WORKSPACE.label)
                                }
                            },
                            label = { Text(AppTab.WORKSPACE.label) }
                        )
                        NavigationBarItem(
                            selected = tab == AppTab.SCHEDULE,
                            onClick = { focusManager.clearFocus(); tab = AppTab.SCHEDULE },
                            icon = {
                                BadgedBox(badge = {
                                    if (manager.scheduleArmed) Badge()
                                }) {
                                    Icon(Icons.Rounded.Alarm, contentDescription = AppTab.SCHEDULE.label)
                                }
                            },
                            label = { Text(AppTab.SCHEDULE.label) }
                        )
                        NavigationBarItem(
                            selected = tab == AppTab.PROFILES,
                            onClick = { focusManager.clearFocus(); tab = AppTab.PROFILES },
                            icon = { Icon(Icons.Rounded.People, contentDescription = AppTab.PROFILES.label) },
                            label = { Text(AppTab.PROFILES.label) }
                        )
                        NavigationBarItem(
                            selected = tab == AppTab.SETTINGS,
                            onClick = { focusManager.clearFocus(); tab = AppTab.SETTINGS },
                            icon = { Icon(Icons.Rounded.Settings, contentDescription = AppTab.SETTINGS.label) },
                            label = { Text(AppTab.SETTINGS.label) }
                        )
                    }
                }
            ) { innerPadding ->
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                ) {
                    when (tab) {
                        AppTab.WORKSPACE -> WorkspaceScreen(
                            store = store,
                            manager = manager,
                            onNavigateToSchedule = { tab = AppTab.SCHEDULE },
                            onOpenSession = { openSession = it }
                        )
                        AppTab.SCHEDULE -> ScheduleScreen(
                            store = store,
                            manager = manager
                        )
                        AppTab.PROFILES -> ProfilesScreen(
                            store = store,
                            manager = manager
                        )
                        AppTab.SETTINGS -> SettingsScreen(
                            store = store,
                            manager = manager
                        )
                    }
                }
            }
        }

        openSession?.let { active ->
            SessionDetailScreen(
                initial = active,
                manager = manager,
                onDismiss = { openSession = null }
            )
        }
    }
}
