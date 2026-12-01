import Foundation

struct Profile: Codable, Identifiable, Hashable {
    var id: String
    var label: String
    var name: String
    var employeeId: String
    var email: String
    var enabled: Bool

    init(id: String = UUID().uuidString, label: String = "", name: String, employeeId: String, email: String, enabled: Bool = true) {
        self.id = id
        self.label = label
        self.name = name
        self.employeeId = employeeId
        self.email = email
        self.enabled = enabled
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        label = try c.decodeIfPresent(String.self, forKey: .label) ?? ""
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        employeeId = try c.decodeIfPresent(String.self, forKey: .employeeId) ?? ""
        email = try c.decodeIfPresent(String.self, forKey: .email) ?? ""
        enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? true
    }

    var title: String { label.isEmpty ? name : label }
    var initial: String { String(name.prefix(1)) }
}

struct SavedURL: Codable, Identifiable, Hashable {
    var id: String
    var name: String
    var url: String

    init(id: String = UUID().uuidString, name: String, url: String) {
        self.id = id
        self.name = name
        self.url = url
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? "问卷"
        url = try c.decodeIfPresent(String.self, forKey: .url) ?? ""
    }
}

struct Keywords: Codable, Hashable {
    var name: [String]
    var employeeId: [String]
    var email: [String]

    init(name: [String], employeeId: [String], email: [String]) {
        self.name = name
        self.employeeId = employeeId
        self.email = email
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = Keywords.defaults
        name = try c.decodeIfPresent([String].self, forKey: .name) ?? d.name
        employeeId = try c.decodeIfPresent([String].self, forKey: .employeeId) ?? d.employeeId
        email = try c.decodeIfPresent([String].self, forKey: .email) ?? d.email
    }

    static let defaults = Keywords(
        name: ["姓名", "真实姓名", "员工姓名", "本人姓名", "填表人姓名", "参与者姓名", "联系人姓名", "中文姓名", "填报人", "名字",
               "fullname", "full name", "your name", "realname", "real name"],
        employeeId: ["工号", "员工工号", "员工号", "员工编号", "职工号", "职工编号", "人员编号", "工作证号", "内网工号", "企业工号",
                     "empid", "emp_id", "employeeid", "employee_id", "employee id", "staffid", "staff_id", "staff id",
                     "jobnumber", "job_number", "workid", "work_id", "badge", "empno"],
        email: ["邮箱", "电子邮箱", "电子邮件", "企业邮箱", "工作邮箱", "个人邮箱", "联系邮箱", "公司邮箱", "邮件地址",
                "email", "e-mail", "mail", "email address"]
    )
}

enum SourceChannel: String, Codable, CaseIterable, Identifiable {
    case wechat
    case mobileSafari

    var id: String { rawValue }
    var title: String {
        switch self {
        case .wechat: return "微信"
        case .mobileSafari: return "手机浏览器"
        }
    }

    /// Suffix appended by WKWebViewConfiguration.applicationNameForUserAgent.
    func userAgentSuffix(seed: String) -> String {
        switch self {
        case .wechat:
            let versions = [
                "8.0.54(0x18003632)",
                "8.0.55(0x1800372f)",
                "8.0.56(0x18003830)",
                "8.0.57(0x1800392d)"
            ]
            let netTypes = ["WIFI", "5G", "4G"]
            let h = seed.unicodeScalars.reduce(UInt(5381)) { (($0 &<< 5) &+ $0) &+ UInt($1.value) }
            let v = versions[Int(h % UInt(versions.count))]
            let net = netTypes[Int((h / 7) % UInt(netTypes.count))]
            return "Mobile/15E148 MicroMessenger/\(v) NetType/\(net) Language/zh_CN"
        case .mobileSafari:
            return "Version/26.0 Mobile/15E148 Safari/604.1"
        }
    }
}

/// Keys mirror DEFAULT_SETTINGS in src/shared/defaults.js so the JSON can be handed to the page script as-is.
struct AppSettings: Codable, Hashable {
    var autoFillOnLoad = true
    var autoEnterCountdown = true
    var countdownBufferMs = 250
    var autoClickCoverStart = true
    var autoSubmitDelayMs = 350
    var autoSubmitJitterMs = 0
    var requireAllRequiredFilled = true
    var autoCheckPrivacyBox = true
    var simulateHumanClick = true
    var observeDynamicDom = true
    var fillDelayMs = 180
    var triggerBlurValidation = true
    var overwriteFilledFields = false
    var keepScreenAwake = true
    var sourceChannel: SourceChannel = .wechat
    var customKeywords = Keywords.defaults

