import Foundation
import SwiftUI
import WebKit

struct Detection: Identifiable, Hashable {
    var id: String { fieldType }
    let fieldType: String
    let fieldLabel: String
    let labelText: String
    let score: Int
    let currentValue: String
}

enum SessionPhase: Equatable {
    case loading
    case held
    case countdown
    case noFields
    case detected
    case filled
    case waitingSubmit
    case submitting
    case clicked
    case captcha
    case missingRequired
    case validationError
    case noSubmitButton
    case submitted
    case cancelled
    case failed

    var label: String {
        switch self {
        case .loading: return "加载中"
        case .held: return "已预热 · 等待定时"
        case .countdown: return "倒计时"
        case .noFields: return "未识别字段"
        case .detected: return "已识别"
        case .filled: return "已填写"
        case .waitingSubmit: return "等待提交"
        case .submitting: return "提交中"
        case .clicked: return "已点击提交"
        case .captcha: return "需人工验证"
        case .missingRequired: return "有未填必填项"
        case .validationError: return "校验未通过"
        case .noSubmitButton: return "无提交按钮"
        case .submitted: return "已提交"
        case .cancelled: return "已取消提交"
        case .failed: return "加载失败"
        }
    }

    var symbol: String {
        switch self {
        case .loading: return "arrow.triangle.2.circlepath"
        case .held: return "flame"
        case .countdown: return "timer"
        case .noFields: return "questionmark.circle"
        case .detected: return "viewfinder"
        case .filled: return "checkmark.circle"
        case .waitingSubmit: return "hourglass"
        case .submitting, .clicked: return "paperplane"
        case .captcha: return "hand.raised.fill"
        case .missingRequired, .validationError, .noSubmitButton: return "exclamationmark.triangle.fill"
        case .submitted: return "checkmark.seal.fill"
        case .cancelled: return "xmark.circle"
        case .failed: return "wifi.exclamationmark"
        }
    }

    var tint: Color {
        switch self {
        case .loading, .detected: return .blue
        case .held, .countdown: return .orange
        case .noFields, .cancelled: return .gray
        case .filled, .clicked, .submitting: return .indigo
        case .waitingSubmit: return .purple
        case .captcha, .missingRequired, .validationError, .noSubmitButton, .failed: return .red
        case .submitted: return .green
        }
    }

    var needsAttention: Bool {
        [.captcha, .missingRequired, .validationError, .noSubmitButton, .failed].contains(self)
    }
}

private struct BridgeConfig: Encodable {
    struct P: Encodable { let name: String; let employeeId: String; let email: String }
    let profile: P
    let settings: AppSettings
    let autoSubmit: Bool
    let held: Bool
    let submitDelayMs: Int?
    let submitJitterMs: Int?
    let overwrite: Bool?
}

@MainActor
@Observable
final class FormSession: Identifiable {
    let id = UUID()
    let profile: Profile
    let launchURL: URL
    let webView: WKWebView
    @ObservationIgnored private var observers: [NSKeyValueObservation] = []
    @ObservationIgnored private var lastReloadAt = Date.distantPast
    @ObservationIgnored private var navDelegate: NavDelegate?
    @ObservationIgnored weak var manager: SessionManager?

    var title = ""
    var currentURL = ""
    var isLoading = true
    var progress: Double = 0
    var phase: SessionPhase = .loading
    var message = ""
    var detections: [Detection] = []
    var filledCount = 0
    var submitAt: Date?
    var countdownTarget: Date?
    var openedAt = Date()

    var held: Bool
    var autoSubmit: Bool
    var submitDelayMs: Int?
    var submitJitterMs: Int?

    init(profile: Profile, url: URL, held: Bool, autoSubmit: Bool, submitDelayMs: Int?, submitJitterMs: Int?, manager: SessionManager) {
        self.profile = profile
        self.launchURL = url
        self.held = held
        self.autoSubmit = autoSubmit
        self.submitDelayMs = submitDelayMs
        self.submitJitterMs = submitJitterMs
        self.manager = manager

        let config = WKWebViewConfiguration()
        // Each session gets its own cookie jar, the equivalent of one isolated tab per profile.
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        let channel = manager.store.settings.sourceChannel
        config.applicationNameForUserAgent = channel.userAgentSuffix(seed: profile.id)
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let world = WKContentWorld.defaultClient
        let ucc = config.userContentController
        ucc.addUserScript(WKUserScript(source: ScriptLibrary.matcher, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: world))
        ucc.addUserScript(WKUserScript(source: ScriptLibrary.bridge, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: world))

        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: config)
        webView.allowsBackForwardNavigationGestures = true
        #if DEBUG
        webView.isInspectable = true
        #endif

