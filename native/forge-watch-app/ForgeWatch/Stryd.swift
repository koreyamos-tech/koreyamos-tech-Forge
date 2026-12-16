// Stryd footpod straight to the watch over Bluetooth: Cycling Power (0x1818 → 0x2A63) for power,
// Running Speed & Cadence (0x1814 → 0x2A53) for speed and cadence. The pod is remembered after the first find.
import Foundation
import CoreBluetooth

final class Stryd: NSObject, ObservableObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    static let shared = Stryd()

    enum State: String { case off, bluetoothOff, searching, connecting, connected }
    @Published var state: State = .off
    @Published var name = ""
    @Published var power: Int?
    @Published var speed: Double?     // m/s
    @Published var cadence: Int?
    private(set) var lastData = Date.distantPast

    private var central: CBCentralManager?
    private var peripheral: CBPeripheral?
    private var want = false
    private let savedKey = "forge.stryd.id"
    private let cps = CBUUID(string: "1818"), cpsMeasure = CBUUID(string: "2A63")
    private let rsc = CBUUID(string: "1814"), rscMeasure = CBUUID(string: "2A53")

    var hasSaved: Bool { UserDefaults.standard.string(forKey: savedKey) != nil }

    func start() {
        want = true
        if let c = central { if c.state == .poweredOn { connectOrScan() } }
        else { central = CBCentralManager(delegate: self, queue: .main) }
    }

    func stop() {
        want = false
        central?.stopScan()
        if let p = peripheral { central?.cancelPeripheralConnection(p) }
        state = .off
        power = nil; speed = nil; cadence = nil
    }

    // Use when a different pod should be found next time.
    func forget() {
        stop()
        UserDefaults.standard.removeObject(forKey: savedKey)
        peripheral = nil
        name = ""
    }

    private func connectOrScan() {
        guard let c = central, c.state == .poweredOn, want else { return }
        if let s = UserDefaults.standard.string(forKey: savedKey), let id = UUID(uuidString: s),
           let p = c.retrievePeripherals(withIdentifiers: [id]).first {
            connect(p)
            // Also scan, in case the remembered pod is out of range or was replaced.
        }
        state = peripheral == nil ? .searching : state
        c.scanForPeripherals(withServices: [cps, rsc], options: nil)
    }

    private func connect(_ p: CBPeripheral) {
        peripheral = p
        p.delegate = self
        name = p.name ?? "Stryd"
        state = .connecting
        central?.connect(p, options: nil)
    }

    // MARK: CBCentralManagerDelegate
    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        if c.state == .poweredOn { connectOrScan() } else { state = want ? .bluetoothOff : .off }
    }

    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
        let n = p.name ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? ""
        guard n.lowercased().contains("stryd") else { return }
        if peripheral?.identifier == p.identifier && state == .connected { c.stopScan(); return }
        c.stopScan()
        if let old = peripheral, old.identifier != p.identifier { c.cancelPeripheralConnection(old) }
        connect(p)
    }

    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        c.stopScan()
        UserDefaults.standard.set(p.identifier.uuidString, forKey: savedKey)
        p.discoverServices([cps, rsc])
    }

    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) { retry(p) }

    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        power = nil; speed = nil; cadence = nil
        retry(p)
    }

    // A pending connect never times out, so this reconnects by itself when the pod is back in range.
    private func retry(_ p: CBPeripheral) {
        guard want else { state = .off; return }
        state = .connecting
        central?.connect(p, options: nil)
    }

    // MARK: CBPeripheralDelegate
    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        for s in p.services ?? [] {
            p.discoverCharacteristics(s.uuid == cps ? [cpsMeasure] : [rscMeasure], for: s)
        }
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        for ch in service.characteristics ?? [] where ch.uuid == cpsMeasure || ch.uuid == rscMeasure {
            p.setNotifyValue(true, for: ch)
        }
        state = .connected
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor ch: CBCharacteristic, error: Error?) {
        guard let data = ch.value, data.count >= 4 else { return }
        let b = [UInt8](data)
        lastData = Date()
        if ch.uuid == cpsMeasure {
            // flags (2 bytes), then instantaneous power, sint16 little-endian
            power = max(0, Int(Int16(bitPattern: UInt16(b[2]) | (UInt16(b[3]) << 8))))
        } else if ch.uuid == rscMeasure {
            // flags, speed uint16 (1/256 m/s), cadence uint8
            speed = Double(UInt16(b[1]) | (UInt16(b[2]) << 8)) / 256
            cadence = Int(b[3])
        }
    }
}
