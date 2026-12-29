import Foundation

/// Runs the bundled server (src/main.ts) for as long as the app is open.
final class ServerProcess {
  /// Both are called on the main thread.
  var onReady: ((URL) -> Void)?
  var onStopped: (() -> Void)?

  private let process = Process()
  private let input = Pipe()
  private let output = Pipe()
  private var received = ""
  private var stopping = false

  func start() throws {
    let contents = Bundle.main.bundleURL.appending(path: "Contents")
    process.executableURL = contents.appending(path: "Helpers/node")
    process.arguments = [contents.appending(path: "Resources/server/src/main.ts").path, "--exit-with-parent"]
    var environment = ProcessInfo.processInfo.environment
    environment["PORT"] = "0"
    // Apps opened from Finder are not given the folders where Homebrew puts gh.
    environment["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (environment["PATH"] ?? "/usr/bin:/bin")
    process.environment = environment
    // Never written to. It closes when the app ends, which tells the server to stop.
    process.standardInput = input
    process.standardOutput = output
    output.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let data = handle.availableData
      if data.isEmpty { handle.readabilityHandler = nil }
      DispatchQueue.main.async { self?.read(data) }
    }
    process.terminationHandler = { [weak self] _ in
      DispatchQueue.main.async {
        guard let self, !self.stopping else { return }
        self.onStopped?()
      }
    }
    try process.run()
  }

  func stop() {
    stopping = true
    if process.isRunning { process.terminate() }
  }

  private func read(_ data: Data) {
    guard let onReady else { return }
    received += String(decoding: data, as: UTF8.self)
    guard received.contains("\n"),
      let address = received.range(of: "http://localhost:[0-9]+", options: .regularExpression),
      let url = URL(string: String(received[address]))
    else { return }
    self.onReady = nil
    onReady(url)
  }
}
