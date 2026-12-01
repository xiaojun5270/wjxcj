import Foundation
import Observation
import UIKit

@MainActor
@Observable
final class AppStore {
    var profiles: [Profile] { didSet { persistChange("profiles", immediateSnapshot: true) } }
    var savedURLs: [SavedURL] { didSet { persistChange("savedURLs", immediateSnapshot: true) } }
    var settings: AppSettings { didSet { persistChange("settings", immediateSnapshot: true) } }
    var targetURL: String { didSet { persistChange("targetURL", immediateSnapshot: false) } }
    var schedule: ScheduleConfig { didSet { persistChange("schedule", immediateSnapshot: true) } }
    var recentURLs: [String] { didSet { persistChange("recentURLs", immediateSnapshot: true) } }
    var workspaceLaunch: WorkspaceLaunchConfig { didSet { persistChange("workspaceLaunch", immediateSnapshot: true) } }

    @ObservationIgnored private var snapshotDirty = false
    @ObservationIgnored private var snapshotTask: Task<Void, Never>?
    @ObservationIgnored private var lifecycleObservers: [NSObjectProtocol] = []

    private struct StoreSnapshot: Codable {
        var profiles: [Profile]?
        var savedURLs: [SavedURL]?
        var settings: AppSettings?
        var targetURL: String?
        var schedule: ScheduleConfig?
        var recentURLs: [String]?
        var workspaceLaunch: WorkspaceLaunchConfig?

        init(profiles: [Profile], savedURLs: [SavedURL], settings: AppSettings, targetURL: String,
             schedule: ScheduleConfig, recentURLs: [String], workspaceLaunch: WorkspaceLaunchConfig) {
            self.profiles = profiles
            self.savedURLs = savedURLs
            self.settings = settings
            self.targetURL = targetURL
            self.schedule = schedule
            self.recentURLs = recentURLs
            self.workspaceLaunch = workspaceLaunch
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            profiles = try? c.decodeIfPresent([Profile].self, forKey: .profiles)
            savedURLs = try? c.decodeIfPresent([SavedURL].self, forKey: .savedURLs)
            settings = try? c.decodeIfPresent(AppSettings.self, forKey: .settings)
            targetURL = try? c.decodeIfPresent(String.self, forKey: .targetURL)
            schedule = try? c.decodeIfPresent(ScheduleConfig.self, forKey: .schedule)
            recentURLs = try? c.decodeIfPresent([String].self, forKey: .recentURLs)
            workspaceLaunch = try? c.decodeIfPresent(WorkspaceLaunchConfig.self, forKey: .workspaceLaunch)
        }
    }

