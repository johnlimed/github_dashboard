import AppKit
import WebKit

/// The window: the same page as in a browser, with the Mac's window buttons on its header.
final class MainWindow: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  // The page covers the title bar, so its header has to say when it is dragged or double-clicked.
  private static let headerScript = """
    document.documentElement.classList.add('mac')
    const onHeader = (event) => event.button === 0 && event.target.closest('header') && !event.target.closest('button')
    document.addEventListener('mousedown', (event) => {
      if (onHeader(event)) webkit.messageHandlers.header.postMessage(event.detail === 2 ? 'zoom' : 'drag')
    })
    """

  private let window: NSWindow
  private let web: WKWebView
  private var server: URL?
  private var lastMouseDown: NSEvent?

  override init() {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    web = WKWebView(frame: .zero, configuration: configuration)
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800),
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    super.init()
    let script = WKUserScript(source: Self.headerScript, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    configuration.userContentController.addUserScript(script)
    configuration.userContentController.add(self, name: "header")
    web.navigationDelegate = self
    web.uiDelegate = self
    window.title = "Runboard"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    // An empty toolbar makes the title bar as tall as the page's header, which centres the window buttons on it.
    window.toolbar = NSToolbar()
    window.toolbarStyle = .unified
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = NSColor(srgbRed: 0x11 / 255, green: 0x14 / 255, blue: 0x1e / 255, alpha: 1)
    web.underPageBackgroundColor = window.backgroundColor
    // An empty web view is white, so it stays hidden until the page is there.
    web.isHidden = true
    window.isReleasedWhenClosed = false
    window.minSize = NSSize(width: 760, height: 480)
    window.contentView = web
    window.center()
    window.setFrameAutosaveName("main")
    // The page's message arrives a moment after the click, and dragging needs the click itself.
    NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] event in
      self?.lastMouseDown = event
      return event
    }
  }

  func load(_ server: URL) {
    self.server = server
    web.load(URLRequest(url: server))
  }

  func show() {
    window.makeKeyAndOrderFront(nil)
    NSApp.activate()
  }

  func refresh() {
    web.evaluateJavaScript("document.getElementById('refresh')?.click()")
  }

  // The window stays on the local page; anything else is a link.
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard let url = action.request.url else { return .cancel }
    if action.targetFrame != nil, let server, url.host() == server.host(), url.port == server.port { return .allow }
    openInBrowser(url)
    return .cancel
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { web.isHidden = false }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.body as? String == "zoom" { return window.performZoom(nil) }
    if let event = lastMouseDown, NSEvent.pressedMouseButtons & 1 == 1 { window.performDrag(with: event) }
  }

  private func openInBrowser(_ url: URL) {
    if url.scheme == "https", url.host() == "github.com" { NSWorkspace.shared.open(url) }
  }
}
