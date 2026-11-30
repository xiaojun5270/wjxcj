import SwiftUI
import WebKit

/// Temporarily moves a session's WKWebView out of the parking lot into the visible hierarchy.
struct LiveWebView: UIViewRepresentable {
    let session: FormSession

    func makeUIView(context: Context) -> UIView {
        let container = UIView()
        container.backgroundColor = .systemBackground
        attach(session.webView, to: container)
        return container
    }

    func updateUIView(_ container: UIView, context: Context) {
        if session.webView.superview !== container {
            container.subviews.forEach { sub in
                if let wv = sub as? WKWebView { ParkingLot.shared.park(wv) }
            }
            attach(session.webView, to: container)
        }
    }

    static func dismantleUIView(_ container: UIView, coordinator: ()) {
        container.subviews.forEach { sub in
            if let wv = sub as? WKWebView { ParkingLot.shared.park(wv) }
        }
    }

    private func attach(_ wv: WKWebView, to container: UIView) {
        wv.removeFromSuperview()
        wv.frame = container.bounds
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(wv)
    }
}

struct SessionDetailView: View {
    @Environment(SessionManager.self) private var manager
    @Environment(\.dismiss) private var dismiss
    @State private var current: FormSession
    @State private var showFields = false
    @Namespace private var glassNS

