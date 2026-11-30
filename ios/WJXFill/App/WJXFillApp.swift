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

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(manager)
                .tint(.indigo)
        }
    }
}
