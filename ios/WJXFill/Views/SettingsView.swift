import SwiftUI

struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            Form {
                Section {
                    Toggle("页面加载后自动填写", isOn: $store.settings.autoFillOnLoad)
                    Toggle("监听动态加载的题目", isOn: $store.settings.observeDynamicDom)
                    Toggle("自动点击封面「开始作答」", isOn: $store.settings.autoClickCoverStart)
                    Toggle("覆盖已有内容", isOn: $store.settings.overwriteFilledFields)
                    Toggle("填写后触发失焦校验", isOn: $store.settings.triggerBlurValidation)
                    Stepper("填写延时 \(store.settings.fillDelayMs) ms", value: $store.settings.fillDelayMs, in: 0...3000, step: 20)
                } header: {
                    Label("智能填写", systemImage: "wand.and.stars")
                }

                Section {
                    Toggle("倒计时结束自动进入", isOn: $store.settings.autoEnterCountdown)
                    Stepper("进入缓冲 \(store.settings.countdownBufferMs) ms", value: $store.settings.countdownBufferMs, in: 0...3000, step: 50)
                } header: {
                    Label("倒计时", systemImage: "timer")
                }

                Section {
                    Toggle("提交前检查必填项", isOn: $store.settings.requireAllRequiredFilled)
                    Toggle("自动勾选隐私协议", isOn: $store.settings.autoCheckPrivacyBox)
                    Toggle("模拟真人点击", isOn: $store.settings.simulateHumanClick)
                    Stepper("默认提交延时 \(store.settings.autoSubmitDelayMs) ms", value: $store.settings.autoSubmitDelayMs, in: 0...20000, step: 50)
                    Stepper("随机抖动 \(store.settings.autoSubmitJitterMs) ms", value: $store.settings.autoSubmitJitterMs, in: 0...10000, step: 50)
                } header: {
                    Label("提交", systemImage: "paperplane")
                } footer: {
                    Text("遇到人机验证时会暂停并提醒，需要你手动完成。")
                }

                Section {
                    Picker("渠道来源", selection: $store.settings.sourceChannel) {
                        ForEach(SourceChannel.allCases) { Text($0.title).tag($0) }
                    }
                    Toggle("定时期间保持屏幕常亮", isOn: $store.settings.keepScreenAwake)
                } header: {
                    Label("运行", systemImage: "iphone")
                } footer: {
                    Text("选择「微信」时会模拟微信内置浏览器打开问卷（后台来源渠道显示为微信），切换后对新打开的窗口生效。")
                }

                Section {
                    NavigationLink {
                        KeywordsEditor()
                    } label: {
                        Label("识别关键词", systemImage: "text.magnifyingglass")
                    }
                    NavigationLink {
                        LogsView()
                    } label: {
                        HStack {
                            Label("运行日志", systemImage: "doc.text.magnifyingglass")
                            Spacer()
                            Text("\(manager.logs.count)").foregroundStyle(.secondary)
                        }
                    }
                    NavigationLink {
                        SavedURLsView()
                    } label: {
                        Label("常用问卷", systemImage: "link")
                    }
                } header: {
                    Label("高级", systemImage: "slider.horizontal.3")
                }

                Section {
                    Button("恢复默认设置", role: .destructive) { store.settings = AppSettings() }
                } footer: {
                    Text("版本 \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")")
                }
            }
            .scrollContentBackground(.hidden)
            .tabScrollBehavior()
            .background(AppBackground())
            .navigationTitle("设置")
        }
    }
}

struct KeywordsEditor: View {
    @Environment(AppStore.self) private var store
    @State private var name = ""
    @State private var emp = ""
    @State private var email = ""
    @State private var loaded = false

    var body: some View {
        Form {
            Section("姓名") { editor($name) }
            Section("工号") { editor($emp) }
            Section("邮箱") { editor($email) }
            Section {
                Button("恢复默认关键词") {
                    load(Keywords.defaults)
                    save()
                }
            } footer: {
                Text("用逗号或换行分隔。页面字段的标题、占位符、name/id 中包含这些词时会被识别。")
            }
        }
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(AppBackground())
        .navigationTitle("识别关键词")
        .onAppear {
            load(store.settings.customKeywords)
            loaded = true
        }
        .onChange(of: name) { _, _ in if loaded { save() } }
        .onChange(of: emp) { _, _ in if loaded { save() } }
        .onChange(of: email) { _, _ in if loaded { save() } }
        .onDisappear { save() }
    }

    private func editor(_ text: Binding<String>) -> some View {
        TextEditor(text: text)
            .font(.callout)
            .frame(minHeight: 90)
    }

    private func load(_ k: Keywords) {
        name = k.name.joined(separator: ", ")
        emp = k.employeeId.joined(separator: ", ")
        email = k.email.joined(separator: ", ")
    }

    private func split(_ s: String) -> [String] {
        s.components(separatedBy: CharacterSet(charactersIn: ",，\n"))
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }

    private func save() {
        store.settings.customKeywords = Keywords(name: split(name), employeeId: split(emp), email: split(email))
    }
}

struct LogsView: View {
    @Environment(SessionManager.self) private var manager

    var body: some View {
        List {
            ForEach(manager.logs.reversed()) { log in
                VStack(alignment: .leading, spacing: 3) {
                    HStack {
                        Text(log.source).font(.caption.weight(.semibold))
                        Spacer()
                        Text(log.date.formatted(.dateTime.hour().minute().second().secondFraction(.fractional(3))))
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                    Text(log.message)
                        .font(.footnote)
                        .foregroundStyle(log.level == .info ? Color.primary : (log.level == .warn ? .orange : .red))
                }
            }
        }
        .overlay {
            if manager.logs.isEmpty {
                ContentUnavailableView("暂无日志", systemImage: "doc.text")
            }
        }
        .navigationTitle("运行日志")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("复制", systemImage: "doc.on.doc") {
                    UIPasteboard.general.string = manager.logs.map {
                        "[\($0.date.formatted(date: .omitted, time: .standard))] [\($0.source)] \($0.message)"
                    }.joined(separator: "\n")
                }
                Button("清空", systemImage: "trash") { manager.logs.removeAll() }
            }
        }
    }
}

struct SavedURLsView: View {
    @Environment(AppStore.self) private var store
    @State private var name = ""
    @State private var url = ""

    var body: some View {
        @Bindable var store = store
        List {
            Section {
                ForEach($store.savedURLs) { $item in
                    VStack(alignment: .leading) {
                        TextField("名称", text: $item.name).font(.headline)
                        TextField("网址", text: $item.url)
                            .font(.caption.monospaced())
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                }
                .onDelete { store.savedURLs.remove(atOffsets: $0) }
            }
            Section("添加") {
                TextField("名称", text: $name)
                TextField("https://", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                Button("添加", systemImage: "plus") {
                    store.savedURLs.append(SavedURL(name: name.isEmpty ? "问卷" : name, url: url.normalizedURL))
                    name = ""
                    url = ""
                }
                .disabled(url.normalizedURL.isEmpty)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("常用问卷")
    }
}
