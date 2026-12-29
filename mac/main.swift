import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
  private let server = ServerProcess()
  private lazy var window = MainWindow()
  private lazy var statusItem = StatusItem(
    onOpen: { [weak self] in self?.window.show() },
    onRefresh: { [weak self] in self?.window.refresh() })

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.mainMenu = makeMenu()
    statusItem.show("Loading…")
    window.show()
    server.onReady = { [weak self] url in
      self?.window.load(url)
      self?.statusItem.watch(url)
    }
    server.onStopped = { [weak self] in self?.fail("Runboard’s server stopped. Open Runboard again to restart it.") }
    do { try server.start() } catch { fail(error.localizedDescription) }
  }

  // Closing the window leaves the menu bar icon; the Dock icon brings the window back.
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    window.show()
    return false
  }

  func applicationWillTerminate(_ notification: Notification) { server.stop() }

  private func fail(_ message: String) {
    let alert = NSAlert()
    alert.messageText = "Runboard has to close"
    alert.informativeText = message
    alert.runModal()
    NSApp.terminate(nil)
  }

  @objc private func refresh() { window.refresh() }

  private func makeMenu() -> NSMenu {
    let bar = NSMenu()
    func add(_ title: String, _ items: [(String, Selector, String)]) {
      let menu = NSMenu(title: title)
      for (name, action, key) in items { menu.addItem(withTitle: name, action: action, keyEquivalent: key) }
      bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
    }
    add("Runboard", [
      ("About Runboard", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
      ("Hide Runboard", #selector(NSApplication.hide), "h"),
      ("Quit Runboard", #selector(NSApplication.terminate), "q"),
    ])
    // Without this menu the keys for copy and paste do nothing in the search box.
    add("Edit", [
      ("Undo", Selector(("undo:")), "z"),
      ("Cut", #selector(NSText.cut), "x"),
      ("Copy", #selector(NSText.copy), "c"),
      ("Paste", #selector(NSText.paste), "v"),
      ("Select All", #selector(NSText.selectAll), "a"),
    ])
    add("View", [("Refresh", #selector(refresh), "r")])
    add("Window", [
      ("Close", #selector(NSWindow.performClose), "w"),
      ("Minimize", #selector(NSWindow.performMiniaturize), "m"),
    ])
    return bar
  }
}

let delegate = AppDelegate()
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.delegate = delegate
NSApplication.shared.run()
