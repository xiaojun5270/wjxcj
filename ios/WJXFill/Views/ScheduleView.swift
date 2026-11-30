import SwiftUI

struct ScheduleView: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager
    @Binding var openSession: FormSession?
    @State private var errorText: String?

    private let leadOptions = [-1, 0, 10, 30, 60, 120]
    private let delayOptions: [Double] = [0, 0.5, 1, 2, 3, 5, 8, 10]

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    countdownCard
                    timeCard(schedule: $store.schedule)
                    targetCard(schedule: $store.schedule)
                    submitCard(schedule: $store.schedule)
                    advancedCard(schedule: $store.schedule)
                    actionBar
                }
                .padding(.horizontal)
                .padding(.bottom, 24)
            }
            .tabScrollBehavior()
            .background(AppBackground())
            .navigationTitle("定时填报")
            .alert("无法启动", isPresented: Binding(get: { errorText != nil }, set: { if !$0 { errorText = nil } })) {
                Button("好", role: .cancel) {}
            } message: {
                Text(errorText ?? "")
            }
        }
    }

    private var countdownCard: some View {
        GlassCard(tint: manager.scheduleArmed ? .orange : nil) {
            VStack(spacing: 8) {
                Text(manager.scheduleArmed ? (manager.schedulePreOpened ? "已预热，等待准点刷新" : "定时已启动") : "定时未启动")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(manager.scheduleArmed ? .orange : .secondary)
                CountdownText(target: manager.fireAt)
                    .font(.system(size: 54, weight: .bold, design: .rounded).monospacedDigit())
                    .foregroundStyle(manager.scheduleArmed ? AnyShapeStyle(LinearGradient(colors: [.orange, .pink], startPoint: .leading, endPoint: .trailing)) : AnyShapeStyle(HierarchicalShapeStyle.primary))
                HStack(spacing: 12) {
                    HStack(spacing: 4) {
                        Text("当前").foregroundStyle(.secondary)
                        ClockText().fontWeight(.medium)
                    }
                    Text("·").foregroundStyle(.tertiary)
                    HStack(spacing: 4) {
                        Text("开始填写").foregroundStyle(.secondary)
                        Text(TimeFormat.startLabel(manager.fireAt))
                            .fontWeight(.semibold)
                            .foregroundStyle(manager.scheduleArmed ? Color.orange : Color.indigo)
                    }
                }
                .font(.footnote.monospacedDigit())
                if !manager.scheduleSummary.isEmpty {
                    Label(manager.scheduleSummary, systemImage: "checkmark.circle.fill")
                        .font(.footnote)
                        .foregroundStyle(.green)
                        .padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func timeCard(schedule: Binding<ScheduleConfig>) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 12) {
                CardHeader("开放时间", symbol: "clock")
                DatePicker("开始填写时间", selection: schedule.targetAt, displayedComponents: [.date, .hourAndMinute])
                    .datePickerStyle(.compact)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        Chip(title: "13:00整") { store.schedule.targetAt = ScheduleConfig.defaultTime() }
                        Chip(title: "+10秒") { shift(10) }
                        Chip(title: "+30秒") { shift(30) }
                        Chip(title: "+1分") { shift(60) }
                        Chip(title: "+5分") { shift(300) }
                        Chip(title: "下一整分") { align(.minute) }
                        Chip(title: "下一整点") { align(.hour) }
                    }
                }
                .scrollClipDisabled()
            }
        }
        .disabled(manager.scheduleArmed)
    }

    private func targetCard(schedule: Binding<ScheduleConfig>) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 12) {
                CardHeader("问卷与名单", symbol: "person.2") {
                    Menu {
                        Button("全选") {
                            store.schedule.profileIds = store.enabledProfiles.map(\.id)
                            store.schedule.hasCustomProfiles = true
                        }
                        Button("清空") {
                            store.schedule.profileIds = []
                            store.schedule.hasCustomProfiles = true
                        }
                    } label: {
                        Text("已选 \(store.schedule.profileIds.count)").font(.subheadline.weight(.medium))
                    }
                    .buttonStyle(.glass)
                    .controlSize(.small)
                }
                URLField(text: schedule.url, showWorkspaceOption: true)

                ProfilePickerGrid(selection: Binding(
                    get: { Set(store.schedule.profileIds) },
                    set: { newValue in
                        store.schedule.profileIds = store.enabledProfiles.map(\.id).filter { newValue.contains($0) }
                        store.schedule.hasCustomProfiles = true
                    }
                ))
            }
        }
        .disabled(manager.scheduleArmed)
    }

    private func submitCard(schedule: Binding<ScheduleConfig>) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 12) {
                CardHeader("执行方式", symbol: "gearshape.2")
                Picker("模式", selection: schedule.mode) {
                    ForEach(ScheduleMode.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)

                if store.schedule.mode == .preopenThenRefresh {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("提前预开").font(.caption).foregroundStyle(.secondary)
                        ChipRow(options: leadOptions, label: { v in
                            v < 0 ? "立即" : (v == 0 ? "不预开" : (v >= 60 ? "\(v / 60)分钟" : "\(v)秒"))
                        }, selection: schedule.preOpenLeadSec)
                    }
                }

                Toggle(isOn: schedule.autoSubmit.animation(.snappy)) {
                    Label("填完自动提交", systemImage: "paperplane.fill")
                }
                if store.schedule.autoSubmit {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("提交延时").font(.caption).foregroundStyle(.secondary)
                        ChipRow(options: delayOptions, label: { $0 == 0 ? "立即" : "\($0.formatted())秒" }, selection: schedule.submitDelaySec)
                    }
                }
            }
        }
        .disabled(manager.scheduleArmed)
    }

    private func advancedCard(schedule: Binding<ScheduleConfig>) -> some View {
        GlassCard {
            DisclosureGroup {
                VStack(spacing: 12) {
                    Stepper("时间偏移 \(store.schedule.offsetMs) ms", value: schedule.offsetMs, in: -5000...5000, step: 50)
                    Stepper("会话间隔 \(store.schedule.staggerMs) ms", value: schedule.staggerMs, in: 0...5000, step: 50)
                    Stepper("随机抖动 \(store.schedule.submitJitterSec.formatted()) 秒", value: schedule.submitJitterSec, in: 0...10, step: 0.5)
                }
                .padding(.top, 10)
                .font(.subheadline)
            } label: {
                Label("高级参数", systemImage: "slider.horizontal.3").font(.headline)
            }
        }
        .disabled(manager.scheduleArmed)
    }

    private var actionBar: some View {
        VStack(spacing: 10) {
            GlassEffectContainer(spacing: 12) {
                HStack(spacing: 12) {
                    if manager.scheduleArmed {
                        Button(role: .destructive) {
                            withAnimation(.snappy) { manager.cancelSchedule() }
                        } label: {
                            Label("取消定时", systemImage: "xmark").fontWeight(.semibold).frame(maxWidth: .infinity).padding(.vertical, 6)
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.red)
                    } else {
                        Button {
                            withAnimation(.snappy) { errorText = manager.armSchedule() }
                        } label: {
                            Label("启动定时", systemImage: "alarm.fill").fontWeight(.semibold).frame(maxWidth: .infinity).padding(.vertical, 6)
                        }
                        .buttonStyle(.glassProminent)
                    }
                }
            }
            GlassEffectContainer(spacing: 12) {
                HStack(spacing: 12) {
                    Button { manager.preOpenNow() } label: {
                        Label("现在预开", systemImage: "flame").frame(maxWidth: .infinity).padding(.vertical, 4)
                    }
                    .buttonStyle(.glass)
                    Button { Task { await manager.runScheduleNow() } } label: {
                        Label("立即试跑", systemImage: "play.fill").frame(maxWidth: .infinity).padding(.vertical, 4)
                    }
                    .buttonStyle(.glass)
                }
            }
            if !manager.sessions.isEmpty {
                Button(role: .destructive) {
                    withAnimation(.snappy) { manager.closeAll() }
                } label: {
                    Label("一键关闭已打开窗口（\(manager.sessions.count) 个）", systemImage: "xmark.circle.fill")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)
                }
                .buttonStyle(.glass)
                .tint(.red)
            }
            Text("定时运行时请保持 App 在前台，系统会在后台暂停网页计时。")
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }

    private func shift(_ sec: Double) {
        let base = max(store.schedule.targetAt, Date())
        store.schedule.targetAt = base.addingTimeInterval(sec)
    }

    private func align(_ unit: Calendar.Component) {
        let cal = Calendar.current
        let now = Date()
        guard let start = cal.dateInterval(of: unit, for: now)?.start,
              let next = cal.date(byAdding: unit, value: 1, to: start) else { return }
        store.schedule.targetAt = next
    }
}
