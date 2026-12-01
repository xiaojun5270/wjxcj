import SwiftUI

/// Static mesh gradient: same look as the old blurred blobs, but drawn in one GPU pass with no blur filters.
struct AppBackground: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let dark = scheme == .dark
        let base = dark ? Color(red: 0.05, green: 0.05, blue: 0.10) : Color(red: 0.95, green: 0.95, blue: 0.99)
        let indigo = dark ? Color(red: 0.20, green: 0.18, blue: 0.45) : Color(red: 0.80, green: 0.80, blue: 0.98)
        let cyan = dark ? Color(red: 0.08, green: 0.22, blue: 0.30) : Color(red: 0.80, green: 0.93, blue: 0.98)
        let purple = dark ? Color(red: 0.22, green: 0.10, blue: 0.32) : Color(red: 0.91, green: 0.85, blue: 0.98)
        MeshGradient(
            width: 3, height: 3,
            points: [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]],
            colors: [indigo, indigo, base, base, cyan, cyan, purple, base, base]
        )
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}

/// Content surface. Liquid Glass is reserved for controls (buttons, chips, bars) as Apple recommends;
/// cards use a flat translucent fill, which avoids glass-on-glass and keeps scrolling smooth.
struct CardSurface: ViewModifier {
    var tint: Color?
    var radius: CGFloat = 26

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        content
            .background {
                shape.fill(.background.opacity(0.62))
                    .overlay { if let tint { shape.fill(tint.opacity(0.10)) } }
                    .overlay { shape.strokeBorder(.white.opacity(0.35), lineWidth: 0.5) }
                    .shadow(color: .black.opacity(0.05), radius: 8, y: 3)
            }
    }
}

extension View {
    func cardSurface(tint: Color? = nil, radius: CGFloat = 26) -> some View {
        modifier(CardSurface(tint: tint, radius: radius))
    }
}

/// Re-renders only itself once per second.
struct ClockText: View {
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            Text(TimeFormat.clock(ctx.date))
        }
    }
}

/// Re-renders only itself, at 10 fps, and only while it is on screen.
struct CountdownText: View {
    let target: Date
    var prefix = ""
    var suffix = ""

    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.1)) { ctx in
            Text(prefix + formatDuration(target.timeIntervalSince(ctx.date)) + suffix)
                .monospacedDigit()
        }
    }
}

struct GlassCard<Content: View>: View {
    var tint: Color?
    var padding: CGFloat
    let content: Content

    init(tint: Color? = nil, padding: CGFloat = 16, @ViewBuilder content: () -> Content) {
        self.tint = tint
        self.padding = padding
        self.content = content()
    }

    var body: some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .cardSurface(tint: tint)
    }
}

struct CardHeader<Trailing: View>: View {
    let title: String
    let symbol: String
    let trailing: Trailing

    init(_ title: String, symbol: String, @ViewBuilder trailing: () -> Trailing) {
        self.title = title
        self.symbol = symbol
        self.trailing = trailing()
    }

    var body: some View {
        HStack {
            Label(title, systemImage: symbol)
                .font(.headline)
            Spacer()
            trailing
        }
    }
}

extension CardHeader where Trailing == EmptyView {
    init(_ title: String, symbol: String) {
        self.init(title, symbol: symbol) { EmptyView() }
    }
}

struct Chip: View {
    let title: String
    var selected = false
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(selected ? .semibold : .regular))
                .foregroundStyle(selected ? Color.white : Color.primary)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
        }
        .buttonStyle(PressableStyle())
        .background(selected ? AnyShapeStyle(Color.indigo.gradient) : AnyShapeStyle(Color.primary.opacity(0.07)), in: Capsule())
    }
}

struct ChipRow<T: Hashable>: View {
    let options: [T]
    let label: (T) -> String
    @Binding var selection: T

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(options, id: \.self) { opt in
                    Chip(title: label(opt), selected: opt == selection) {
                        withAnimation(.snappy) { selection = opt }
                    }
                }
            }
            .padding(.vertical, 2)
        }
        .scrollClipDisabled()
    }
}

struct StatusBadge: View {
    let phase: SessionPhase

    var body: some View {
        Label(phase.label, systemImage: phase.symbol)
            .font(.caption.weight(.semibold))
            .foregroundStyle(phase.tint)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(phase.tint.opacity(0.14), in: Capsule())
    }
}

struct Avatar: View {
    let text: String
    var size: CGFloat = 40
    var tint: Color = .indigo

    var body: some View {
        Text(text)
            .font(.system(size: size * 0.42, weight: .bold, design: .rounded))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(
                LinearGradient(colors: [tint, tint.opacity(0.65)], startPoint: .topLeading, endPoint: .bottomTrailing),
                in: Circle()
            )
    }
}

struct StatTile: View {
    let value: Int
    let title: String
    let tint: Color

    var body: some View {
        VStack(spacing: 2) {
            Text("\(value)")
                .font(.system(.title, design: .rounded).weight(.bold))
                .foregroundStyle(tint)
                .contentTransition(.numericText())
            Text(title).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}

/// Selectable grid of profiles, used by both the workspace and the schedule screen.
struct ProfilePickerGrid: View {
    @Environment(AppStore.self) private var store
    @Environment(SessionManager.self) private var manager
    @Binding var selection: Set<String>

    var body: some View {
        if store.enabledProfiles.isEmpty {
            Text("暂无启用的名单，请先在「名单」页面手动添加")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 4)
        } else {
            let columns = [GridItem(.adaptive(minimum: 96), spacing: 8)]
            LazyVGrid(columns: columns, spacing: 8) {
                ForEach(store.enabledProfiles) { p in
                    let on = selection.contains(p.id)
                    let bound = manager.isBound(p.id)
                    Button {
                        withAnimation(.snappy) {
                            if on { selection.remove(p.id) } else { selection.insert(p.id) }
                        }
                    } label: {
                        VStack(spacing: 2) {
                            HStack(spacing: 4) {
                                Text(p.name).font(.subheadline.weight(.semibold))
                                if bound {
                                    Circle().fill(.green).frame(width: 6, height: 6)
                                }
                            }
                            Text(p.employeeId).font(.caption2.monospaced()).opacity(0.75)
                        }
                        .foregroundStyle(on ? Color.white : Color.primary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                    }
                    .buttonStyle(PressableStyle())
                    .background(on ? AnyShapeStyle(Color.indigo.gradient) : AnyShapeStyle(Color.primary.opacity(0.06)),
                                in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
            }
        }
    }
}

struct PressableStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .animation(.snappy(duration: 0.15), value: configuration.isPressed)
    }
}

func formatDuration(_ interval: TimeInterval) -> String {
    let t = max(0, interval)
    let total = Int(t)
    let h = total / 3600, m = (total % 3600) / 60, s = total % 60
    let tenth = Int((t - Double(total)) * 10)
    if h > 0 { return String(format: "%d:%02d:%02d", h, m, s) }
    return String(format: "%02d:%02d.%d", m, s, tenth)
}
