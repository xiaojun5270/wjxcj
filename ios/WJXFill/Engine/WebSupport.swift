import UIKit
import WebKit

/// Keeps every session's WKWebView inside the window (so WebKit doesn't throttle its timers),
/// but in a 1×1 clipped container so the hidden pages cost almost nothing to composite.
@MainActor
final class ParkingLot {
    static let shared = ParkingLot()
    let view: UIView = {
        let v = UIView(frame: CGRect(x: 0, y: 0, width: 1, height: 1))
        v.isUserInteractionEnabled = false
        v.clipsToBounds = true
        return v
    }()

    /// Pages are laid out at full screen size even while parked.
    var pageSize: CGSize {
        if let w = view.window { return w.bounds.size }
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        return scene?.screen.bounds.size ?? CGSize(width: 390, height: 844)
    }

    func park(_ webView: WKWebView) {
        if webView.superview === view { return }
        webView.removeFromSuperview()
        webView.autoresizingMask = []
        webView.frame = CGRect(origin: .zero, size: pageSize)
        view.insertSubview(webView, at: 0)
    }
}

/// Forwards script messages without retaining the session (WKUserContentController retains its handlers).
final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: FormSession?
    init(_ target: FormSession) { self.target = target }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        MainActor.assumeIsolated { target?.handle(body) }
    }
}

enum ScriptLibrary {
    static let matcher = load("smart-matcher")
    static let bridge = load("ios-bridge")

    private static func load(_ name: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: "js"),
              let s = try? String(contentsOf: url, encoding: .utf8) else { return "" }
        return s
    }
}

/// Spawns WebKit's GPU / network processes at launch so the first multi-open isn't stalled.
@MainActor
enum WebKitPrewarm {
    private static var warm: WKWebView?

    static func start() {
        guard warm == nil else { return }
        let w = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1),
                          configuration: { let c = WKWebViewConfiguration(); c.websiteDataStore = .nonPersistent(); return c }())
        w.loadHTMLString("<html><body></body></html>", baseURL: nil)
        warm = w
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(15))
            warm = nil
        }
    }
}
