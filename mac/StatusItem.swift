import AppKit

/// The icon in the menu bar: how many repos are failing, checked every minute even when the window is closed.
final class StatusItem: NSObject {
  private struct Dashboard: Decodable {
    struct Repo: Decodable { let state: String? }
    let repos: [Repo]
  }

  private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
  private let status = NSMenuItem(title: "Loading…", action: nil, keyEquivalent: "")
  private let onOpen: () -> Void
  private let onRefresh: () -> Void
  private var server: URL?
  private var timer: Timer?
  private var activity: NSObjectProtocol?

  init(onOpen: @escaping () -> Void, onRefresh: @escaping () -> Void) {
    self.onOpen = onOpen
    self.onRefresh = onRefresh
    super.init()
    item.button?.image = NSImage(systemSymbolName: "arrow.triangle.branch", accessibilityDescription: "Runboard")
    item.button?.imagePosition = .imageLeading
    let menu = NSMenu()
    menu.addItem(status)
    menu.addItem(.separator())
    add("Open Runboard", #selector(open), to: menu)
    add("Refresh", #selector(refresh), to: menu)
    menu.addItem(.separator())
    menu.addItem(withTitle: "Quit Runboard", action: #selector(NSApplication.terminate), keyEquivalent: "")
    item.menu = menu
    NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(check), name: NSWorkspace.didWakeNotification, object: nil)
  }

  func watch(_ server: URL) {
    self.server = server
    check()
    timer = Timer.scheduledTimer(timeInterval: 60, target: self, selector: #selector(check), userInfo: nil, repeats: true)
    timer?.tolerance = 5
    // Otherwise macOS slows the checks down once the window is closed. The Mac itself can still sleep.
    activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Checking GitHub every minute")
  }

  func show(_ text: String, failing: Int = 0) {
    status.title = text
    item.button?.title = failing > 0 ? " \(failing)" : ""
    item.button?.setAccessibilityLabel("Runboard: \(text)")
  }

  @objc private func open() { onOpen() }

  @objc private func refresh() {
    onRefresh()
    check()
  }

  @objc private func check() {
    guard let server else { return }
    var request = URLRequest(url: server.appending(path: "api/dashboard"))
    request.timeoutInterval = 120
    URLSession.shared.dataTask(with: request) { data, response, _ in
      let code = (response as? HTTPURLResponse)?.statusCode
      let dashboard = data.flatMap { try? JSONDecoder().decode(Dashboard.self, from: $0) }
      DispatchQueue.main.async { self.update(code: code, dashboard: dashboard) }
    }.resume()
  }

  private func update(code: Int?, dashboard: Dashboard?) {
    if code == 401 { return show("Not signed in to GitHub") }
    guard code == 200, let dashboard else { return show("Could not reach GitHub") }
    let failing = dashboard.repos.count { $0.state == "failing" }
    show(failing == 0 ? "All good" : "\(failing) \(failing == 1 ? "repo" : "repos") failing", failing: failing)
  }

  private func add(_ title: String, _ action: Selector, to menu: NSMenu) {
    menu.addItem(withTitle: title, action: action, keyEquivalent: "").target = self
  }
}
