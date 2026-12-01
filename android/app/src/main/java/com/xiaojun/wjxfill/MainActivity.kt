package com.xiaojun.wjxfill

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import com.xiaojun.wjxfill.engine.SessionManager
import com.xiaojun.wjxfill.models.AppStore
import com.xiaojun.wjxfill.ui.RootScreen
import com.xiaojun.wjxfill.ui.WJXFillTheme

class MainActivity : ComponentActivity() {
    private lateinit var store: AppStore
    private lateinit var manager: SessionManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        store = AppStore(applicationContext)
        manager = SessionManager(applicationContext, store)

        setContent {
            WJXFillTheme {
                val keepAwake = manager.shouldKeepScreenAwake
                LaunchedEffect(keepAwake) {
                    if (keepAwake) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }
                RootScreen(store = store, manager = manager)
            }
        }
    }

    override fun onPause() {
        super.onPause()
        store.flush()
    }

    override fun onStop() {
        super.onStop()
        store.flush()
    }

    override fun onDestroy() {
        store.flush()
        if (isFinishing) {
            manager.closeAll()
        }
        super.onDestroy()
    }
}
