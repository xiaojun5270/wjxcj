package com.xiaojun.wjxfill.engine

import android.content.Context

object ScriptLibrary {
    @Volatile
    private var matcherCache: String? = null

    @Volatile
    private var bridgeCache: String? = null

    fun matcher(context: Context): String {
        matcherCache?.let { return it }
        return loadAsset(context, "smart-matcher.js").also { matcherCache = it }
    }

    fun bridge(context: Context): String {
        bridgeCache?.let { return it }
        return loadAsset(context, "android-bridge.js").also { bridgeCache = it }
    }

    private fun loadAsset(context: Context, name: String): String = runCatching {
        context.assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }
    }.getOrDefault("")
}
