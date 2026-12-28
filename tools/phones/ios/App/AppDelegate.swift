import UIKit
import WebKit
import Network
import UniformTypeIdentifiers

// Serve the packaged files on this phone only. The game needs a real origin
// for module workers. No external account, website or Test Lab secret is used.
final class BundleServer {
    private let listener: NWListener
    private let queue = DispatchQueue(label: "OpenCraft.tests")
    private let root = Bundle.main.bundleURL.appendingPathComponent("Web", isDirectory: true)

    init() throws {
        let config = NWParameters.tcp
        config.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        listener = try NWListener(using: config)
    }

    func start(onFailure: @escaping (String) -> Void, onReady: @escaping (URL) -> Void) {
        listener.stateUpdateHandler = { [weak self] state in
            if case .failed(let error) = state { DispatchQueue.main.async { onFailure(error.localizedDescription) } }
            if case .ready = state, let port = self?.listener.port {
                let url = URL(string: "http://127.0.0.1:\(port.rawValue)/index.html?debug=1&seed=7")!
                DispatchQueue.main.async { onReady(url) }
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self = self else { connection.cancel(); return }
            connection.start(queue: self.queue)
            self.read(connection, Data())
        }
        listener.start(queue: queue)
    }

    private func read(_ connection: NWConnection, _ buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] fragment, _, done, error in
            guard let self = self, let fragment = fragment, error == nil else { connection.cancel(); return }
            let data = buffer + fragment
            let request = String(decoding: data, as: UTF8.self)
            guard request.contains("\r\n\r\n") else {
                if done || data.count >= 32768 { connection.cancel() } else { self.read(connection, data) }
                return
            }
            let words = request.split(separator: " ", maxSplits: 2)
            guard words.count == 3, words[0] == "GET",
                  let path = URLComponents(string: String(words[1]))?.path,
                  path.hasPrefix("/"), !path.contains("..") else { connection.cancel(); return }
            let url = self.root.appendingPathComponent(String(path.dropFirst()))
            let bytes = try? Data(contentsOf: url)
            let status = bytes == nil ? "404 Not Found" : "200 OK"
            let type = ["js": "text/javascript", "mjs": "text/javascript", "wasm": "application/wasm",
                        "html": "text/html", "css": "text/css", "webp": "image/webp"][url.pathExtension]
                ?? UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            let header = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(bytes?.count ?? 0)\r\nConnection: close\r\n\r\n"
            connection.send(content: Data(header.utf8) + (bytes ?? Data()), completion: .contentProcessed { _ in connection.cancel() })
        }
    }
}

@main
final class App: UIResponder, UIApplicationDelegate, WKNavigationDelegate {
    let label = UILabel()

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        label.text = error.localizedDescription
    }

    var window: UIWindow?
    private var status: NSKeyValueObservation?
    private var server: BundleServer?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let root = UIViewController()
        let window = UIWindow(frame: UIScreen.main.bounds)
        self.window = window
        window.rootViewController = root
        label.accessibilityIdentifier = "stage"
        label.text = "Starting"
        label.textColor = .white
        label.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
        let page = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        page.navigationDelegate = self
        for view in [label as UIView, page as UIView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            root.view.addSubview(view)
        }
        let safe = root.view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            label.topAnchor.constraint(equalTo: safe.topAnchor), label.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            label.trailingAnchor.constraint(equalTo: safe.trailingAnchor), label.heightAnchor.constraint(equalToConstant: 22),
            page.topAnchor.constraint(equalTo: label.bottomAnchor), page.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: safe.trailingAnchor), page.bottomAnchor.constraint(equalTo: safe.bottomAnchor)
        ])
        window.makeKeyAndVisible()
        status = page.observe(\.title, options: [.new]) { [weak self] web, _ in self?.label.text = web.title }
        do {
            server = try BundleServer()
            server?.start(onFailure: { self.label.text = $0 }) { url in page.load(URLRequest(url: url)) }
        } catch { label.text = error.localizedDescription }
        return true
    }
}