    init() {
        let snap = AppStore.loadSnapshot()

        let loadedProfiles = snap?.profiles ?? AppStore.load("profiles") ?? Defaults.profiles
        profiles = loadedProfiles
        savedURLs = snap?.savedURLs ?? AppStore.load("savedURLs") ?? Defaults.savedURLs
        settings = snap?.settings ?? AppStore.load("settings") ?? AppSettings()
        targetURL = snap?.targetURL ?? UserDefaults.standard.string(forKey: "targetURL") ?? Defaults.targetURL
        recentURLs = snap?.recentURLs ?? AppStore.load("recentURLs") ?? []

        let defaultIds = Array(loadedProfiles.filter(\.enabled).prefix(3).map(\.id))

        let savedSched: ScheduleConfig? = snap?.schedule ?? AppStore.load("schedule")
        if var sched = savedSched {
            if !sched.hasCustomProfiles && sched.profileIds.isEmpty {
                sched.profileIds = defaultIds
            }
            sched.targetAt = ScheduleConfig.nextOccurrence(matching: sched.targetAt)
            schedule = sched
        } else {
            var fresh = ScheduleConfig()
            fresh.profileIds = defaultIds
            schedule = fresh
        }

        let savedLaunch: WorkspaceLaunchConfig? = snap?.workspaceLaunch ?? AppStore.load("workspaceLaunch")
        if var launch = savedLaunch {
            if !launch.hasCustomSelection && launch.profileIds.isEmpty {
                launch.profileIds = defaultIds
            }
            workspaceLaunch = launch
        } else {
            workspaceLaunch = WorkspaceLaunchConfig(profileIds: defaultIds)
        }

        let nc = NotificationCenter.default
        let events: [Notification.Name] = [
            UIApplication.willResignActiveNotification,
            UIApplication.didEnterBackgroundNotification,
            UIApplication.willTerminateNotification
        ]
        lifecycleObservers = events.map { name in
            nc.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.flush() }
            }
        }
    }

    /// Most-recent-first history used by the address dropdown.
    func rememberURL(_ url: String) {
        let n = url.normalizedURL
        guard !n.isEmpty else { return }
        if recentURLs.first == n { return }
        var next = recentURLs.filter { $0 != n }
        next.insert(n, at: 0)
        recentURLs = Array(next.prefix(10))
    }

    func saveAsFavorite(_ url: String) {
        let n = url.normalizedURL
        guard !n.isEmpty, !savedURLs.contains(where: { $0.url == n }) else { return }
        savedURLs.append(SavedURL(name: URL(string: n)?.host() ?? "问卷", url: n))
    }

    var enabledProfiles: [Profile] { profiles.filter(\.enabled) }

    func profile(_ id: String) -> Profile? { profiles.first { $0.id == id } }

    /// Auto-generates the next sequential default remark (e.g. "名单 01", "名单 02").
    func nextDefaultLabel(excludingId: String? = nil, extraUsed: Set<String> = []) -> String {
        let others = profiles.filter { $0.id != excludingId }
        let used = extraUsed.union(others.map { $0.label.trimmingCharacters(in: .whitespaces) })
        var maxNum = others.count + extraUsed.count
        for lbl in used where lbl.hasPrefix("名单") {
            let rest = lbl.dropFirst(2).trimmingCharacters(in: .whitespaces)
            if let num = Int(rest), num > maxNum { maxNum = num }
        }
        var n = max(1, maxNum + 1)
        while used.contains(String(format: "名单 %02d", n)) {
            n += 1
        }
        return String(format: "名单 %02d", n)
    }

    func upsert(_ p: Profile) {
        var item = p
        item.name = item.name.trimmingCharacters(in: .whitespacesAndNewlines)
        item.employeeId = item.employeeId.trimmingCharacters(in: .whitespacesAndNewlines)
        item.email = item.email.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedLabel = item.label.trimmingCharacters(in: .whitespacesAndNewlines)
        item.label = trimmedLabel.isEmpty ? nextDefaultLabel(excludingId: item.id) : trimmedLabel
        if let i = profiles.firstIndex(where: { $0.id == item.id }) {
            profiles[i] = item
        } else {
            profiles.append(item)
        }
    }

    func removeProfile(id: String) {
        profiles.removeAll { $0.id == id }
        if workspaceLaunch.profileIds.contains(id) {
            workspaceLaunch.profileIds.removeAll { $0 == id }
            workspaceLaunch.hasCustomSelection = true
        }
        if schedule.profileIds.contains(id) {
            schedule.profileIds.removeAll { $0 == id }
            schedule.hasCustomProfiles = true
        }
    }

    func clearProfiles() {
        profiles = []
        workspaceLaunch.profileIds = []
        workspaceLaunch.hasCustomSelection = true
        schedule.profileIds = []
        schedule.hasCustomProfiles = true
    }

    /// Same formats as the extension's bulk import: JSON array, or one record per line
    /// "姓名,工号,邮箱,备注" separated by tab / comma / semicolon / whitespace.
    func importProfiles(from raw: String) -> Int {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return 0 }
        var imported: [Profile] = []
        var assignedLabels: Set<String> = []

        func resolvedLabel(_ rawLabel: String) -> String {
            let trimmed = rawLabel.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                assignedLabels.insert(trimmed)
                return trimmed
            }
            let generated = nextDefaultLabel(extraUsed: assignedLabels)
            assignedLabels.insert(generated)
            return generated
        }

        if text.hasPrefix("["), let data = text.data(using: .utf8),
           let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            for item in arr {
                let name = (item["name"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                let emp = "\(item["employeeId"] ?? "")".trimmingCharacters(in: .whitespaces)
                let email = (item["email"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                if name.isEmpty && emp.isEmpty && email.isEmpty { continue }
                let label = resolvedLabel(item["label"] as? String ?? "")
                imported.append(Profile(label: label, name: name, employeeId: emp, email: email,
                                        enabled: item["enabled"] as? Bool ?? true))
            }
        }

        if imported.isEmpty {
            for line in text.components(separatedBy: .newlines) {
                let l = line.trimmingCharacters(in: .whitespaces)
                if l.isEmpty { continue }
                var parts = l.components(separatedBy: CharacterSet(charactersIn: "\t,，;；"))
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                if parts.count == 1 { parts = l.split(whereSeparator: \.isWhitespace).map(String.init) }
                let name = parts.count > 0 ? parts[0] : ""
                if name == "姓名" { continue } // header row
                let emp = parts.count > 1 ? parts[1] : ""
                let email = parts.count > 2 ? parts[2] : ""
                let rawLabel = parts.count > 3 ? parts[3] : ""
                if name.isEmpty && emp.isEmpty && email.isEmpty { continue }
                imported.append(Profile(label: resolvedLabel(rawLabel), name: name, employeeId: emp, email: email))
            }
        }
        profiles.append(contentsOf: imported)
        return imported.count
    }

    func exportCSV() -> String {
        func esc(_ s: String) -> String {
            s.contains(",") || s.contains("\"") ? "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" : s
        }
        var out = "\u{FEFF}姓名,工号,邮箱,备注,启用\n"
        for p in profiles {
            out += [p.name, p.employeeId, p.email, p.label, p.enabled ? "是" : "否"].map(esc).joined(separator: ",") + "\n"
        }
        return out
    }

    /// Writes immediately to UserDefaults and persists an atomic JSON snapshot to Application Support
    /// so settings survive immediate force-quit without relying on async cfprefsd flushing.
    private func persistChange(_ key: String, immediateSnapshot: Bool) {
        writeKeyToDefaults(key)
        snapshotDirty = true
        snapshotTask?.cancel()
        snapshotTask = nil
        if immediateSnapshot {
            writeSnapshot()
        } else {
            snapshotTask = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(150))
                guard !Task.isCancelled else { return }
                self?.writeSnapshot()
            }
        }
    }

    func flush() {
        snapshotTask?.cancel()
        snapshotTask = nil
        if snapshotDirty {
            writeSnapshot()
        }
    }

    private func writeKeyToDefaults(_ key: String) {
        switch key {
        case "profiles": save(profiles, key)
        case "savedURLs": save(savedURLs, key)
        case "settings": save(settings, key)
        case "schedule": save(schedule, key)
        case "recentURLs": save(recentURLs, key)
        case "workspaceLaunch": save(workspaceLaunch, key)
        case "targetURL": UserDefaults.standard.set(targetURL, forKey: key)
        default: break
        }
    }

    private func writeSnapshot() {
        snapshotDirty = false
        guard let url = AppStore.snapshotURL() else { return }
        let snap = StoreSnapshot(
            profiles: profiles,
            savedURLs: savedURLs,
            settings: settings,
            targetURL: targetURL,
            schedule: schedule,
            recentURLs: recentURLs,
            workspaceLaunch: workspaceLaunch
        )
        if let data = try? JSONEncoder().encode(snap) {
            try? data.write(to: url, options: .atomic)
        }
    }

    private static func snapshotURL() -> URL? {
        guard let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            return nil
        }
        let dir = base.appendingPathComponent("WJXFill", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("store_v1.json")
    }

    private static func loadSnapshot() -> StoreSnapshot? {
        guard let url = snapshotURL(),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(StoreSnapshot.self, from: data)
    }

    private func save<T: Encodable>(_ value: T, _ key: String) {
        if let data = try? JSONEncoder().encode(value) { UserDefaults.standard.set(data, forKey: key) }
    }

    private static func load<T: Decodable>(_ key: String) -> T? {
        guard let data = UserDefaults.standard.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }
}
