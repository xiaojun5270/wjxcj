import SwiftUI

struct ProfilesView: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager
    @State private var editing: Profile?
    @State private var showImport = false
    @State private var search = ""
    @State private var confirmClear = false

    private var filtered: [Profile] {
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        if q.isEmpty { return store.profiles }
        return store.profiles.filter {
            [$0.name, $0.employeeId, $0.email, $0.label].contains { $0.lowercased().contains(q) }
        }
    }

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            List {
                if store.profiles.isEmpty {
                    Section {
                        GlassCard {
                            VStack(spacing: 10) {
                                Image(systemName: "person.badge.plus")
                                    .font(.largeTitle)
                                    .foregroundStyle(.secondary)
                                Text("暂无名单").font(.headline)
                                Text("点击右上角「+」手动添加名单，或从左上角菜单批量导入。备注名将自动生成，也可随时修改。")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.center)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                        }
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                    }
                } else {
                    Section {
                        ForEach(filtered) { p in
                            ProfileRow(profile: p, bound: manager.isBound(p.id))
                                .contentShape(.rect)
                                .onTapGesture { editing = p }
                                .swipeActions(edge: .trailing) {
                                    Button("删除", systemImage: "trash", role: .destructive) {
                                        store.removeProfile(id: p.id)
                                    }
                                }
                                .swipeActions(edge: .leading) {
                                    Button(p.enabled ? "停用" : "启用", systemImage: p.enabled ? "pause" : "play") {
                                        var c = p
                                        c.enabled.toggle()
                                        store.upsert(c)
                                    }
                                    .tint(p.enabled ? .gray : .green)
                                }
                                .listRowBackground(Color.clear)
                        }
                        .onMove { from, to in
                            if search.isEmpty { store.profiles.move(fromOffsets: from, toOffset: to) }
                        }
                    } footer: {
                        Text("共 \(store.profiles.count) 人，启用 \(store.enabledProfiles.count) 人。左滑删除，右滑启用/停用。")
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .tabScrollBehavior()
            .background(AppBackground())
            .searchable(text: $search, prompt: "搜索姓名 / 工号 / 邮箱 / 备注")
            .navigationTitle("名单")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Button("批量导入", systemImage: "square.and.arrow.down") { showImport = true }
                        ShareLink(item: store.exportCSV(), preview: SharePreview("名单.csv")) {
                            Label("导出 CSV", systemImage: "square.and.arrow.up")
                        }
                        .disabled(store.profiles.isEmpty)
                        Divider()
                        Button("一键清除全部名单", systemImage: "trash", role: .destructive) { confirmClear = true }
                            .disabled(store.profiles.isEmpty)
                    } label: {
                        Image(systemName: "tray.and.arrow.down")
                    }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button("一键清除", systemImage: "trash", role: .destructive) {
                        confirmClear = true
                    }
                    .disabled(store.profiles.isEmpty)

                    Button("新增", systemImage: "plus") {
                        editing = Profile(label: store.nextDefaultLabel(), name: "", employeeId: "", email: "")
                    }
                }
            }
            .confirmationDialog("确定一键清除全部 \(store.profiles.count) 个名单？清除后可手动新增或批量导入。", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("一键清除", role: .destructive) {
                    withAnimation(.snappy) { store.clearProfiles() }
                }
            }
            .sheet(item: $editing) { p in
                ProfileEditor(profile: p, isNew: store.profile(p.id) == nil)
                    .presentationDetents([.medium, .large])
            }
            .sheet(isPresented: $showImport) {
                ImportSheet()
                    .presentationDetents([.large])
            }
        }
    }
}

struct ProfileRow: View {
    let profile: Profile
    let bound: Bool

    var body: some View {
        HStack(spacing: 12) {
            Avatar(text: profile.initial, size: 38, tint: profile.enabled ? .indigo : .gray)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(profile.name).font(.headline)
                    if !profile.label.isEmpty {
                        Text(profile.label).font(.caption2).foregroundStyle(.secondary)
                    }
                }
                Text("\(profile.employeeId) · \(profile.email)")
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer()
            if bound {
                Image(systemName: "link.circle.fill").foregroundStyle(.green)
            }
            if !profile.enabled {
                Text("停用").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(12)
        .cardSurface(radius: 20)
        .opacity(profile.enabled ? 1 : 0.6)
    }
}

struct ProfileEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State var profile: Profile
    let isNew: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section("基本信息") {
                    TextField("姓名", text: $profile.name)
                    TextField("工号", text: $profile.employeeId)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                    TextField("邮箱", text: $profile.email)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                Section {
                    TextField("备注（自动生成，可手动修改）", text: $profile.label)
                    Toggle("启用", isOn: $profile.enabled)
                } header: {
                    Text("备注与状态")
                } footer: {
                    Text("备注名已自动生成，可直接修改；不修改或留空保存将按默认备注保存。")
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(isNew ? "新增名单" : "编辑名单")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消", systemImage: "xmark") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存", systemImage: "checkmark") {
                        store.upsert(profile)
                        dismiss()
                    }
                    .disabled(profile.name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

struct ImportSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var result: String?

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                Text("每行一人：姓名, 工号, 邮箱, 备注。支持逗号、制表符、分号或空格分隔，也支持 JSON 数组。可直接从 Excel 复制粘贴。")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                TextEditor(text: $text)
                    .font(.callout.monospaced())
                    .scrollContentBackground(.hidden)
                    .padding(10)
                    .cardSurface(radius: 18)
                    .overlay(alignment: .topLeading) {
                        if text.isEmpty {
                            Text("张三,E20001,zhangsan@company.com\n李四\tE20002\tlisi@company.com")
                                .font(.callout.monospaced())
                                .foregroundStyle(.tertiary)
                                .padding(16)
                                .allowsHitTesting(false)
                        }
                    }
                if let result {
                    Label(result, systemImage: "info.circle").font(.footnote)
                }
                HStack {
                    Button("粘贴剪贴板", systemImage: "doc.on.clipboard") {
                        text = UIPasteboard.general.string ?? text
                    }
                    .buttonStyle(.glass)
                    Spacer()
                    Button("导入", systemImage: "square.and.arrow.down") {
                        let n = store.importProfiles(from: text)
                        if n > 0 { dismiss() } else { result = "未解析出有效记录，请检查格式" }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .padding()
            .background(AppBackground())
            .navigationTitle("批量导入")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭", systemImage: "xmark") { dismiss() }
                }
            }
        }
    }
}
