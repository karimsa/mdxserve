import ExpoModulesCore
import Foundation
import Network

/// One service the browser sees: its instance name and its TXT record. Sent to JavaScript as a
/// JSON string, which `src/discovery/bonjour.ts` checks with zod: an Expo `Record` argument or
/// event payload can fail to decode silently, a string cannot.
private struct FoundService: Encodable {
  let name: String
  let txt: [String: String]
}

/// Browses for one DNS-SD service type on the local network with `NWBrowser`. It resolves
/// nothing: the TXT record holds the addresses. The JavaScript side starts it while the Add a
/// server screen is on screen and stops it when it leaves.
public class BonjourBrowserModule: Module {
  private var browser: NWBrowser?

  public func definition() -> ModuleDefinition {
    Name("BonjourBrowser")

    /// `onServices`: `{ services: String }`, the whole current list as JSON, so a withdrawn
    /// server disappears. `onState`: `{ state: String, message: String, code: Int }`, with
    /// `state` one of `browsing`, `denied`, `failed`.
    Events("onServices", "onState")

    Function("start") { (type: String) in
      DispatchQueue.main.async { self.start(type: type) }
    }

    Function("stop") {
      DispatchQueue.main.async { self.stop() }
    }

    OnDestroy {
      self.stop()
    }
  }

  private func start(type: String) {
    stop()
    let found = NWBrowser(for: .bonjourWithTXTRecord(type: type, domain: "local."), using: .tcp)
    found.stateUpdateHandler = { [weak self] state in
      switch state {
      case .ready:
        self?.sendEvent("onState", ["state": "browsing", "message": "", "code": 0])
      case .waiting(let error), .failed(let error):
        self?.report(error)
      default:
        break
      }
    }
    found.browseResultsChangedHandler = { [weak self] results, _ in
      self?.send(results)
    }
    found.start(queue: .main)
    browser = found
  }

  /// kDNSServiceErr_PolicyDenied (-65570): the reader refused local network access.
  private func report(_ error: NWError) {
    if case .dns(let code) = error, code == -65570 {
      sendEvent("onState", ["state": "denied", "message": "", "code": Int(code)])
      return
    }
    var code = 0
    if case .dns(let dnsCode) = error { code = Int(dnsCode) }
    if case .posix(let posixCode) = error { code = Int(posixCode.rawValue) }
    sendEvent("onState", ["state": "failed", "message": error.localizedDescription, "code": code])
  }

  private func send(_ results: Set<NWBrowser.Result>) {
    let services = results.compactMap { result -> FoundService? in
      guard case .service(let name, _, _, _) = result.endpoint else { return nil }
      var txt: [String: String] = [:]
      if case .bonjour(let record) = result.metadata { txt = record.dictionary }
      return FoundService(name: name, txt: txt)
    }
    do {
      let data = try JSONEncoder().encode(services)
      sendEvent("onServices", ["services": String(decoding: data, as: UTF8.self)])
    } catch {
      sendEvent("onState", ["state": "failed", "message": "Could not read what was found: \(error.localizedDescription)", "code": 0])
    }
  }

  private func stop() {
    browser?.cancel()
    browser = nil
  }
}
