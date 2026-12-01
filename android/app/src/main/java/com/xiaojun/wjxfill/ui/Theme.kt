package com.xiaojun.wjxfill.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

object AppColors {
    val Indigo = Color(0xFF4F46E5)
    val Orange = Color(0xFFEA580C)
    val Green = Color(0xFF16A34A)
    val Red = Color(0xFFDC2626)
    val Blue = Color(0xFF2563EB)
    val Purple = Color(0xFF9333EA)
    val Slate = Color(0xFF64748B)
    val Amber = Color(0xFFD97706)
}

private val LightColors = lightColorScheme(
    primary = AppColors.Indigo,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE0E7FF),
    onPrimaryContainer = Color(0xFF1E1B4B),
    secondary = Color(0xFF0EA5E9),
    background = Color(0xFFF3F4FA),
    onBackground = Color(0xFF0F172A),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFE2E8F0),
    onSurfaceVariant = Color(0xFF475569),
    error = AppColors.Red,
    outline = Color(0xFFCBD5E1)
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF818CF8),
    onPrimary = Color(0xFF1E1B4B),
    primaryContainer = Color(0xFF312E81),
    onPrimaryContainer = Color(0xFFE0E7FF),
    secondary = Color(0xFF38BDF8),
    background = Color(0xFF0D0E1A),
    onBackground = Color(0xFFF1F5F9),
    surface = Color(0xFF161829),
    onSurface = Color(0xFFF1F5F9),
    surfaceVariant = Color(0xFF25283D),
    onSurfaceVariant = Color(0xFF94A3B8),
    error = Color(0xFFF87171),
    outline = Color(0xFF334155)
)

@Composable
fun WJXFillTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}

@Composable
fun AppBackground(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit
) {
    val dark = isSystemInDarkTheme()
    val brush = if (dark) {
        Brush.linearGradient(
            colors = listOf(
                Color(0xFF1A1838),
                Color(0xFF0E1B2A),
                Color(0xFF111222)
            ),
            start = Offset(0f, 0f),
            end = Offset(1000f, 2000f)
        )
    } else {
        Brush.linearGradient(
            colors = listOf(
                Color(0xFFDAD9FA),
                Color(0xFFE2F1FA),
                Color(0xFFF4F1FC)
            ),
            start = Offset(0f, 0f),
            end = Offset(1000f, 2000f)
        )
    }
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(brush),
        content = content
    )
}