        ucc.add(WeakScriptHandler(self), contentWorld: world, name: "wjx")
        let nav = NavDelegate(self)
        navDelegate = nav
        webView.navigationDelegate = nav
        webView.uiDelegate = nav

        // KVO fires on the main thread for WKWebView; only push changes that matter to the UI.
        observers = [
            webView.observe(\.estimatedProgress) { [weak self] wv, _ in
                let v = wv.estimatedProgress
                MainActor.assumeIsolated {
                    guard let self else { return }
                    if v >= 1 || v < self.progress || v - self.progress >= 0.15 { self.progress = v }
                }
            },
            webView.observe(\.isLoading) { [weak self] wv, _ in
                let v = wv.isLoading
                MainActor.assumeIsolated { self?.update(\.isLoading, v) }
            },
            webView.observe(\.title) { [weak self] wv, _ in
                let v = wv.title ?? ""
                MainActor.assumeIsolated { self?.update(\.title, v) }
            },
            webView.observe(\.url) { [weak self] wv, _ in
                let v = wv.url?.absoluteString ?? ""
                MainActor.assumeIsolated { self?.update(\.currentURL, v) }
            }
        ]

        ParkingLot.shared.park(webView)
        webView.load(URLRequest(url: url))
    }

    func teardown() {
        observers.forEach { $0.invalidate() }
        observers = []
        webView.stopLoading()
        webView.configuration.userContentController.removeAllScriptMessageHandlers()
        webView.removeFromSuperview()
    }

    /// Observation notifies on every assignment, so skip writes that don't change anything.
    private func update<T: Equatable>(_ kp: ReferenceWritableKeyPath<FormSession, T>, _ value: T) {
        if self[keyPath: kp] != value { self[keyPath: kp] = value }
    }

    // MARK: - Commands

    func reload() {
        lastReloadAt = Date()
        phase = .loading
        message = ""
        submitAt = nil
        countdownTarget = nil
        if webView.url == nil { webView.load(URLRequest(url: launchURL)) } else { webView.reload() }
    }

    func release(autoSubmit: Bool, delayMs: Int?, jitterMs: Int?) {
        held = false
        self.autoSubmit = autoSubmit
        submitDelayMs = delayMs
        submitJitterMs = jitterMs
        reload()
    }

    func fillNow(submit: Bool = false) {
        held = false
        if submit { autoSubmit = true }
        let s = manager?.store.settings ?? AppSettings()
        call("fillNow", config(settings: s))
    }

    func submitNow() { call("submitNow") }
    func cancelSubmit() { call("cancelSubmit") }
    func clearFields() { call("clear") }
    func rescan() { call("rescan") }
    func enterNow() { call("enterNow") }

    private func config(settings: AppSettings, overwrite: Bool? = nil) -> String {
        let cfg = BridgeConfig(
            profile: .init(name: profile.name, employeeId: profile.employeeId, email: profile.email),
            settings: settings,
            autoSubmit: autoSubmit,
            held: held,
            submitDelayMs: submitDelayMs,
            submitJitterMs: submitJitterMs,
            overwrite: overwrite
        )
        let data = (try? JSONEncoder().encode(cfg)) ?? Data("{}".utf8)
        return String(decoding: data, as: UTF8.self)
    }

    private func call(_ method: String, _ json: String? = nil) {
        let js = json == nil
            ? "if (window.__wjxIOS) { window.__wjxIOS.\(method)(); }"
            : "if (window.__wjxIOS) { window.__wjxIOS.\(method)(JSON.parse(cfg)); }"
        let args: [String: Any] = json.map { ["cfg": $0] } ?? [:]
        webView.callAsyncJavaScript(js, arguments: args, in: nil, in: .defaultClient) { [weak self] result in
            if case .failure(let err) = result {
                self?.manager?.log(.warn, self?.profile.name ?? "", "脚本调用失败 \(method)：\(err.localizedDescription)")
            }
        }
    }

    // MARK: - Messages from page

    func handle(_ body: [String: Any]) {
        let type = body["type"] as? String ?? ""
        switch type {
        case "ready":
            if body["matcherMissing"] as? Bool == true {
                phase = .failed
                message = "识别脚本未加载"
                return
            }
            if !(body["spa"] as? Bool ?? false) {
                detections = []
                filledCount = 0
            }
            phase = held ? .held : .detected
            let s = manager?.store.settings ?? AppSettings()
            call("start", config(settings: s))
        case "held":
            phase = .held
            message = "页面已预先打开，定时触发后刷新并填写"
        case "fill", "scan":
            update(\.detections, Self.parseDetections(body["detections"]))
            if type == "fill" { update(\.filledCount, body["filled"] as? Int ?? 0) }
            if [.loading, .detected, .noFields, .filled, .cancelled].contains(phase) {
                update(\.phase, filledCount > 0 ? .filled : (detections.isEmpty ? .noFields : .detected))
                update(\.message, "识别 \(detections.count) 项 · 已填 \(filledCount) 项")
            }
        case "cleared":
            filledCount = 0
            submitAt = nil
            phase = detections.isEmpty ? .noFields : .detected
            message = "已清空 \(body["count"] as? Int ?? 0) 个字段"
        case "countdown":
            if body["active"] as? Bool == true {
                let ts = (body["targetAt"] as? Double) ?? 0
                countdownTarget = ts > 0 ? Date(timeIntervalSince1970: ts / 1000) : nil
                phase = .countdown
                message = (body["message"] as? String) ?? ""
            } else {
                countdownTarget = nil
                if phase == .countdown { phase = .detected }
            }
        case "reload":
            if Date().timeIntervalSince(lastReloadAt) > 0.6 {
                manager?.log(.info, profile.name, "倒计时结束，刷新进入问卷")
                reload()
            }
        case "consumeAutoSubmit":
            autoSubmit = false
        case "submit":
            let status = body["status"] as? String ?? ""
            message = body["message"] as? String ?? ""
            let ts = (body["submitAt"] as? Double) ?? 0
            submitAt = ts > 0 ? Date(timeIntervalSince1970: ts / 1000) : nil
            phase = Self.phase(for: status)
            let level: LogEntry.Level = phase.needsAttention ? .warn : .info
            manager?.log(level, profile.name, "[\(phase.label)] \(message)")
            if phase == .captcha || phase == .submitted { manager?.notifyChange(self) }
        case "log":
            let lvl = LogEntry.Level(rawValue: body["level"] as? String ?? "info") ?? .info
            manager?.log(lvl, profile.name, body["msg"] as? String ?? "")
        default:
            break
        }
    }

    private static func phase(for status: String) -> SessionPhase {
        switch status {
        case "delay_waiting": return .waitingSubmit
        case "submitting": return .submitting
        case "clicked": return .clicked
        case "captcha_required": return .captcha
        case "missing_required": return .missingRequired
        case "validation_error": return .validationError
        case "no_submit_button": return .noSubmitButton
        case "submitted": return .submitted
        case "cancelled": return .cancelled
        case "skipped_no_fields": return .noFields
        default: return .filled
        }
    }

    private static func parseDetections(_ raw: Any?) -> [Detection] {
        guard let arr = raw as? [[String: Any]] else { return [] }
        return arr.map {
            Detection(fieldType: $0["fieldType"] as? String ?? "",
                      fieldLabel: $0["fieldLabel"] as? String ?? "",
                      labelText: $0["labelText"] as? String ?? "",
                      score: ($0["score"] as? NSNumber)?.intValue ?? 0,
                      currentValue: $0["currentValue"] as? String ?? "")
        }
    }

    fileprivate func didFail(_ error: Error) {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        phase = .failed
        message = error.localizedDescription
        manager?.log(.error, profile.name, "页面加载失败：\(error.localizedDescription)")
    }
}

private final class NavDelegate: NSObject, WKNavigationDelegate, WKUIDelegate {
    weak var session: FormSession?
    init(_ s: FormSession) { session = s }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        MainActor.assumeIsolated { session?.didFail(error) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        MainActor.assumeIsolated { session?.didFail(error) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // target=_blank / window.open: keep inside the same session.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async {
        await MainActor.run {
            if let s = session { s.manager?.log(.warn, s.profile.name, "页面弹窗：\(message)") }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async -> Bool {
        true
    }
}