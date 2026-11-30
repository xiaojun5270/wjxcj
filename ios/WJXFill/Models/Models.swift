import Foundation

struct Profile: Codable, Identifiable, Hashable {
    var id: String = UUID().uuidString
    var label: String = ""
    var name: String
    var employeeId: String
    var email: String
    var enabled: Bool = true

    var title: String { label.isEmpty ? name : label }
    var initial: String { String(name.prefix(1)) }
}

struct SavedURL: Codable, Identifiable, Hashable {
    var id: String = UUID().uuidString
    var name: String
    var url: String
}

struct Keywords: Codable, Hashable {
    var name: [String]
    var employeeId: [String]
    var email: [String]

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

struct ScheduleConfig: Codable, Hashable {
    var targetAt: Date = ScheduleConfig.defaultTime()
    var mode: ScheduleMode = .preopenThenRefresh
    var preOpenLeadSec: Int = 30
    var profileIds: [String] = []
    var url: String = Defaults.targetURL
    var autoSubmit: Bool = true
    var submitDelaySec: Double = 0.5
    var submitJitterSec: Double = 0
    var offsetMs: Int = 0
    var staggerMs: Int = 0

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
