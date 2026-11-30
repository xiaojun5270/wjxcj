import SwiftUI

struct ProfilesView: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager
    @State private var editing: Profile?
    @State private var showImport = false
    @State private var search = ""
    @State private var confirmReset = false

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
                Section {
                    ForEach(filtered) { p in
                        ProfileRow(profile: p, bound: manager.isBound(p.id))
                            .contentShape(.rect)
                            .onTapGesture { editing = p }
                            .swipeActions(edge: .trailing) {
                                Button("删除", systemImage: "trash", role: .destructive) {
                                    store.profiles.removeAll { $0.id == p.id }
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
            .scrollContentBackground(.hidden)
            .background(AppBackground())
            .searchable(text: $search, prompt: "搜索姓名 / 工号 / 邮箱")
            .navigationTitle("名单")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Button("批量导入", systemImage: "square.and.arrow.down") { showImport = true }
                        ShareLink(item: store.exportCSV(), preview: SharePreview("名单.csv")) {
                            Label("导出 CSV", systemImage: "square.and.arrow.up")
                        }
                        Divider()
                        Button("恢复默认名单", systemImage: "arrow.counterclockwise", role: .destructive) { confirmReset = true }
                    } label: {
                        Image(systemName: "tray.and.arrow.down")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("新增", systemImage: "plus") {
                        editing = Profile(name: "", employeeId: "", email: "")
                    }
                }
            }
            .confirmationDialog("恢复为内置 13 人名单？当前名单会被替换。", isPresented: $confirmReset, titleVisibility: .visible) {
                Button("恢复默认", role: .destructive) { store.resetProfiles() }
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
        .glassEffect(.regular.interactive(), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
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
                Section("其他") {
                    TextField("备注（可选）", text: $profile.label)
                    Toggle("启用", isOn: $profile.enabled)
                }
            }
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
                    .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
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
