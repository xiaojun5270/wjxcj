# 智能表单多开填报助手

本仓库包含三部分：

- `manifest.json`、`src/`：Chrome / Edge 扩展（原有）。
- `ios/`：iOS App「表单助手」，SwiftUI + Liquid Glass（iOS 26+），直接复用扩展的 `src/content/smart-matcher.js` 识别引擎。
- `android/`：Android App「表单助手」，Kotlin + Jetpack Compose（Android 8.0+ / API 26+），同样直接复用 `src/content/smart-matcher.js` 识别引擎。

## iOS App 功能

| 页面 | 功能 |
| --- | --- |
| 工作台 | 填写目标问卷网址、选择名单、一键多开；每个名单一个独立会话（独立 Cookie）；会话列表实时显示状态（倒计时、已填写、等待提交、需验证、已提交） |
| 会话详情 | 全屏网页 + 底部玻璃操作栏（填写 / 填并提交 / 清空 / 识别字段）、顶部名单切换条，可手动完成人机验证 |
| 定时 | 设定开放时间，提前预开页面，准点刷新并自动填写、延时提交；支持试跑、偏移、会话间隔、随机抖动 |
| 名单 | 新增、编辑、启用/停用、搜索、批量粘贴导入（兼容扩展格式）、导出 CSV |
| 设置 | 自动填写、倒计时自动进入、必填检查、隐私协议勾选、模拟点击、识别关键词、运行日志、常用问卷 |

定时运行时请保持 App 在前台。

## 打包

推送到 `main` 后，GitHub Actions 会自动并行构建双端安装包：

- **iOS 未签名 IPA**（`.github/workflows/ios-build.yml`）：`macos-26` + XcodeGen 编译，产出 `WJXFill-unsigned.ipa`（需 AltStore / SideStore / Sideloadly / TrollStore 签名安装）。
- **Android 签名 APK**（`.github/workflows/android-build.yml`）：`ubuntu-latest` + JDK 17 + Gradle 8.9 编译，产出可直接安装的 `WJXFill.apk`。
- 每次构建：Actions 页面 → 对应运行 → Artifacts 下载；推送 `v*` 标签自动发布到 Releases。

本地构建（macOS + Xcode 26）：

```sh
brew install xcodegen
cd ios && xcodegen generate && open WJXFill.xcodeproj
```
