import SwiftUI

struct WorkspaceView: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager
    @Binding var tab: AppTab
    @Binding var openSession: FormSession?

    @State private var selection: Set<String> = []
    @State private var autoSubmit = false
    @State private var delaySec: Double = 0.5
    @State private var launchExpanded = false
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
            .tabScrollBehavior()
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
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center, spacing: 14) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("当前时间")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        ClockText()
                            .font(.system(.title2, design: .rounded).weight(.bold).monospacedDigit())
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }

                    Rectangle()
                        .fill(Color.primary.opacity(0.12))
                        .frame(width: 1, height: 34)

                    Button {
                        tab = .schedule
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 4) {
                                Image(systemName: manager.scheduleArmed ? "alarm.waves.left.and.right.fill" : "alarm")
                                    .font(.caption2)
                                    .foregroundStyle(manager.scheduleArmed ? Color.orange : Color.indigo)
                                Text("开始填写")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Text(manager.scheduleArmed ? "已启动" : "未启动")
                                    .font(.caption2.weight(.medium))
                                    .foregroundStyle(manager.scheduleArmed ? Color.orange : Color.secondary)
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 1)
                                    .background((manager.scheduleArmed ? Color.orange : Color.secondary).opacity(0.14), in: Capsule())
                            }
                            Text(TimeFormat.startLabel(manager.fireAt))
                                .font(.system(.title2, design: .rounded).weight(.bold).monospacedDigit())
                                .foregroundStyle(manager.scheduleArmed ? Color.orange : Color.indigo)
                                .lineLimit(1)
                                .minimumScaleFactor(0.75)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }

                Group {
                    if manager.scheduleArmed {
                        CountdownText(target: manager.fireAt,
                                      prefix: manager.schedulePreOpened ? "已预热 · 距离开始 " : "距离开始 ")
                            .foregroundStyle(.orange)
                    } else {
                        Text("\(store.enabledProfiles.count) 个启用名单 · \(manager.freeProfiles.count) 个空闲")
                            .foregroundStyle(.secondary)
                    }
                }
                .font(.footnote)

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
                    Button("管理", systemImage: "list.bullet") { showURLPicker = true }
                        .buttonStyle(.glass)
                        .controlSize(.small)
                }
                URLField(text: url)
            }
        }
    }

    private var launchCard: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: launchExpanded ? 14 : 0) {
                HStack(spacing: 8) {
                    Button {
                        withAnimation(.snappy(duration: 0.28)) { launchExpanded.toggle() }
                    } label: {
                        HStack(spacing: 10) {
                            VStack(alignment: .leading, spacing: 2) {
                                Label("多开填报", systemImage: "rectangle.stack.badge.plus")
                                    .font(.headline)
                                    .foregroundStyle(.primary)
                                if !launchExpanded {
                                    Text(collapsedLaunchSummary)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            Spacer(minLength: 4)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)

                    if launchExpanded {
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

                    Button {
                        withAnimation(.snappy(duration: 0.28)) { launchExpanded.toggle() }
                    } label: {
                        HStack(spacing: 4) {
                            if !launchExpanded {
                                Text("展开").font(.caption.weight(.medium))
                            }
                            Image(systemName: "chevron.down")
                                .font(.caption.weight(.semibold))
                                .rotationEffect(.degrees(launchExpanded ? 180 : 0))
                        }
                        .padding(.horizontal, launchExpanded ? 8 : 10)
                        .padding(.vertical, 6)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.interactive(), in: Capsule())
                }

                if launchExpanded {
                    VStack(alignment: .leading, spacing: 14) {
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
                                                             delaySec: delaySec, staggerMs: 180)
                                launching = false
                                if n > 0 {
                                    selection.removeAll()
                                    withAnimation(.snappy(duration: 0.28)) { launchExpanded = false }
                                }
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
                    .transition(.opacity.combined(with: .move(edge: .top)))
                }
            }
        }
        .onAppear {
            if selection.isEmpty && manager.sessions.isEmpty {
                selection = Set(store.enabledProfiles.prefix(3).map(\.id))
            }
        }
    }

    private var collapsedLaunchSummary: String {
        let mode = autoSubmit
            ? (delaySec == 0 ? "自动立即提交" : "自动提交(\(delaySec.formatted())秒)")
            : "仅自动填写"
        return "已选 \(selection.count) 人 · \(mode)"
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
                    Text("展开「多开填报」选择名单后点击「一键多开」，每个名单会在独立会话中打开问卷并自动识别填写。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
            }
        } else {
            LazyVStack(spacing: 12) {
                ForEach(manager.sessions) { s in
                    Button { openSession = s } label: { SessionRow(session: s) }
                        .buttonStyle(PressableStyle())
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

struct SessionRow: View {
    let session: FormSession

    var body: some View {
        HStack(spacing: 12) {
            Avatar(text: session.profile.initial, tint: session.phase.tint)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(session.profile.name).font(.headline)
                    Text(session.profile.employeeId).font(.caption.monospaced()).foregroundStyle(.secondary)
                }
                detail
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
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
        .cardSurface(tint: session.phase.needsAttention ? .red : nil, radius: 22)
    }

    @ViewBuilder
    private var detail: some View {
        if session.phase == .countdown, let t = session.countdownTarget {
            CountdownText(target: t, prefix: "距离开放 ")
        } else if session.phase == .waitingSubmit, let t = session.submitAt {
            CountdownText(target: t, suffix: " 后提交")
        } else if !session.message.isEmpty {
            Text(session.message)
        } else {
            Text(session.title.isEmpty ? session.launchURL.host() ?? "" : session.title)
        }
    }
}

struct URLPickerSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Binding var url: String
    @State private var newName = ""
    @State private var newURL = ""

    var body: some View {
        NavigationStack {
            List {
                Section("常用问卷") {
                    ForEach(store.savedURLs) { item in
                        Button {
                            url = item.url
                            dismiss()
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.name).foregroundStyle(.primary)
                                    Text(item.url).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1)
                                }
                                Spacer()
                                if item.url == url.normalizedURL {
                                    Image(systemName: "checkmark").foregroundStyle(.indigo)
                                }
                            }
                        }
                    }
                    .onDelete { store.savedURLs.remove(atOffsets: $0) }
                }
                Section("添加常用问卷") {
                    TextField("名称，例如：年会报名", text: $newName)
                        .submitLabel(.next)
                    TextField("https://v.wjx.cn/vm/xxxx.aspx", text: $newURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .font(.callout.monospaced())
                        .submitLabel(.done)
                    Button("添加到下拉列表", systemImage: "plus") {
                        let target = newURL.normalizedURL
                        guard !target.isEmpty else { return }
                        let name = newName.trimmingCharacters(in: .whitespaces)
                        store.savedURLs.append(SavedURL(name: name.isEmpty ? (URL(string: target)?.host() ?? "问卷") : name,
                                                        url: target))
                        newName = ""
                        newURL = ""
                    }
                    .disabled(newURL.normalizedURL.isEmpty)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("管理常用问卷")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { newURL = url }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成", systemImage: "checkmark") { dismiss() }
                }
            }
        }
    }
}