    init() {}

    // Tolerant decoding so new fields never wipe stored settings.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = AppSettings()
        autoFillOnLoad = try c.decodeIfPresent(Bool.self, forKey: .autoFillOnLoad) ?? d.autoFillOnLoad
        autoEnterCountdown = try c.decodeIfPresent(Bool.self, forKey: .autoEnterCountdown) ?? d.autoEnterCountdown
        countdownBufferMs = try c.decodeIfPresent(Int.self, forKey: .countdownBufferMs) ?? d.countdownBufferMs
        autoClickCoverStart = try c.decodeIfPresent(Bool.self, forKey: .autoClickCoverStart) ?? d.autoClickCoverStart
        autoSubmitDelayMs = try c.decodeIfPresent(Int.self, forKey: .autoSubmitDelayMs) ?? d.autoSubmitDelayMs
        autoSubmitJitterMs = try c.decodeIfPresent(Int.self, forKey: .autoSubmitJitterMs) ?? d.autoSubmitJitterMs
        requireAllRequiredFilled = try c.decodeIfPresent(Bool.self, forKey: .requireAllRequiredFilled) ?? d.requireAllRequiredFilled
        autoCheckPrivacyBox = try c.decodeIfPresent(Bool.self, forKey: .autoCheckPrivacyBox) ?? d.autoCheckPrivacyBox
        simulateHumanClick = try c.decodeIfPresent(Bool.self, forKey: .simulateHumanClick) ?? d.simulateHumanClick
        observeDynamicDom = try c.decodeIfPresent(Bool.self, forKey: .observeDynamicDom) ?? d.observeDynamicDom
        fillDelayMs = try c.decodeIfPresent(Int.self, forKey: .fillDelayMs) ?? d.fillDelayMs
        triggerBlurValidation = try c.decodeIfPresent(Bool.self, forKey: .triggerBlurValidation) ?? d.triggerBlurValidation
        overwriteFilledFields = try c.decodeIfPresent(Bool.self, forKey: .overwriteFilledFields) ?? d.overwriteFilledFields
        keepScreenAwake = try c.decodeIfPresent(Bool.self, forKey: .keepScreenAwake) ?? d.keepScreenAwake
        sourceChannel = try c.decodeIfPresent(SourceChannel.self, forKey: .sourceChannel) ?? d.sourceChannel
        customKeywords = try c.decodeIfPresent(Keywords.self, forKey: .customKeywords) ?? d.customKeywords
    }
}

enum ScheduleMode: String, Codable, CaseIterable, Identifiable {
    case preopenThenRefresh
    case refreshOpenOnly

    var id: String { rawValue }
    var title: String {
        switch self {
        case .preopenThenRefresh: return "提前预开 + 准点刷新"
        case .refreshOpenOnly: return "仅刷新已打开会话"
        }
    }
}

struct WorkspaceLaunchConfig: Codable, Hashable {
    var profileIds: [String]
    var autoSubmit: Bool
    var delaySec: Double
    var hasCustomSelection: Bool

    init(profileIds: [String] = [], autoSubmit: Bool = false, delaySec: Double = 0.5, hasCustomSelection: Bool = false) {
        self.profileIds = profileIds
        self.autoSubmit = autoSubmit
        self.delaySec = delaySec
        self.hasCustomSelection = hasCustomSelection
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = WorkspaceLaunchConfig()
        profileIds = try c.decodeIfPresent([String].self, forKey: .profileIds) ?? d.profileIds
        autoSubmit = try c.decodeIfPresent(Bool.self, forKey: .autoSubmit) ?? d.autoSubmit
        delaySec = try c.decodeIfPresent(Double.self, forKey: .delaySec) ?? d.delaySec
        hasCustomSelection = try c.decodeIfPresent(Bool.self, forKey: .hasCustomSelection) ?? !profileIds.isEmpty
    }
}

struct ScheduleConfig: Codable, Hashable {
    var targetAt: Date = ScheduleConfig.defaultTime()
    var mode: ScheduleMode = .preopenThenRefresh
    var preOpenLeadSec: Int = 30
    var profileIds: [String] = []
    var hasCustomProfiles: Bool = false
    var url: String = Defaults.targetURL
    var autoSubmit: Bool = true
    var submitDelaySec: Double = 0.5
    var submitJitterSec: Double = 0
    var offsetMs: Int = 0
    var staggerMs: Int = 0

    init() {}

