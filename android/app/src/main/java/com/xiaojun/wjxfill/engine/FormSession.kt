package com.xiaojun.wjxfill.engine

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.xiaojun.wjxfill.models.AppSettings
import com.xiaojun.wjxfill.models.Detection
import com.xiaojun.wjxfill.models.LogEntry
import com.xiaojun.wjxfill.models.Profile
import com.xiaojun.wjxfill.models.SessionPhase
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

object ParkingLot {
    private var host: FrameLayout? = null
    private var pageWidth: Int = 1080
    private var pageHeight: Int = 2200

    fun attachHost(container: FrameLayout) {
        host = container
        val dm = container.resources.displayMetrics
        if (dm.widthPixels > 0 && dm.heightPixels > 0) {
            pageWidth = dm.widthPixels
            pageHeight = dm.heightPixels
        }
    }

    fun park(webView: WebView) {
        val h = host ?: return
        if (webView.parent === h) return
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.layoutParams = FrameLayout.LayoutParams(pageWidth, pageHeight)
        h.addView(webView, 0)
    }
}

class FormSession(
    context: Context,
    val profile: Profile,
    val launchURL: String,
    held: Boolean,
    autoSubmit: Boolean,
    var submitDelayMs: Int?,
    var submitJitterMs: Int?,
    private val manager: SessionManager
) {
    val id: String = UUID.randomUUID().toString()
    val openedAtMillis: Long = System.currentTimeMillis()
    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private var lastReloadAtMillis: Long = 0L
    private var tornDown = false

    var held: Boolean = held
    var autoSubmit: Boolean = autoSubmit

    var title by mutableStateOf("")
        private set
    var currentURL by mutableStateOf(launchURL)
        private set
    var isLoading by mutableStateOf(true)
        private set
    var progress by mutableDoubleStateOf(0.0)
        private set
    var phase by mutableStateOf(SessionPhase.LOADING)
        internal set
    var message by mutableStateOf("")
        private set
    var detections by mutableStateOf<List<Detection>>(emptyList())
        private set
    var filledCount by mutableIntStateOf(0)
        private set
    var submitAtMillis by mutableStateOf<Long?>(null)
        private set
    var countdownTargetMillis by mutableStateOf<Long?>(null)
        private set

    val webView: WebView = createWebView(appContext)

    init {
        ParkingLot.park(webView)
        webView.loadUrl(launchURL)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(ctx: Context): WebView {
        val wv = WebView(ctx)
        val channel = manager.store.settings.sourceChannel
        with(wv.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadsImagesAutomatically = true
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = channel.userAgent(profile.id)
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)

        wv.addJavascriptInterface(JsBridge { raw ->
            mainHandler.post { if (!tornDown) handleRawMessage(raw) }
        }, "__wjxAndroidBridge")

        wv.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                if (tornDown) return
                isLoading = true
                if (!url.isNullOrBlank()) currentURL = url
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                if (tornDown) return
                isLoading = false
                progress = 1.0
                if (!url.isNullOrBlank()) currentURL = url
                val t = view?.title
                if (!t.isNullOrBlank()) title = t
                injectScripts()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (tornDown) return
                if (request?.isForMainFrame == true) {
                    val desc = error?.description?.toString() ?: "页面加载失败"
                    phase = SessionPhase.FAILED
                    message = desc
                    manager.log(LogEntry.Level.ERROR, profile.name, "页面加载失败：$desc")
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (tornDown) return
                val v = newProgress / 100.0
                if (v >= 1.0 || v < progress || v - progress >= 0.15) {
                    progress = v
                }
                isLoading = newProgress < 100
            }

            override fun onReceivedTitle(view: WebView?, pageTitle: String?) {
                if (tornDown) return
                if (!pageTitle.isNullOrBlank()) title = pageTitle
            }

            override fun onJsAlert(view: WebView?, url: String?, msg: String?, result: JsResult?): Boolean {
                if (!msg.isNullOrBlank()) {
                    manager.log(LogEntry.Level.WARN, profile.name, "页面弹窗：$msg")
                }
                result?.confirm()
                return true
            }

            override fun onJsConfirm(view: WebView?, url: String?, msg: String?, result: JsResult?): Boolean {
                result?.confirm()
                return true
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val temp = WebView(appContext)
                temp.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView?, req: WebResourceRequest?): Boolean {
                        val u = req?.url?.toString()
                        if (!u.isNullOrBlank() && !tornDown) {
                            webView.loadUrl(u)
                        }
                        temp.destroy()
                        return true
                    }
                }
                transport.webView = temp
                resultMsg.sendToTarget()
                return true
            }
        }

        return wv
    }

    private fun injectScripts() {
        val matcher = ScriptLibrary.matcher(appContext)
        val bridge = ScriptLibrary.bridge(appContext)
        if (matcher.isEmpty() || bridge.isEmpty()) {
            phase = SessionPhase.FAILED
            message = "识别脚本未加载"
            return
        }
        val combined = buildString {
            append("if(!window.WJXSmartMatcher){")
            append(matcher)
            append("}\n")
            append("if(!window.__wjxAndroid){")
            append(bridge)
            append("}")
        }
        webView.evaluateJavascript(combined, null)
    }

    fun teardown() {
        if (tornDown) return
        tornDown = true
        webView.stopLoading()
        webView.removeJavascriptInterface("__wjxAndroidBridge")
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.loadUrl("about:blank")
        webView.destroy()
    }

    fun reload() {
        if (tornDown) return
        lastReloadAtMillis = System.currentTimeMillis()
        phase = SessionPhase.LOADING
        message = ""
        submitAtMillis = null
        countdownTargetMillis = null
        if (webView.url.isNullOrBlank()) {
            webView.loadUrl(launchURL)
        } else {
            webView.reload()
        }
    }

    fun release(autoSubmit: Boolean, delayMs: Int?, jitterMs: Int?) {
        held = false
        this.autoSubmit = autoSubmit
        submitDelayMs = delayMs
        submitJitterMs = jitterMs
        reload()
    }

    fun fillNow(submit: Boolean = false) {
        held = false
        if (submit) autoSubmit = true
        callJs("fillNow", buildBridgeConfig(manager.store.settings))
    }

    fun submitNow() = callJs("submitNow")
    fun cancelSubmit() = callJs("cancelSubmit")
    fun clearFields() = callJs("clear")
    fun rescan() = callJs("rescan")
    fun enterNow() = callJs("enterNow")

    private fun buildBridgeConfig(settings: AppSettings): String {
        val obj = JSONObject().apply {
            put("profile", JSONObject().apply {
                put("name", profile.name)
                put("employeeId", profile.employeeId)
                put("email", profile.email)
            })
            put("settings", settings.toJson())
            put("autoSubmit", autoSubmit)
            put("held", held)
            if (submitDelayMs != null) put("submitDelayMs", submitDelayMs)
            if (submitJitterMs != null) put("submitJitterMs", submitJitterMs)
        }
        return obj.toString()
    }

    private fun callJs(method: String, jsonArg: String? = null) {
        if (tornDown) return
        val script = if (jsonArg == null) {
            "if (window.__wjxAndroid) { window.__wjxAndroid.$method(); }"
        } else {
            val quoted = JSONObject.quote(jsonArg)
            "if (window.__wjxAndroid) { window.__wjxAndroid.$method(JSON.parse($quoted)); }"
        }
        webView.evaluateJavascript(script, null)
    }

    private fun handleRawMessage(raw: String) {
        val body = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (body.optString("type")) {
            "ready" -> {
                if (body.optBoolean("matcherMissing", false)) {
                    phase = SessionPhase.FAILED
                    message = "识别脚本未加载"
                    return
                }
                if (!body.optBoolean("spa", false)) {
                    detections = emptyList()
                    filledCount = 0
                }
                phase = if (held) SessionPhase.HELD else SessionPhase.DETECTED
                callJs("start", buildBridgeConfig(manager.store.settings))
            }
            "held" -> {
                phase = SessionPhase.HELD
                message = "页面已预先打开，定时触发后刷新并填写"
            }
            "fill", "scan" -> {
                val parsed = parseDetections(body.optJSONArray("detections"))
                if (detections != parsed) detections = parsed
                if (body.optString("type") == "fill") {
                    filledCount = body.optInt("filled", 0)
                }
                if (phase in setOf(
                        SessionPhase.LOADING,
                        SessionPhase.DETECTED,
                        SessionPhase.NO_FIELDS,
                        SessionPhase.FILLED,
                        SessionPhase.CANCELLED
                    )
                ) {
                    phase = when {
                        filledCount > 0 -> SessionPhase.FILLED
                        detections.isEmpty() -> SessionPhase.NO_FIELDS
                        else -> SessionPhase.DETECTED
                    }
                    message = "识别 ${detections.size} 项 · 已填 $filledCount 项"
                }
            }
            "cleared" -> {
                filledCount = 0
                submitAtMillis = null
                phase = if (detections.isEmpty()) SessionPhase.NO_FIELDS else SessionPhase.DETECTED
                message = "已清空 ${body.optInt("count", 0)} 个字段"
            }
            "countdown" -> {
                if (body.optBoolean("active", false)) {
                    val ts = body.optLong("targetAt", 0L)
                    countdownTargetMillis = if (ts > 0L) ts else null
                    phase = SessionPhase.COUNTDOWN
                    message = body.optString("message", "")
                } else {
                    countdownTargetMillis = null
                    if (phase == SessionPhase.COUNTDOWN) phase = SessionPhase.DETECTED
                }
            }
            "reload" -> {
                if (System.currentTimeMillis() - lastReloadAtMillis > 600L) {
                    manager.log(LogEntry.Level.INFO, profile.name, "倒计时结束，刷新进入问卷")
                    reload()
                }
            }
            "consumeAutoSubmit" -> {
                autoSubmit = false
            }
            "submit" -> {
                val status = body.optString("status", "")
                message = body.optString("message", "")
                val ts = body.optLong("submitAt", 0L)
                submitAtMillis = if (ts > 0L) ts else null
                phase = SessionPhase.fromSubmitStatus(status)
                val level = if (phase.needsAttention) LogEntry.Level.WARN else LogEntry.Level.INFO
                manager.log(level, profile.name, "[${phase.label}] $message")
            }
            "log" -> {
                val level = when (body.optString("level", "info")) {
                    "warn" -> LogEntry.Level.WARN
                    "error" -> LogEntry.Level.ERROR
                    else -> LogEntry.Level.INFO
                }
                manager.log(level, profile.name, body.optString("msg", ""))
            }
        }
    }

    private fun parseDetections(arr: JSONArray?): List<Detection> {
        if (arr == null) return emptyList()
        val out = mutableListOf<Detection>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            out.add(
                Detection(
                    fieldType = o.optString("fieldType", ""),
                    fieldLabel = o.optString("fieldLabel", ""),
                    labelText = o.optString("labelText", ""),
                    score = o.optInt("score", 0),
                    currentValue = o.optString("currentValue", "")
                )
            )
        }
        return out
    }

    private class JsBridge(private val onMessage: (String) -> Unit) {
        @JavascriptInterface
        fun postMessage(json: String) {
            onMessage(json)
        }
    }
}
