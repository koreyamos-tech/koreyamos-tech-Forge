// Bonjour discovery and plain TCP sockets for Forge (Wahoo Direct Connect: KICKR over WiFi).
// The protocol itself lives in js/dircon.js; this only finds trainers and moves bytes.
import Foundation
import Capacitor
import Network

@objc(ForgeWifiPlugin)
public class ForgeWifiPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ForgeWifiPlugin"
    public let jsName = "ForgeWifi"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "browse", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
    ]

    private let queue = DispatchQueue(label: "forge.wifi")
    private var conns: [String: NWConnection] = [:]
    private var browser: NWBrowser?

    // browse({ type, seconds }) -> { devices: [{ name, txt }] }. First use shows iOS's "Local Network" permission prompt.
    @objc func browse(_ call: CAPPluginCall) {
        let type = call.getString("type") ?? "_wahoo-fitness-tnp._tcp"
        let seconds = call.getDouble("seconds") ?? 4
        browser?.cancel()
        let b = NWBrowser(for: .bonjourWithTXTRecord(type: type, domain: nil), using: .tcp)
        browser = b
        var found: [String: [String: String]] = [:]
        var failed: String?
        b.browseResultsChangedHandler = { results, _ in
            for r in results {
                if case let .service(name, _, _, _) = r.endpoint {
                    var txt: [String: String] = [:]
                    if case let .bonjour(record) = r.metadata { txt = record.dictionary }
                    found[name] = txt
                }
            }
        }
        b.stateUpdateHandler = { state in
            if case let .failed(err) = state { failed = "\(err)" }
            if case let .waiting(err) = state { failed = "\(err)" }
        }
        b.start(queue: queue)
        queue.asyncAfter(deadline: .now() + seconds) { [weak self] in
            b.cancel()
            if self?.browser === b { self?.browser = nil }
            if found.isEmpty, let f = failed {
                call.reject("Local network unavailable: \(f). Check Settings → Privacy & Security → Local Network → Forge.")
                return
            }
            call.resolve(["devices": found.map { ["name": $0.key, "txt": $0.value] }])
        }
    }

    // connect({ name, type } | { host, port }) -> { id }; then "data" { id, data(base64) } and "closed" { id, error? } events.
    @objc func connect(_ call: CAPPluginCall) {
        let endpoint: NWEndpoint
        if let host = call.getString("host"), let port = NWEndpoint.Port(rawValue: UInt16(call.getInt("port") ?? 36866)) {
            endpoint = .hostPort(host: NWEndpoint.Host(host), port: port)
        } else if let name = call.getString("name") {
            endpoint = .service(name: name, type: call.getString("type") ?? "_wahoo-fitness-tnp._tcp", domain: "local.", interface: nil)
        } else { call.reject("Need a trainer name or an IP address"); return }

        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.enableKeepalive = true
        tcp.keepaliveIdle = 5
        tcp.connectionTimeout = 8
        let conn = NWConnection(to: endpoint, using: NWParameters(tls: nil, tcp: tcp))
        let id = UUID().uuidString
        var answered = false
        conn.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                if !answered { answered = true; self.conns[id] = conn; self.receive(id, conn); call.resolve(["id": id]) }
            case .waiting(let err), .failed(let err):
                if !answered { answered = true; conn.cancel(); call.reject("Couldn’t reach the KICKR: \(err)") }
                else { self.finish(id, error: "\(err)") }
            case .cancelled:
                if answered { self.finish(id, error: nil) }
            default: break
            }
        }
        conn.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 10) {
            if !answered { answered = true; conn.cancel(); call.reject("The KICKR didn’t answer over WiFi") }
        }
    }

    private func receive(_ id: String, _ conn: NWConnection) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, done, err in
            guard let self = self else { return }
            if let data = data, !data.isEmpty {
                self.notifyListeners("data", data: ["id": id, "data": data.base64EncodedString()])
            }
            if done || err != nil { conn.cancel(); self.finish(id, error: err.map { "\($0)" }) }
            else { self.receive(id, conn) }
        }
    }

    private func finish(_ id: String, error: String?) {
        guard conns.removeValue(forKey: id) != nil else { return }
        var payload: [String: Any] = ["id": id]
        if let e = error { payload["error"] = e }
        notifyListeners("closed", data: payload)
    }

    @objc func send(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let b64 = call.getString("data"), let bytes = Data(base64Encoded: b64) else { call.reject("Bad send"); return }
        queue.async { [weak self] in
            guard let conn = self?.conns[id] else { call.reject("Not connected"); return }
            conn.send(content: bytes, completion: .contentProcessed { err in
                if let err = err { call.reject("Send failed: \(err)") } else { call.resolve() }
            })
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        queue.async { [weak self] in
            if let conn = self?.conns[id] { conn.cancel(); self?.finish(id, error: nil) }
            call.resolve()
        }
    }
}
