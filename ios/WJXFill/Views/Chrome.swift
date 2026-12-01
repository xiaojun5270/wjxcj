import SwiftUI
import UIKit
import WebKit

// MARK: - Time formatting

@MainActor
enum TimeFormat {
    private static let hms: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "HH:mm:ss"
        return f
    }()

    private static let mdHms: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "zh_CN")
        f.dateFormat = "M月d日 HH:mm:ss"
        return f
    }()

    static func clock(_ d: Date) -> String {
        hms.string(from: d)
    }

    /// "HH:mm:ss", prefixed with 明天 / M月d日 when not today.
    static func startLabel(_ d: Date) -> String {
        let cal = Calendar.current
        if cal.isDateInToday(d) { return hms.string(from: d) }
        if cal.isDateInTomorrow(d) { return "明天 " + hms.string(from: d) }
        return mdHms.string(from: d)
    }
}

// MARK: - Scroll behavior

extension View {
    /// Interactive keyboard dismissal on drag; tab bar minimization is handled natively by
    /// `.tabBarMinimizeBehavior(.onScrollDown)` on `TabView` without inset-thrashing or per-frame state updates.
    func tabScrollBehavior() -> some View {
        scrollDismissesKeyboard(.interactively)
    }
}

// MARK: - Tap anywhere to dismiss keyboard

@MainActor
enum KeyboardDismiss {
    private static var suppress = false

    static func suppressOnce() { suppress = true }

    static func consumeSuppress() -> Bool {
        guard suppress else { return false }
        suppress = false
        return true
    }

    static func endEditing() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}

/// Installs one window-level tap recognizer that ends editing when tapping outside text inputs.
/// Runs asynchronously so button actions (like selecting a dropdown item) execute first.
struct KeyboardDismissInstaller: UIViewRepresentable {
    func makeUIView(context: Context) -> InstallerView { InstallerView() }
    func updateUIView(_ uiView: InstallerView, context: Context) {}

    final class InstallerView: UIView, UIGestureRecognizerDelegate {
        private weak var installedWindow: UIWindow?
        private var recognizer: UITapGestureRecognizer?

        override func willMove(toWindow newWindow: UIWindow?) {
            super.willMove(toWindow: newWindow)
            if newWindow == nil, let r = recognizer {
                installedWindow?.removeGestureRecognizer(r)
                recognizer = nil
                installedWindow = nil
            }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard let window, window !== installedWindow else { return }
            if let r = recognizer { installedWindow?.removeGestureRecognizer(r) }
            let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
            tap.cancelsTouchesInView = false
            tap.delaysTouchesEnded = false
            tap.delegate = self
            window.addGestureRecognizer(tap)
            recognizer = tap
            installedWindow = window
            isUserInteractionEnabled = false
        }

        @objc private func tapped() {
            DispatchQueue.main.async { [weak self] in
                if KeyboardDismiss.consumeSuppress() { return }
                self?.installedWindow?.endEditing(true)
            }
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            var v = touch.view
            while let cur = v {
                if cur is UITextField || cur is UITextView || cur is WKWebView || cur is UIControl {
                    return false
                }
                if cur.interactions.contains(where: { $0 is UIContextMenuInteraction }) {
                    return false
                }
                v = cur.superview
            }
            return true
        }

        func gestureRecognizer(_ g: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}

// MARK: - Address field with dropdown

struct URLField: View {
    @Environment(AppStore.self) private var store
    @Binding var text: String
    var showWorkspaceOption = false

    @FocusState private var focused: Bool
    @State private var showManager = false

    private struct Suggestion: Identifiable {
        var id: String { url }
        let title: String
        let url: String
        let saved: Bool
    }

    private var allSuggestions: [Suggestion] {
        var seen = Set<String>()
        var out: [Suggestion] = []
        for s in store.savedURLs where seen.insert(s.url).inserted {
            out.append(Suggestion(title: s.name, url: s.url, saved: true))
        }
        for r in store.recentURLs where seen.insert(r).inserted {
            out.append(Suggestion(title: URL(string: r)?.host() ?? "最近使用", url: r, saved: false))
        }
        return out
    }

    private var suggestions: [Suggestion] {
        let all = allSuggestions
        let current = text.normalizedURL
        let known = current.isEmpty || all.contains { $0.url == current }
        let q = text.trimmingCharacters(in: .whitespaces).lowercased()
        return Array(all.filter { item in
            if known { return true }
            return item.url.lowercased().contains(q) || item.title.lowercased().contains(q)
        }.prefix(6))
    }

