import SwiftUI

enum AppTab: Hashable { case workspace, schedule, profiles, settings }

struct RootView: View {
    @Environment(SessionManager.self) private var manager
    @Environment(ChromeState.self) private var chrome
    @State private var tab: AppTab = .workspace
    @State private var openSession: FormSession?

    var body: some View {
        ZStack {
            // Web sessions live here (behind the UI) so they keep running while you use other screens.
            ParkingLotHost()
                .ignoresSafeArea()
                .allowsHitTesting(false)

            TabView(selection: $tab) {
                Tab("工作台", systemImage: "square.grid.2x2.fill", value: AppTab.workspace) {
                    WorkspaceView(tab: $tab, openSession: $openSession)
                }
                .badge(manager.summary.attention)

                Tab("定时", systemImage: manager.scheduleArmed ? "alarm.waves.left.and.right.fill" : "alarm.fill", value: AppTab.schedule) {
                    ScheduleView(openSession: $openSession)
                }

                Tab("名单", systemImage: "person.2.fill", value: AppTab.profiles) {
                    ProfilesView()
                }

                Tab("设置", systemImage: "gearshape.fill", value: AppTab.settings) {
                    SettingsView()
                }
            }
        }
        .background(KeyboardDismissInstaller().frame(width: 0, height: 0))
        .onChange(of: tab) { _, _ in
            KeyboardDismiss.endEditing()
            chrome.setTabBar(hidden: false, force: true)
        }
        .fullScreenCover(item: $openSession) { s in
            SessionDetailView(initial: s)
        }
    }
}

struct ParkingLotHost: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView { ParkingLot.shared.view }
    func updateUIView(_ uiView: UIView, context: Context) {}
}
