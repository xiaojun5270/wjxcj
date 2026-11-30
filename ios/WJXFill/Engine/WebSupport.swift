import UIKit
import WebKit

/// Holds every session's WKWebView in the real window hierarchy (behind the opaque app UI)
/// so pages keep full-size layout and are not throttled while not on screen.
@MainActor
final class ParkingLot {
    static let shared = ParkingLot()
    let view: UIView = {
        let v = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        v.isUserInteractionEnabled = false
        v.clipsToBounds = true
        return v
    }()

    func park(_ webView: WKWebView) {
        if webView.superview === view { return }
        webView.removeFromSuperview()
        let size = view.bounds.size.width > 10 ? view.bounds : CGRect(x: 0, y: 0, width: 390, height: 844)
        webView.frame = size
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.scrollView.contentInset = .zero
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
