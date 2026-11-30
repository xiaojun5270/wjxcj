import SwiftUI

@main
struct WJXFillApp: App {
    @State private var store: AppStore
    @State private var manager: SessionManager

    init() {
        let s = AppStore()
        _store = State(initialValue: s)
        _manager = State(initialValue: SessionManager(store: s))
    }

    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(manager)
                .tint(.indigo)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active { store.flush() }
        }
    }
}
