import Foundation
import SwiftUI
import UIKit

@MainActor
@Observable
final class SessionManager {
    let store: AppStore
    var sessions: [FormSession] = []
    var logs: [LogEntry] = []
    var scheduleArmed = false
    var schedulePreOpened = false
    var scheduleSummary = ""
    var lastRunAt: Date?

    @ObservationIgnored private var ticker: Timer?
    @ObservationIgnored private var fired = false

    init(store: AppStore) {
        self.store = store
        WebKitPrewarm.start()
    }

    /// The schedule timer only runs while armed and never touches observable state,
    /// so it does not cause any SwiftUI re-render by itself.
    private func startTicker() {
        ticker?.invalidate()
        let t = Timer(timeInterval: 0.02, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        t.tolerance = 0.005
        RunLoop.main.add(t, forMode: .common)
        ticker = t
    }

    private func stopTicker() {
        ticker?.invalidate()
        ticker = nil
    }

    // MARK: - Sessions

    func session(for profileId: String) -> FormSession? { sessions.first { $0.profile.id == profileId } }

    func isBound(_ profileId: String) -> Bool { session(for: profileId) != nil }

    var freeProfiles: [Profile] { store.enabledProfiles.filter { !isBound($0.id) } }

    /// One profile ↔ one session (strict one-to-one, like the extension). Re-opening a bound profile replaces its session.
    @discardableResult
    func open(profile: Profile, url: String, held: Bool = false, autoSubmit: Bool = false,
              delayMs: Int? = nil, jitterMs: Int? = nil) -> FormSession? {
        guard let u = URL(string: url.normalizedURL), let scheme = u.scheme, ["http", "https"].contains(scheme) else {
            log(.error, "系统", "无效的网址：\(url)")
            return nil
        }
        store.rememberURL(u.absoluteString)
        if let old = session(for: profile.id) { close(old) }
        let s = FormSession(profile: profile, url: u, held: held, autoSubmit: autoSubmit,
                            submitDelayMs: delayMs, submitJitterMs: jitterMs, manager: self)
        sessions.append(s)
        log(.info, profile.name, held ? "预热打开 \(u.absoluteString)" : "打开 \(u.absoluteString)")
        return s
    }

    func launch(profileIds: [String], url: String, autoSubmit: Bool, delaySec: Double, staggerMs: Int) async -> Int {
        let list = profileIds.compactMap { store.profile($0) }
        var count = 0
        for (i, p) in list.enumerated() {
            if open(profile: p, url: url, autoSubmit: autoSubmit, delayMs: Int(delaySec * 1000)) != nil { count += 1 }
            if i < list.count - 1 {
                if staggerMs > 0 { try? await Task.sleep(for: .milliseconds(staggerMs)) } else { await Task.yield() }
            }
        }
        return count
    }

    func close(_ s: FormSession) {
        s.teardown()
        sessions.removeAll { $0.id == s.id }
    }

    func closeAll() {
        let count = sessions.count
        guard count > 0 else { return }
        sessions.forEach { $0.teardown() }
        sessions.removeAll()
        schedulePreOpened = false
        log(.info, "系统", "已一键关闭 \(count) 个窗口")
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    func refillAll() { sessions.forEach { $0.fillNow() } }
    func reloadAll() { sessions.forEach { $0.reload() } }
    func submitAll() { sessions.forEach { $0.submitNow() } }

    // MARK: - Schedule

    var fireAt: Date { store.schedule.targetAt.addingTimeInterval(Double(store.schedule.offsetMs) / 1000) }

    var preOpenAt: Date? {
        let s = store.schedule
        guard s.mode == .preopenThenRefresh, s.preOpenLeadSec != 0 else { return nil }
        return s.preOpenLeadSec < 0 ? Date.distantPast : fireAt.addingTimeInterval(-Double(s.preOpenLeadSec))
    }

    func armSchedule() -> String? {
        let s = store.schedule
        if fireAt <= Date() { return "目标时间必须晚于当前时间" }
        if s.profileIds.compactMap({ store.profile($0) }).isEmpty { return "请至少选择一个名单" }
        if URL(string: s.url.normalizedURL)?.host == nil { return "请填写有效的问卷网址" }
        store.rememberURL(s.url)
        scheduleArmed = true
        schedulePreOpened = false
        fired = false
        scheduleSummary = ""
        UIApplication.shared.isIdleTimerDisabled = store.settings.keepScreenAwake
        startTicker()
        log(.info, "定时", "已启动定时：\(fireAt.formatted(date: .omitted, time: .standard))，\(s.profileIds.count) 人")
        return nil
    }

    func cancelSchedule() {
        scheduleArmed = false
        schedulePreOpened = false
        stopTicker()
        UIApplication.shared.isIdleTimerDisabled = false
        log(.info, "定时", "已取消定时任务")
    }

    func preOpenNow() {
        let s = store.schedule
        var opened = 0
        for p in s.profileIds.compactMap({ store.profile($0) }) {
            if let existing = session(for: p.id), existing.launchURL.absoluteString == s.url.normalizedURL {
                existing.held = true
                existing.phase = .held
                continue
            }
            if open(profile: p, url: s.url, held: true) != nil { opened += 1 }
        }
        schedulePreOpened = true
        log(.info, "定时", "预热完成：新开 \(opened) 个页面")
    }

    func runScheduleNow() async {
        fired = true
        let s = store.schedule
        let delayMs = Int(s.submitDelaySec * 1000)
        let jitterMs = Int(s.submitJitterSec * 1000)
        var refreshed = 0
        var openedNew = 0
        let targets = s.profileIds.compactMap { store.profile($0) }

        for (i, p) in targets.enumerated() {
            if let existing = session(for: p.id) {
                existing.release(autoSubmit: s.autoSubmit, delayMs: delayMs, jitterMs: jitterMs)
                refreshed += 1
            } else if s.mode == .preopenThenRefresh {
                if open(profile: p, url: s.url, autoSubmit: s.autoSubmit, delayMs: delayMs, jitterMs: jitterMs) != nil {
                    openedNew += 1
                }
            }
            if s.staggerMs > 0 && i < targets.count - 1 { try? await Task.sleep(for: .milliseconds(s.staggerMs)) }
        }
        lastRunAt = Date()
        stopTicker()
        scheduleArmed = false
        schedulePreOpened = false
        let suffix = s.autoSubmit ? "（填完自动提交）" : ""
        scheduleSummary = openedNew == 0
            ? "已准点刷新 \(refreshed) 个预热页面\(suffix)"
            : "已刷新 \(refreshed) 个预热页并补开 \(openedNew) 页\(suffix)"
        log(.info, "定时", scheduleSummary)
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }

    private func tick() {
        guard scheduleArmed, !fired else { stopTicker(); return }
        let now = Date()
        if !schedulePreOpened, let pre = preOpenAt, now >= pre {
            preOpenNow()
        }
        if now >= fireAt {
            fired = true
            Task { await runScheduleNow() }
        }
    }

    // MARK: - Logs & feedback

    @ObservationIgnored private var pendingLogs: [LogEntry] = []
    @ObservationIgnored private var logFlushScheduled = false

    func log(_ level: LogEntry.Level, _ source: String, _ message: String) {
        pendingLogs.append(LogEntry(level: level, source: source, message: message))
        guard !logFlushScheduled else { return }
        logFlushScheduled = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            guard let self else { return }
            self.logFlushScheduled = false
            var next = self.logs + self.pendingLogs
            self.pendingLogs.removeAll()
            if next.count > 500 { next.removeFirst(next.count - 500) }
            self.logs = next
        }
    }

    func notifyChange(_ s: FormSession) {
        let gen = UINotificationFeedbackGenerator()
        gen.notificationOccurred(s.phase == .captcha ? .warning : .success)
    }

    var summary: (total: Int, submitted: Int, attention: Int, waiting: Int) {
        (sessions.count,
         sessions.filter { $0.phase == .submitted }.count,
         sessions.filter { $0.phase.needsAttention }.count,
         sessions.filter { [.held, .countdown, .waitingSubmit].contains($0.phase) }.count)
    }
}
