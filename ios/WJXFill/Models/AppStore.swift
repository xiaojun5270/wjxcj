import Foundation
import Observation

@MainActor
@Observable
final class AppStore {
    var profiles: [Profile] { didSet { markDirty("profiles") } }
    var savedURLs: [SavedURL] { didSet { markDirty("savedURLs") } }
    var settings: AppSettings { didSet { markDirty("settings") } }
    var targetURL: String { didSet { markDirty("targetURL") } }
    var schedule: ScheduleConfig { didSet { markDirty("schedule") } }
    var recentURLs: [String] { didSet { markDirty("recentURLs") } }

    @ObservationIgnored private var dirty: Set<String> = []
    @ObservationIgnored private var saveTask: Task<Void, Never>?

    init() {
        profiles = AppStore.load("profiles") ?? Defaults.profiles
        savedURLs = AppStore.load("savedURLs") ?? Defaults.savedURLs
        settings = AppStore.load("settings") ?? AppSettings()
        targetURL = UserDefaults.standard.string(forKey: "targetURL") ?? Defaults.targetURL
        var sched: ScheduleConfig = AppStore.load("schedule") ?? ScheduleConfig()
        if sched.profileIds.isEmpty { sched.profileIds = Array(Defaults.profiles.prefix(3).map(\.id)) }
        let migrated = UserDefaults.standard.bool(forKey: "migratedDefault1300")
        if sched.targetAt < Date() || !migrated { sched.targetAt = ScheduleConfig.defaultTime() }
        UserDefaults.standard.set(true, forKey: "migratedDefault1300")
        schedule = sched
        recentURLs = AppStore.load("recentURLs") ?? []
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

    func upsert(_ p: Profile) {
        if let i = profiles.firstIndex(where: { $0.id == p.id }) { profiles[i] = p } else { profiles.append(p) }
    }

    func resetProfiles() { profiles = Defaults.profiles }

    /// Same formats as the extension's bulk import: JSON array, or one record per line
    /// "姓名,工号,邮箱,备注" separated by tab / comma / semicolon / whitespace.
    func importProfiles(from raw: String) -> Int {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return 0 }
        var imported: [Profile] = []

        if text.hasPrefix("["), let data = text.data(using: .utf8),
           let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            for item in arr {
                let name = (item["name"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                let emp = "\(item["employeeId"] ?? "")".trimmingCharacters(in: .whitespaces)
                let email = (item["email"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                if name.isEmpty && emp.isEmpty && email.isEmpty { continue }
                imported.append(Profile(label: item["label"] as? String ?? "", name: name, employeeId: emp, email: email,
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
                let label = parts.count > 3 ? parts[3] : ""
                if name.isEmpty && emp.isEmpty && email.isEmpty { continue }
                imported.append(Profile(label: label, name: name, employeeId: emp, email: email))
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

    /// Coalesces rapid edits (typing, steppers) into one write 0.4 s after the last change.
    private func markDirty(_ key: String) {
        dirty.insert(key)
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            self?.flush()
        }
    }

    func flush() {
        let keys = dirty
        dirty.removeAll()
        for key in keys {
            switch key {
            case "profiles": save(profiles, key)
            case "savedURLs": save(savedURLs, key)
            case "settings": save(settings, key)
            case "schedule": save(schedule, key)
            case "recentURLs": save(recentURLs, key)
            case "targetURL": UserDefaults.standard.set(targetURL, forKey: key)
            default: break
            }
        }
    }

    private func save<T: Encodable>(_ value: T, _ key: String) {
        if let data = try? JSONEncoder().encode(value) { UserDefaults.standard.set(data, forKey: key) }
    }

    private static func load<T: Decodable>(_ key: String) -> T? {
        guard let data = UserDefaults.standard.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }
}
