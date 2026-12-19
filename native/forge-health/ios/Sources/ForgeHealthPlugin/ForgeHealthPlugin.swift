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
        CAPPluginMethod(name: "today", returnType: CAPPluginReturnPromise),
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
        // All-day strain and the stress meter: heart rate and active calories through the day.
        for id in [HKQuantityTypeIdentifier.heartRate, .activeEnergyBurned] { if let t = HKObjectType.quantityType(forIdentifier: id) { s.insert(t) } }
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

    // today({ days }) -> the day in 15-minute buckets from local midnight `days - 1` days ago until now:
    // hr (average bpm), hrMin, kcal (active energy) — -1 where there's no reading — plus every HRV (SDNN) sample of
    // the last 14 days as [ms since 1970, ms] and the newest resting heart rate. Used live for strain and stress.
    @objc func today(_ call: CAPPluginCall) {
        let days = max(1, min(14, Int(call.getDouble("days") ?? 1)))
        let cal = Calendar.current
        let start = cal.date(byAdding: .day, value: -(days - 1), to: cal.startOfDay(for: Date())) ?? cal.startOfDay(for: Date())
        let end = Date()
        let step: TimeInterval = 900
        let n = max(1, Int(ceil(end.timeIntervalSince(start) / step)))
        var hr = [Double](repeating: -1, count: n), hrMin = [Double](repeating: -1, count: n), kcal = [Double](repeating: -1, count: n)
        var hrv: [[Double]] = []
        var rhr: Double = -1
        var errors: [String] = []
        let group = DispatchGroup(), lock = NSLock()
        let perMin = HKUnit.count().unitDivided(by: .minute())
        var every = DateComponents(); every.minute = 15
        let pred = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
        let idx = { (d: Date) -> Int in Int((d.timeIntervalSince(start) / step).rounded(.down)) }

        func buckets(_ id: HKQuantityTypeIdentifier, _ opts: HKStatisticsOptions, _ fill: @escaping (HKStatistics, Int) -> Void) {
            guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return }
            group.enter()
            let q = HKStatisticsCollectionQuery(quantityType: type, quantitySamplePredicate: pred, options: opts, anchorDate: start, intervalComponents: every)
            q.initialResultsHandler = { _, res, err in
                lock.lock()
                if let err = err { errors.append("\(id.rawValue): \(err.localizedDescription)") }
                res?.enumerateStatistics(from: start, to: end) { st, _ in let i = idx(st.startDate); if i >= 0 && i < n { fill(st, i) } }
                lock.unlock()
                group.leave()
            }
            store.execute(q)
        }
        buckets(.heartRate, [.discreteAverage, .discreteMin]) { st, i in
            if let a = st.averageQuantity() { hr[i] = a.doubleValue(for: perMin) }
            if let m = st.minimumQuantity() { hrMin[i] = m.doubleValue(for: perMin) }
        }
        buckets(.activeEnergyBurned, .cumulativeSum) { st, i in
            if let s = st.sumQuantity() { kcal[i] = s.doubleValue(for: .kilocalorie()) }
        }
        let sort = [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
        if let t = HKQuantityType.quantityType(forIdentifier: .heartRateVariabilitySDNN) {
            group.enter()
            let p14 = HKQuery.predicateForSamples(withStart: end.addingTimeInterval(-14 * 86400), end: end, options: [])
            store.execute(HKSampleQuery(sampleType: t, predicate: p14, limit: HKObjectQueryNoLimit, sortDescriptors: sort) { _, samples, err in
                lock.lock()
                for s in (samples as? [HKQuantitySample]) ?? [] { hrv.append([s.startDate.timeIntervalSince1970 * 1000, s.quantity.doubleValue(for: .secondUnit(with: .milli))]) }
                if let err = err { errors.append("hrv: \(err.localizedDescription)") }
                lock.unlock()
                group.leave()
            })
        }
        if let t = HKQuantityType.quantityType(forIdentifier: .restingHeartRate) {
            group.enter()
            let newest = [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]
            store.execute(HKSampleQuery(sampleType: t, predicate: nil, limit: 1, sortDescriptors: newest) { _, samples, _ in
                lock.lock()
                if let s = (samples as? [HKQuantitySample])?.first { rhr = s.quantity.doubleValue(for: perMin) }
                lock.unlock()
                group.leave()
            })
        }
        group.notify(queue: .main) {
            call.resolve(["start": start.timeIntervalSince1970 * 1000, "step": step * 1000, "hr": hr, "hrMin": hrMin, "kcal": kcal,
                          "hrv": hrv, "rhr": rhr, "errors": errors])
        }
    }
}
