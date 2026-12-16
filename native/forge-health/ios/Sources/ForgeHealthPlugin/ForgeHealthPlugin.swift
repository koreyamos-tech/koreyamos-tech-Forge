// Reads Apple Health for Forge's readiness (read-only: Forge never writes to Health).
// Returns the same parallel lists the old "Forge Health" Shortcut sent, so the relay's /ingest needs no change:
// hrv/hrvAt, rhr/rhrAt, resp/respAt, spo2/spo2At, temp/tempAt, vo2/vo2At, sleepStart/sleepEnd/sleepStage/sleepSource.
import Foundation
import Capacitor
import HealthKit

@objc(ForgeHealthPlugin)
public class ForgeHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ForgeHealthPlugin"
    public let jsName = "ForgeHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
    ]

    private let store = HKHealthStore()

    private struct Metric { let key: String; let id: HKQuantityTypeIdentifier; let unit: HKUnit }
    private var metrics: [Metric] {
        let perMin = HKUnit.count().unitDivided(by: .minute())
        var m = [
            Metric(key: "hrv", id: .heartRateVariabilitySDNN, unit: .secondUnit(with: .milli)),
            Metric(key: "rhr", id: .restingHeartRate, unit: perMin),
            Metric(key: "resp", id: .respiratoryRate, unit: perMin),
            Metric(key: "spo2", id: .oxygenSaturation, unit: .percent()),
            Metric(key: "vo2", id: .vo2Max, unit: HKUnit(from: "ml/kg*min")),
        ]
        if #available(iOS 16.0, *) { m.append(Metric(key: "temp", id: .appleSleepingWristTemperature, unit: .degreeCelsius())) }
        return m
    }
    private var readTypes: Set<HKObjectType> {
        var s = Set<HKObjectType>(metrics.compactMap { HKObjectType.quantityType(forIdentifier: $0.id) })
        if let sleep = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) { s.insert(sleep) }
        return s
    }

    // Phone-local wall-clock time with no zone: the relay treats every time as phone-local.
    private let fmt: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        return f
    }()

    @objc func available(_ call: CAPPluginCall) {
        call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
    }

    // Shows Apple's "Forge would like to access…" sheet the first time; afterwards it returns at once.
    // iOS never says which types the person allowed (privacy), so an empty read is the only sign of "no".
    @objc func authorize(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { call.reject("Apple Health isn’t available on this device"); return }
        store.requestAuthorization(toShare: nil, read: readTypes) { ok, err in
            if let err = err { call.reject(err.localizedDescription); return }
            call.resolve(["ok": ok])
        }
    }

    // read({ days }) -> the lists above, oldest first, plus counts.
    @objc func read(_ call: CAPPluginCall) {
        let days = call.getDouble("days") ?? 60
        let pred = HKQuery.predicateForSamples(withStart: Date().addingTimeInterval(-days * 86400), end: nil, options: [])
        let sort = [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
        let group = DispatchGroup()
        let lock = NSLock()
        var out: [String: Any] = [:]
        var errors: [String] = []

        for m in metrics {
            guard let type = HKQuantityType.quantityType(forIdentifier: m.id) else { continue }
            group.enter()
            store.execute(HKSampleQuery(sampleType: type, predicate: pred, limit: HKObjectQueryNoLimit, sortDescriptors: sort) { _, samples, err in
                var vals: [Double] = [], at: [String] = []
                for s in (samples as? [HKQuantitySample]) ?? [] {
                    vals.append(s.quantity.doubleValue(for: m.unit))
                    at.append(self.fmt.string(from: s.startDate))
                }
                lock.lock()
                out[m.key] = vals; out[m.key + "At"] = at
                if let err = err { errors.append("\(m.key): \(err.localizedDescription)") }
                lock.unlock()
                group.leave()
            })
        }

        if let sleepType = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) {
            group.enter()
            store.execute(HKSampleQuery(sampleType: sleepType, predicate: pred, limit: HKObjectQueryNoLimit, sortDescriptors: sort) { _, samples, err in
                // HKCategoryValueSleepAnalysis raw values: 0 in bed, 1 asleep, 2 awake, 3 core, 4 deep, 5 REM.
                let names = ["inbed", "asleep", "awake", "core", "deep", "rem"]
                var start: [String] = [], end: [String] = [], stage: [String] = [], source: [String] = []
                for s in (samples as? [HKCategorySample]) ?? [] {
                    start.append(self.fmt.string(from: s.startDate))
                    end.append(self.fmt.string(from: s.endDate))
                    stage.append(s.value >= 0 && s.value < names.count ? names[s.value] : "asleep")
                    source.append(s.sourceRevision.source.name)
                }
                lock.lock()
                out["sleepStart"] = start; out["sleepEnd"] = end; out["sleepStage"] = stage; out["sleepSource"] = source
                if let err = err { errors.append("sleep: \(err.localizedDescription)") }
                lock.unlock()
                group.leave()
            })
        }

        group.notify(queue: .main) {
            out["errors"] = errors
            call.resolve(out)
        }
    }
}
