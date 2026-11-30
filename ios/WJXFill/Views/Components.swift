import SwiftUI

struct AppBackground: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ZStack {
            (scheme == .dark ? Color(red: 0.05, green: 0.05, blue: 0.10) : Color(red: 0.95, green: 0.95, blue: 0.99))
            Circle()
                .fill(Color.indigo.opacity(scheme == .dark ? 0.45 : 0.30))
                .frame(width: 420).blur(radius: 110).offset(x: -150, y: -320)
            Circle()
                .fill(Color.cyan.opacity(scheme == .dark ? 0.30 : 0.25))
                .frame(width: 360).blur(radius: 110).offset(x: 170, y: -60)
            Circle()
                .fill(Color.purple.opacity(scheme == .dark ? 0.35 : 0.20))
                .frame(width: 400).blur(radius: 120).offset(x: -60, y: 380)
        }
        .ignoresSafeArea()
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
            .glassEffect(tint.map { Glass.regular.tint($0.opacity(0.18)) } ?? .regular,
                         in: RoundedRectangle(cornerRadius: 26, style: .continuous))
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
        .buttonStyle(.plain)
        .glassEffect(selected ? Glass.regular.tint(.indigo).interactive() : Glass.regular.interactive(), in: Capsule())
    }
}

struct ChipRow<T: Hashable>: View {
    let options: [T]
    let label: (T) -> String
    @Binding var selection: T

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            GlassEffectContainer(spacing: 8) {
                HStack(spacing: 8) {
                    ForEach(options, id: \.self) { opt in
                        Chip(title: label(opt), selected: opt == selection) {
                            withAnimation(.snappy) { selection = opt }
                        }
                    }
                }
                .padding(.vertical, 2)
            }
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
            .glassEffect(Glass.regular.tint(phase.tint.opacity(0.18)), in: Capsule())
            .contentTransition(.symbolEffect(.replace))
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
        let columns = [GridItem(.adaptive(minimum: 96), spacing: 8)]
        GlassEffectContainer(spacing: 8) {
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
                    .buttonStyle(.plain)
                    .glassEffect(on ? Glass.regular.tint(.indigo).interactive() : Glass.regular.interactive(),
                                 in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
            }
        }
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