    // Tolerant decoding so schema additions never reset saved schedule settings.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = ScheduleConfig()
        targetAt = try c.decodeIfPresent(Date.self, forKey: .targetAt) ?? d.targetAt
        mode = try c.decodeIfPresent(ScheduleMode.self, forKey: .mode) ?? d.mode
        preOpenLeadSec = try c.decodeIfPresent(Int.self, forKey: .preOpenLeadSec) ?? d.preOpenLeadSec
        profileIds = try c.decodeIfPresent([String].self, forKey: .profileIds) ?? d.profileIds
        hasCustomProfiles = try c.decodeIfPresent(Bool.self, forKey: .hasCustomProfiles) ?? !profileIds.isEmpty
        url = try c.decodeIfPresent(String.self, forKey: .url) ?? d.url
        autoSubmit = try c.decodeIfPresent(Bool.self, forKey: .autoSubmit) ?? d.autoSubmit
        submitDelaySec = try c.decodeIfPresent(Double.self, forKey: .submitDelaySec) ?? d.submitDelaySec
        submitJitterSec = try c.decodeIfPresent(Double.self, forKey: .submitJitterSec) ?? d.submitJitterSec
        offsetMs = try c.decodeIfPresent(Int.self, forKey: .offsetMs) ?? d.offsetMs
        staggerMs = try c.decodeIfPresent(Int.self, forKey: .staggerMs) ?? d.staggerMs
    }

    static let defaultHour = 13

    /// Next 13:00:00 (today if still ahead, otherwise tomorrow).
    static func defaultTime(from now: Date = Date()) -> Date {
        let cal = Calendar.current
        var comps = cal.dateComponents([.year, .month, .day], from: now)
        comps.hour = defaultHour
        comps.minute = 0
        comps.second = 0
        let today = cal.date(from: comps) ?? now
        if today > now.addingTimeInterval(5) { return today }
        return cal.date(byAdding: .day, value: 1, to: today) ?? today
    }

    /// Preserves the user's chosen hour/minute/second when a saved time is already in the past.
    static func nextOccurrence(matching saved: Date, from now: Date = Date()) -> Date {
        if saved > now.addingTimeInterval(5) { return saved }
        let cal = Calendar.current
        let hm = cal.dateComponents([.hour, .minute, .second], from: saved)
        var comps = cal.dateComponents([.year, .month, .day], from: now)
        comps.hour = hm.hour ?? defaultHour
        comps.minute = hm.minute ?? 0
        comps.second = hm.second ?? 0
        let today = cal.date(from: comps) ?? defaultTime(from: now)
        if today > now.addingTimeInterval(5) { return today }
        return cal.date(byAdding: .day, value: 1, to: today) ?? today
    }

    static func nextMinute() -> Date {
        let now = Date()
        let cal = Calendar.current
        let start = cal.dateInterval(of: .minute, for: now)?.start ?? now
        return start.addingTimeInterval(120)
    }
}

enum Defaults {
    static let targetURL = "https://v.wjx.cn/vm/tghWxdt.aspx"

    static let profiles: [Profile] = [
        ("张伟", "E10001", "zhangwei"), ("李敏", "E10002", "limin"), ("王强", "E10003", "wangqiang"),
        ("刘洋", "E10004", "liuyang"), ("陈静", "E10005", "chenjing"), ("杨帆", "E10006", "yangfan"),
        ("赵敏", "E10007", "zhaomin"), ("黄磊", "E10008", "huanglei"), ("周婷", "E10009", "zhouting"),
        ("吴涛", "E10010", "wutao"), ("徐雯", "E10011", "xuwen"), ("孙浩", "E10012", "sunhao"),
        ("马丽", "E10013", "mali")
    ].enumerated().map { idx, item in
        Profile(id: "preset-\(idx + 1)", label: String(format: "内置 %02d", idx + 1),
                name: item.0, employeeId: item.1, email: "\(item.2)@company.com")
    }

    static let savedURLs: [SavedURL] = [
        SavedURL(id: "url-default", name: "活动问卷 (默认)", url: targetURL)
    ]
}

struct LogEntry: Identifiable, Hashable {
    enum Level: String { case info, warn, error }
    let id = UUID()
    let date = Date()
    let level: Level
    let source: String
    let message: String
}

extension String {
    /// Mirrors normalizeHttpInput in src/shared/url-matcher.js.
    var normalizedURL: String {
        let t = trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return "" }
        if t.range(of: "^[a-zA-Z][a-zA-Z\\d+\\-.]*:", options: .regularExpression) != nil { return t }
        if t.hasPrefix("//") { return "https:" + t }
        return "https://" + t
    }
}