    var body: some View {
        let current = text.normalizedURL
        VStack(spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: "globe").foregroundStyle(.secondary)
                TextField("https://v.wjx.cn/vm/xxxx.aspx", text: $text)
                    .focused($focused)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.done)
                    .font(.callout.monospaced())
                    .onSubmit {
                        rememberIfValid(text)
                        focused = false
                    }
                if focused && !text.isEmpty {
                    Button {
                        KeyboardDismiss.suppressOnce()
                        text = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(.tertiary)
                    }
                    .buttonStyle(.plain)
                }
                dropdownMenu
            }
            .padding(.leading, 12)
            .padding(.trailing, 6)
            .padding(.vertical, 6)
            .frame(minHeight: 44)
            .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(focused ? Color.indigo.opacity(0.55) : .clear, lineWidth: 1)
            }

            if focused {
                let items = suggestions
                if !items.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(items) { item in
                            let selected = item.url == current
                            Button {
                                text = item.url
                                focused = false
                            } label: {
                                HStack(spacing: 10) {
                                    Image(systemName: selected ? "checkmark.circle.fill" : (item.saved ? "star.fill" : "clock.arrow.circlepath"))
                                        .foregroundStyle(selected ? Color.indigo : (item.saved ? Color.yellow : Color.secondary))
                                        .frame(width: 20)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(item.title).font(.subheadline).foregroundStyle(.primary)
                                        Text(item.url).font(.caption.monospaced()).foregroundStyle(.secondary)
                                            .lineLimit(1).truncationMode(.middle)
                                    }
                                    Spacer(minLength: 0)
                                    if !selected {
                                        Image(systemName: "arrow.up.left").font(.caption).foregroundStyle(.tertiary)
                                    }
                                }
                                .padding(.horizontal, 12)
                                .padding(.vertical, 9)
                                .contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                            if item.id != items.last?.id { Divider().padding(.leading, 42) }
                        }
                    }
                    .cardSurface(radius: 14)
                    .transition(.opacity.combined(with: .move(edge: .top)))
                }
            }
        }
        .animation(.snappy(duration: 0.2), value: focused)
        .onChange(of: focused) { old, new in
            if old && !new { rememberIfValid(text) }
        }
        .sheet(isPresented: $showManager) {
            URLPickerSheet(url: $text)
                .presentationDetents([.medium, .large])
        }
    }

    private func rememberIfValid(_ raw: String) {
        let n = raw.normalizedURL
        guard let u = URL(string: n), let host = u.host(), host.contains(".") else { return }
        store.rememberURL(n)
    }

    private var dropdownMenu: some View {
        Menu {
            let current = text.normalizedURL
            if !store.savedURLs.isEmpty {
                Section("常用问卷") {
                    ForEach(store.savedURLs) { s in
                        Button {
                            text = s.url
                            focused = false
                        } label: {
                            Label(s.name, systemImage: s.url == current ? "checkmark" : "star")
                        }
                    }
                }
            }
            let saved = Set(store.savedURLs.map(\.url))
            let recents = store.recentURLs.filter { !saved.contains($0) }.prefix(5)
            if !recents.isEmpty {
                Section("最近使用") {
                    ForEach(Array(recents), id: \.self) { u in
                        Button {
                            text = u
                            focused = false
                        } label: {
                            Label(u.replacingOccurrences(of: "https://", with: ""),
                                  systemImage: u == current ? "checkmark" : "clock")
                        }
                    }
                }
            }
            Section {
                if showWorkspaceOption && store.targetURL.normalizedURL != current {
                    Button("使用工作台网址", systemImage: "arrow.down.doc") {
                        text = store.targetURL
                        focused = false
                    }
                }
                Button("粘贴网址", systemImage: "doc.on.clipboard") {
                    if let s = UIPasteboard.general.string?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
                        text = s
                        rememberIfValid(s)
                        focused = false
                    }
                }
                Button("收藏当前网址", systemImage: "star.badge.plus") { store.saveAsFavorite(text) }
                    .disabled(current.isEmpty || saved.contains(current))
                Button("管理常用问卷", systemImage: "list.bullet") { showManager = true }
            }
        } label: {
            Image(systemName: "chevron.down")
                .font(.subheadline.weight(.semibold))
                .frame(width: 26, height: 26)
                .contentShape(Circle())
        }
        .compositingGroup()
        .buttonStyle(.glass)
        .buttonBorderShape(.circle)
        .controlSize(.small)
    }
}