    init(initial: FormSession) {
        _current = State(initialValue: initial)
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            LiveWebView(session: current)
                .ignoresSafeArea(edges: .bottom)

            controls
                .padding(.horizontal)
                .padding(.bottom, 8)
        }
        .safeAreaInset(edge: .top) { header }
        .sheet(isPresented: $showFields) {
            FieldsSheet(session: current)
                .presentationDetents([.medium])
        }
        .onChange(of: manager.sessions.count) {
            if !manager.sessions.contains(where: { $0.id == current.id }) {
                if let first = manager.sessions.first { current = first } else { dismiss() }
            }
        }
    }

    private var header: some View {
        VStack(spacing: 10) {
            GlassEffectContainer(spacing: 10) {
                HStack(spacing: 10) {
                    Button { dismiss() } label: {
                        Image(systemName: "chevron.down").font(.headline).frame(width: 40, height: 40)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.interactive(), in: Circle())

                    HStack(spacing: 10) {
                        Avatar(text: current.profile.initial, size: 30, tint: current.phase.tint)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(current.profile.name).font(.subheadline.weight(.semibold))
                            Text(current.title.isEmpty ? current.currentURL : current.title)
                                .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        StatusBadge(phase: current.phase)
                    }
                    .padding(.horizontal, 10)
                    .frame(height: 44)
                    .glassEffect(.regular, in: Capsule())

                    Menu {
                        Button("刷新页面", systemImage: "arrow.clockwise") { current.reload() }
                        Button("后退", systemImage: "chevron.backward") { current.webView.goBack() }
                            .disabled(!current.webView.canGoBack)
                        Button("强制进入（跳过倒计时）", systemImage: "forward.end") { current.enterNow() }
                        Button("查看识别字段", systemImage: "list.bullet.rectangle") { showFields = true }
                        Button("复制当前网址", systemImage: "doc.on.doc") { UIPasteboard.general.string = current.currentURL }
                        Divider()
                        Button("关闭会话", systemImage: "xmark", role: .destructive) {
                            let s = current
                            manager.close(s)
                        }
                        if manager.sessions.count > 1 {
                            Button("一键关闭全部窗口（\(manager.sessions.count)）", systemImage: "xmark.circle", role: .destructive) {
                                manager.closeAll()
                            }
                        }
                    } label: {
                        Image(systemName: "ellipsis").font(.headline).frame(width: 40, height: 40)
                    }
                    .glassEffect(.regular.interactive(), in: Circle())
                }
            }

            if manager.sessions.count > 1 { switcher }
        }
        .padding(.horizontal)
        .padding(.top, 4)
    }

    private var switcher: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            GlassEffectContainer(spacing: 6) {
                HStack(spacing: 6) {
                    ForEach(manager.sessions) { s in
                        let on = s.id == current.id
                        Button {
                            withAnimation(.snappy) { current = s }
                        } label: {
                            HStack(spacing: 5) {
                                Circle().fill(s.phase.tint).frame(width: 7, height: 7)
                                Text(s.profile.name).font(.caption.weight(on ? .bold : .regular))
                            }
                            .foregroundStyle(on ? Color.white : Color.primary)
                            .padding(.horizontal, 11)
                            .padding(.vertical, 7)
                        }
                        .buttonStyle(.plain)
                        .glassEffect(on ? Glass.regular.tint(.indigo).interactive() : Glass.regular.interactive(), in: Capsule())
                        .glassEffectID(s.id, in: glassNS)
                    }
                }
            }
        }
        .scrollClipDisabled()
    }

    private var controls: some View {
        VStack(spacing: 10) {
            if let banner = bannerText {
                Label { bannerLabel(banner) } icon: { Image(systemName: current.phase.symbol) }
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(current.phase.tint)
                    .monospacedDigit()
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .glassEffect(Glass.regular.tint(current.phase.tint.opacity(0.15)), in: Capsule())
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            GlassEffectContainer(spacing: 12) {
                HStack(spacing: 12) {
                    if current.phase == .waitingSubmit {
                        Button { current.cancelSubmit() } label: {
                            Label("取消提交", systemImage: "xmark").frame(maxWidth: .infinity).padding(.vertical, 6)
                        }
                        .buttonStyle(.glass)
                        .tint(.red)
                    } else {
                        Button { current.fillNow() } label: {
                            Label("填写", systemImage: "wand.and.stars").frame(maxWidth: .infinity).padding(.vertical, 6)
                        }
                        .buttonStyle(.glass)
                    }

                    Button { current.fillNow(submit: true) } label: {
                        Label("填并提交", systemImage: "paperplane.fill")
                            .fontWeight(.semibold)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                    }
                    .buttonStyle(.glassProminent)

                    Button { current.clearFields() } label: {
                        Image(systemName: "eraser").padding(.vertical, 6)
                    }
                    .buttonStyle(.glass)

                    Button { showFields = true } label: {
                        Image(systemName: "list.bullet.rectangle").padding(.vertical, 6)
                    }
                    .buttonStyle(.glass)
                }
            }
        }
        .animation(.snappy, value: current.phase)
    }

    @ViewBuilder
    private func bannerLabel(_ text: String) -> some View {
        if current.phase == .countdown, let t = current.countdownTarget {
            CountdownText(target: t, prefix: "距离开放 ", suffix: "，到点自动进入")
        } else if current.phase == .waitingSubmit, let t = current.submitAt {
            CountdownText(target: t, suffix: " 后自动提交")
        } else {
            Text(text)
        }
    }

    private var bannerText: String? {
        switch current.phase {
        case .countdown:
            return "页面倒计时中"
        case .waitingSubmit:
            return current.message
        case .captcha: return "请在页面中完成人机验证，通过后会自动继续"
        case .missingRequired, .validationError, .noSubmitButton, .failed, .submitted, .held:
            return current.message.isEmpty ? current.phase.label : current.message
        default: return nil
        }
    }
}

struct FieldsSheet: View {
    let session: FormSession

    var body: some View {
        NavigationStack {
            List {
                Section("当前名单") {
                    LabeledContent("姓名", value: session.profile.name)
                    LabeledContent("工号", value: session.profile.employeeId)
                    LabeledContent("邮箱", value: session.profile.email)
                }
                Section("页面识别结果（\(session.detections.count)）") {
                    if session.detections.isEmpty {
                        Text("未识别到姓名 / 工号 / 邮箱字段").foregroundStyle(.secondary)
                    }
                    ForEach(session.detections) { d in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(d.fieldLabel).font(.headline)
                                Spacer()
                                Text("匹配分 \(d.score)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            }
                            Text(d.labelText.isEmpty ? "（无标签）" : d.labelText)
                                .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                            if !d.currentValue.isEmpty {
                                Text("当前值：\(d.currentValue)").font(.caption.monospaced())
                            }
                        }
                    }
                }
            }
            .navigationTitle("识别字段")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("重新扫描", systemImage: "viewfinder") { session.rescan() }
                }
            }
        }
    }
}
