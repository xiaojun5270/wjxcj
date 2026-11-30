import SwiftUI

struct WorkspaceView: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager
    @Binding var openSession: FormSession?

    @State private var selection: Set<String> = []
    @State private var autoSubmit = false
    @State private var delaySec: Double = 0.5
    @State private var showURLPicker = false
    @State private var launching = false
    @State private var confirmCloseAll = false

    private let delays: [Double] = [0, 0.5, 2, 3, 5, 8]

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    overviewCard
                    targetCard(url: $store.targetURL)
                    launchCard
                    sessionsSection
                }
                .padding(.horizontal)
                .padding(.bottom, 24)
            }
            .background(AppBackground())
            .navigationTitle("表单助手")
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Menu {
                        Button("全部重新填写", systemImage: "wand.and.stars") { manager.refillAll() }
                        Button("全部刷新", systemImage: "arrow.clockwise") { manager.reloadAll() }
                        Button("全部立即提交", systemImage: "paperplane") { manager.submitAll() }
                        Divider()
                        Button("关闭全部会话", systemImage: "xmark.circle", role: .destructive) { confirmCloseAll = true }
                    } label: {
                        Image(systemName: "ellipsis")
                    }
                    .disabled(manager.sessions.isEmpty)
                }
            }
            .confirmationDialog("关闭全部 \(manager.sessions.count) 个会话？", isPresented: $confirmCloseAll, titleVisibility: .visible) {
                Button("关闭全部", role: .destructive) { withAnimation { manager.closeAll() } }
            }
            .sheet(isPresented: $showURLPicker) {
                URLPickerSheet(url: $store.targetURL)
                    .presentationDetents([.medium, .large])
            }
        }
    }

    private var overviewCard: some View {
        let s = manager.summary
        return GlassCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(manager.now.formatted(date: .omitted, time: .standard))
                            .font(.system(.title2, design: .rounded).weight(.semibold).monospacedDigit())
                        Text(manager.scheduleArmed
                             ? "定时 \(manager.fireAt.formatted(date: .omitted, time: .standard)) · 剩余 \(formatDuration(manager.fireAt.timeIntervalSince(manager.now)))"
                             : "\(store.enabledProfiles.count) 个启用名单 · \(manager.freeProfiles.count) 个空闲")
                            .font(.footnote)
                            .foregroundStyle(manager.scheduleArmed ? Color.orange : Color.secondary)
                            .monospacedDigit()
                    }
                    Spacer()
                    Image(systemName: manager.scheduleArmed ? "alarm.waves.left.and.right.fill" : "sparkles")
                        .font(.title2)
                        .foregroundStyle(manager.scheduleArmed ? .orange : .indigo)
                        .symbolEffect(.pulse, isActive: manager.scheduleArmed)
                }
                HStack {
                    StatTile(value: s.total, title: "会话", tint: .indigo)
                    StatTile(value: s.waiting, title: "等待", tint: .orange)
                    StatTile(value: s.submitted, title: "已提交", tint: .green)
                    StatTile(value: s.attention, title: "需处理", tint: .red)
                }
                .animation(.snappy, value: s.total + s.submitted + s.attention + s.waiting)
            }
        }
    }

    private func targetCard(url: Binding<String>) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 12) {
                CardHeader("目标问卷", symbol: "link") {
                    Button("常用", systemImage: "list.bullet") { showURLPicker = true }
                        .buttonStyle(.glass)
                        .controlSize(.small)
                }
                TextField("https://v.wjx.cn/vm/xxxx.aspx", text: url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .font(.callout.monospaced())
                    .padding(12)
                    .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            }
        }
    }

    private var launchCard: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 14) {
                CardHeader("多开填报", symbol: "rectangle.stack.badge.plus") {
                    Menu {
                        Button("选择空闲") { selection = Set(manager.freeProfiles.map(\.id)) }
                        Button("全选") { selection = Set(store.enabledProfiles.map(\.id)) }
                        Button("清空") { selection.removeAll() }
                    } label: {
                        Text("已选 \(selection.count)").font(.subheadline.weight(.medium))
                    }
                    .buttonStyle(.glass)
                    .controlSize(.small)
                }

                ProfilePickerGrid(selection: $selection)

                Toggle(isOn: $autoSubmit.animation(.snappy)) {
                    Label("填完自动提交", systemImage: "paperplane.fill")
                }
                if autoSubmit {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("提交延时").font(.caption).foregroundStyle(.secondary)
                        ChipRow(options: delays, label: { $0 == 0 ? "立即" : "\($0.formatted())秒" }, selection: $delaySec)
                    }
                    .transition(.opacity.combined(with: .move(edge: .top)))
                }

                Button {
                    launching = true
                    Task {
                        let ids = store.enabledProfiles.map(\.id).filter { selection.contains($0) }
                        let n = await manager.launch(profileIds: ids, url: store.targetURL, autoSubmit: autoSubmit,
                                                     delaySec: delaySec, staggerMs: 120)
                        launching = false
                        if n > 0 { selection.removeAll() }
                    }
                } label: {
                    HStack {
                        if launching { ProgressView().tint(.white) } else { Image(systemName: "bolt.fill") }
                        Text("一键多开（\(selection.count) 个）").fontWeight(.semibold)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.glassProminent)
                .disabled(selection.isEmpty || launching)
            }
        }
        .onAppear {
            if selection.isEmpty && manager.sessions.isEmpty {
                selection = Set(store.enabledProfiles.prefix(3).map(\.id))
            }
        }
    }

    @ViewBuilder
    private var sessionsSection: some View {
        HStack {
            Text("会话").font(.title3.weight(.semibold))
            Spacer()
            if !manager.sessions.isEmpty {
                Text("\(manager.sessions.count) 个").foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 4)
        .padding(.top, 4)

        if manager.sessions.isEmpty {
            GlassCard {
                VStack(spacing: 10) {
                    Image(systemName: "rectangle.on.rectangle.slash")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text("还没有打开的会话").font(.headline)
                    Text("选择名单后点击「一键多开」，每个名单会在独立会话中打开问卷并自动识别填写。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
            }
        } else {
            GlassEffectContainer(spacing: 12) {
                LazyVStack(spacing: 12) {
                    ForEach(manager.sessions) { s in
                        SessionRow(session: s)
                            .onTapGesture { openSession = s }
                            .contextMenu {
                                Button("重新填写", systemImage: "wand.and.stars") { s.fillNow() }
                                Button("立即提交", systemImage: "paperplane") { s.submitNow() }
                                Button("刷新", systemImage: "arrow.clockwise") { s.reload() }
                                Button("关闭", systemImage: "xmark", role: .destructive) {
                                    withAnimation { manager.close(s) }
                                }
                            }
                    }
                }
            }
        }
    }
}

struct SessionRow: View {
    @Environment(SessionManager.self) private var manager
    let session: FormSession

    var body: some View {
        HStack(spacing: 12) {
            Avatar(text: session.profile.initial, tint: session.phase.tint)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(session.profile.name).font(.headline)
                    Text(session.profile.employeeId).font(.caption.monospaced()).foregroundStyle(.secondary)
                }
                Text(detailText)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .monospacedDigit()
            }
            Spacer(minLength: 4)
            StatusBadge(phase: session.phase)
        }
        .padding(14)
        .overlay(alignment: .bottom) {
            if session.isLoading {
                ProgressView(value: session.progress)
                    .progressViewStyle(.linear)
                    .tint(.indigo)
                    .padding(.horizontal, 20)
                    .padding(.bottom, 4)
            }
        }
        .contentShape(.rect)
        .glassEffect(session.phase.needsAttention ? Glass.regular.tint(.red.opacity(0.15)).interactive() : Glass.regular.interactive(),
                     in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private var detailText: String {
        switch session.phase {
        case .countdown:
            if let t = session.countdownTarget { return "距离开放 \(formatDuration(t.timeIntervalSince(manager.now)))" }
            return session.message
        case .waitingSubmit:
            if let t = session.submitAt { return "\(formatDuration(t.timeIntervalSince(manager.now))) 后提交" }
            return session.message
        default:
            if !session.message.isEmpty { return session.message }
            return session.title.isEmpty ? session.launchURL.host() ?? "" : session.title
        }
    }
}

struct URLPickerSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Binding var url: String
    @State private var newName = ""

    var body: some View {
        NavigationStack {
            List {
                Section("常用问卷") {
                    ForEach(store.savedURLs) { item in
                        Button {
                            url = item.url
                            dismiss()
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.name).foregroundStyle(.primary)
                                Text(item.url).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1)
                            }
                        }
                    }
                    .onDelete { store.savedURLs.remove(atOffsets: $0) }
                }
                Section("保存当前网址") {
                    TextField("名称，例如：年会报名", text: $newName)
                    Button("保存", systemImage: "plus") {
                        let name = newName.trimmingCharacters(in: .whitespaces)
                        store.savedURLs.append(SavedURL(name: name.isEmpty ? (URL(string: url.normalizedURL)?.host() ?? "问卷") : name,
                                                        url: url.normalizedURL))
                        newName = ""
                    }
                    .disabled(url.normalizedURL.isEmpty)
                }
            }
            .navigationTitle("选择问卷")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成", systemImage: "checkmark") { dismiss() }
                }
            }
        }
    }
}
