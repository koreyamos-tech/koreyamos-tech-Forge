import SwiftUI
import WatchKit

let forgeOrange = Color(red: 1.0, green: 0.42, blue: 0.13)

struct RootView: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        Group {
            if wm.mode == .run { RunView() }
            else if wm.mode == .ride { RideView() }
            else if wm.mode == .swim { SwimView() }
            else if let s = wm.swimSummary { SwimSummaryView(s: s) }
            else if let s = wm.summary { SummaryView(s: s) }
            else { HomeView() }
        }
        .task { await wm.requestAuth() }
    }
}

// MARK: - Home

struct HomeView: View {
    @ObservedObject var ctx = ContextStore.shared
    @ObservedObject var stryd = Stryd.shared
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        NavigationStack {
            List {
                if let t = ctx.todayWorkout {
                    NavigationLink { StartView(workout: t) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("TODAY").font(.caption2).foregroundStyle(forgeOrange)
                            Text(t.name).font(.headline)
                            Text("\(t.mins) min · \(t.cat)").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                NavigationLink { RunPicker(outdoor: false) } label: { Label("Treadmill", systemImage: "figure.run.treadmill") }
                NavigationLink { RunPicker(outdoor: true) } label: { Label("Outdoor run", systemImage: "figure.run") }
                NavigationLink { StartView(workout: nil) } label: { Label("Free run", systemImage: "bolt.heart.fill") }
                NavigationLink { SwimPicker() } label: { Label("Pool swim", systemImage: "figure.pool.swim") }
                Button { wm.startRide() } label: { Label("Ride HR", systemImage: "heart.fill") }
                Section {
                    StrydRow()
                    Text(ctx.fromPhone ? "CP \(Int(ctx.ctx.cp)) W" : "Open Forge on your iPhone once to load your CP and workouts.")
                        .font(.caption2).foregroundStyle(.secondary)
                }
                if let e = wm.error { Text(e).font(.caption2).foregroundStyle(.red) }
            }
            .navigationTitle("Forge")
        }
    }
}

struct StrydRow: View {
    @ObservedObject var stryd = Stryd.shared

    var body: some View {
        HStack {
            Circle().fill(color).frame(width: 8, height: 8)
            VStack(alignment: .leading) {
                Text(stryd.name.isEmpty ? "Stryd" : stryd.name).font(.footnote)
                Text(label).font(.caption2).foregroundStyle(.secondary)
            }
            Spacer()
            if stryd.state == .off {
                Button("Find") { stryd.start() }.font(.caption2).buttonStyle(.bordered).fixedSize()
            } else if stryd.hasSaved {
                Button("Forget") { stryd.forget() }.font(.caption2).buttonStyle(.bordered).fixedSize()
            }
        }
    }

    var label: String {
        switch stryd.state {
        case .off: return stryd.hasSaved ? "Connects when you start" : "Not found yet"
        case .bluetoothOff: return "Bluetooth is off"
        case .searching: return "Searching — tap the pod"
        case .connecting: return "Connecting…"
        case .connected: return stryd.power.map { "\($0) W" } ?? "Connected"
        }
    }
    var color: Color {
        switch stryd.state {
        case .connected: return .green
        case .connecting, .searching: return .yellow
        default: return .gray
        }
    }
}

// Treadmill or Outdoor: today's run first, then "just run" (zones, no plan), then every Forge run workout.
struct RunPicker: View {
    let outdoor: Bool
    @ObservedObject var ctx = ContextStore.shared

    var body: some View {
        List {
            if let t = ctx.todayWorkout {
                NavigationLink { ConfirmRun(workout: t, outdoor: outdoor) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("TODAY").font(.caption2).foregroundStyle(forgeOrange)
                        Text(t.name).font(.headline)
                        Text("\(t.mins) min · \(t.cat)").font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
            NavigationLink { ConfirmRun(workout: nil, outdoor: outdoor) } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Just run").font(.headline)
                    Text("Live zones, no plan").font(.caption2).foregroundStyle(.secondary)
                }
            }
            Section("Workouts") {
                ForEach(ctx.ctx.workouts.filter { $0.id != ctx.ctx.today }) { w in
                    NavigationLink { ConfirmRun(workout: w, outdoor: outdoor) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(w.name).font(.headline)
                            Text("\(w.mins) min · \(w.cat)").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                if ctx.ctx.workouts.isEmpty { Text("Open Forge on your iPhone to load workouts.").font(.footnote) }
            }
        }
        .navigationTitle(outdoor ? "Outdoor" : "Treadmill")
    }
}

struct ConfirmRun: View {
    let workout: RunWorkout?
    let outdoor: Bool
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text(workout?.name ?? "Just run").font(.headline)
                Text(outdoor ? "Outdoor · GPS + Stryd" : "Treadmill · Stryd pace").font(.caption2).foregroundStyle(forgeOrange)
                if let w = workout {
                    Text("\(w.mins) min · \(w.cat)").font(.caption2).foregroundStyle(.secondary)
                    if !w.desc.isEmpty { Text(w.desc).font(.caption2).multilineTextAlignment(.center) }
                }
                StrydRow().padding(.vertical, 2)
                Button { wm.startRun(workout, outdoor: outdoor) } label: { Label("Start", systemImage: "play.fill") }
                    .tint(forgeOrange)
            }
        }
        .onAppear { Stryd.shared.start() }
    }
}

struct StartView: View {
    let workout: RunWorkout?
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text(workout?.name ?? "Free run").font(.headline)
                if let w = workout {
                    Text("\(w.mins) min · \(w.cat)").font(.caption2).foregroundStyle(.secondary)
                    if !w.desc.isEmpty { Text(w.desc).font(.caption2).multilineTextAlignment(.center) }
                } else {
                    Text("Power, zone, heart rate and pace. Saved to Apple Health.").font(.caption2).multilineTextAlignment(.center).foregroundStyle(.secondary)
                }
                StrydRow().padding(.vertical, 2)
                Button { wm.startRun(workout, outdoor: true) } label: { Label("Outdoor", systemImage: "sun.max.fill") }
                    .tint(forgeOrange)
                Button { wm.startRun(workout, outdoor: false) } label: { Label("Treadmill", systemImage: "figure.run.treadmill") }
            }
        }
        .onAppear { Stryd.shared.start() }
    }
}

// MARK: - Run

struct RunView: View {
    @ObservedObject var wm = WorkoutManager.shared
    @State private var page = 0

    var body: some View {
        TabView(selection: $page) {
            ControlsView().tag(0)
            RunMetrics().tag(1)
        }
        .onAppear { page = 1 }
    }
}

struct RunMetrics: View {
    @ObservedObject var wm = WorkoutManager.shared
    @ObservedObject var stryd = Stryd.shared
    @ObservedObject var ctx = ContextStore.shared

    var body: some View {
        let cp = ctx.ctx.cp
        let p = wm.power3
        let zone = Zones.of(Double(p ?? 0) / cp)
        let step = wm.steps.isEmpty || wm.finishedPlan ? nil : wm.steps[wm.stepIndex]
        let band: Color = step == nil ? (p == nil ? .gray : zone.color) : stateColor
        VStack(spacing: 2) {
            if let s = step {
                HStack {
                    Text(s.label.isEmpty ? "Step \(wm.stepIndex + 1)" : s.label).font(.caption2.bold()).lineLimit(1)
                    Spacer()
                    Text(fmtTime(s.start + s.d - wm.elapsed)).font(.caption2.monospacedDigit())
                }
            } else {
                HStack {
                    Text(wm.finishedPlan ? "Plan done — cool down" : fmtTime(wm.elapsed)).font(.caption2.monospacedDigit())
                    Spacer()
                    if wm.paused { Text("PAUSED").font(.caption2.bold()).foregroundStyle(.yellow) }
                }
            }
            ZStack {
                RoundedRectangle(cornerRadius: 14).fill(band.opacity(0.28))
                RoundedRectangle(cornerRadius: 14).stroke(band, lineWidth: 3)
                VStack(spacing: 0) {
                    if wm.target != nil {
                        Text(stateText).font(.system(size: 13, weight: .heavy)).foregroundStyle(band)
                    }
                    Text(p.map(String.init) ?? "--").font(.system(size: 50, weight: .bold, design: .rounded).monospacedDigit())
                        .minimumScaleFactor(0.6)
                    if let t = wm.target {
                        Text("\(Int((t * (1 - runBand)).rounded()))–\(Int((t * (1 + runBand)).rounded())) W").font(.system(size: 15, weight: .semibold).monospacedDigit())
                        BandBar(power: p.map(Double.init), target: t).frame(height: 10).padding(.horizontal, 10).padding(.top, 3)
                    } else {
                        Text(p == nil ? (stryd.state == .connected ? "W" : "No Stryd") : "Z\(zone.n) \(zone.name)")
                            .font(.caption2.bold()).foregroundStyle(p == nil ? .secondary : zone.color)
                    }
                }
            }
            .frame(maxHeight: .infinity)
            HStack {
                Metric(value: wm.hr.map(String.init) ?? "--", unit: "♥", color: .red)
                Metric(value: fmtPace(stryd.speed), unit: "/mi", color: .primary)
                Metric(value: fmtMiles(wm.distance), unit: "mi", color: .primary)
            }
        }
        .padding(.horizontal, 4)
    }

    var stateText: String {
        switch wm.targetState { case .inZone: return "IN ZONE"; case .under: return "▲ PUSH"; case .over: return "▼ EASE OFF" }
    }
    var stateColor: Color {
        switch wm.targetState { case .inZone: return .green; case .under: return Color(red: 0.25, green: 0.55, blue: 0.95); case .over: return forgeOrange }
    }
}

// Where 3 s power sits against the ±15 % target band (green), on a scale of target ±30 %.
struct BandBar: View {
    let power: Double?
    let target: Double
    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            let x = { (v: Double) -> Double in min(w, max(0, (v / self.target - 0.7) / 0.6 * w)) }
            ZStack(alignment: .leading) {
                Capsule().fill(Color.white.opacity(0.15))
                Capsule().fill(Color.green.opacity(0.55)).frame(width: x(target * (1 + runBand)) - x(target * (1 - runBand))).offset(x: x(target * (1 - runBand)))
                Rectangle().fill(Color.white.opacity(0.8)).frame(width: 1).offset(x: x(target))
                if let p = power {
                    Circle().fill(Color.white).frame(width: 12, height: 12).offset(x: x(p) - 6)
                }
            }
        }
    }
}

struct Metric: View {
    let value: String
    let unit: String
    let color: Color
    var body: some View {
        VStack(spacing: 0) {
            Text(value).font(.system(.body, design: .rounded).monospacedDigit().bold()).foregroundStyle(color).minimumScaleFactor(0.6).lineLimit(1)
            Text(unit).font(.system(size: 10)).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}

struct ControlsView: View {
    @ObservedObject var wm = WorkoutManager.shared
    @State private var confirm = false

    var body: some View {
        VStack(spacing: 10) {
            Button { wm.paused ? wm.resume() : wm.pause() } label: {
                Label(wm.paused ? "Resume" : "Pause", systemImage: wm.paused ? "play.fill" : "pause.fill")
            }
            .tint(.yellow)
            Button(role: .destructive) { confirm = true } label: { Label("End", systemImage: "xmark") }
            StrydRow()
        }
        .confirmationDialog("End this run?", isPresented: $confirm) {
            Button("End and save", role: .destructive) { wm.end() }
            Button("Keep going", role: .cancel) {}
        }
    }
}

// MARK: - Ride HR

struct RideView: View {
    @ObservedObject var wm = WorkoutManager.shared
    @ObservedObject var link = PhoneLink.shared
    @State private var confirm = false

    var body: some View {
        VStack(spacing: 6) {
            Text("RIDE HR").font(.caption2.bold()).foregroundStyle(forgeOrange)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(wm.hr.map(String.init) ?? "--").font(.system(size: 56, weight: .bold, design: .rounded).monospacedDigit())
                Image(systemName: "heart.fill").foregroundStyle(.red)
            }
            Text(link.reachable ? "Sending to Forge on iPhone" : "Open Forge on your iPhone")
                .font(.caption2).foregroundStyle(link.reachable ? .green : .yellow)
            Text(fmtTime(wm.elapsed)).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            Button(role: .destructive) { confirm = true } label: { Text("Stop") }
        }
        .confirmationDialog("Stop sending heart rate?", isPresented: $confirm) {
            Button("Stop", role: .destructive) { wm.end() }
            Button("Keep going", role: .cancel) {}
        }
    }
}

// MARK: - Summary

struct SummaryView: View {
    let s: RunSummary
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text(s.name).font(.headline)
                row("Time", fmtTime(s.time))
                row("Distance", String(format: "%.2f mi", s.miles))
                if let p = s.avgPower { row("Avg power", "\(p) W") }
                if let h = s.avgHr { row("Avg HR", "\(h) bpm") }
                if let z = s.inZone { row("On target ±15%", "\(z)%") }
                if let u = s.under, let o = s.over { row("Under / over", "\(u)% / \(o)%") }
                if let d = s.drift { row("HR drift", String(format: "%+.1f%%", d)) }
                Text("Your iPhone shows the run check and asks how it felt.").font(.caption2).foregroundStyle(.secondary)
                Text(s.saved ? "Saved to Apple Health." : "").font(.caption2).foregroundStyle(.secondary)
                Button("Done") { wm.summary = nil }.tint(forgeOrange)
            }
        }
    }

    func row(_ k: String, _ v: String) -> some View {
        HStack { Text(k).foregroundStyle(.secondary); Spacer(); Text(v).bold().monospacedDigit() }.font(.footnote)
    }
}

// MARK: - Swim

// Today's swim first, then the swims at your level, then "Just swim" (distance, lengths, pace — no plan).
struct SwimPicker: View {
    @ObservedObject var ctx = ContextStore.shared

    var body: some View {
        List {
            if let t = ctx.todaySwim {
                NavigationLink { ConfirmSwim(swim: t) } label: { SwimRow(w: t, today: true) }
            }
            ForEach((ctx.ctx.swims ?? []).filter { $0.id != ctx.ctx.todaySwim }) { w in
                NavigationLink { ConfirmSwim(swim: w) } label: { SwimRow(w: w, today: false) }
            }
            NavigationLink { ConfirmSwim(swim: nil) } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Just swim").font(.headline)
                    Text("Distance, lengths and pace").font(.caption2).foregroundStyle(.secondary)
                }
            }
            if ctx.ctx.swims == nil { Text("Open Forge on your iPhone once to load your swims.").font(.footnote) }
        }
        .navigationTitle("Pool swim")
    }
}

struct SwimRow: View {
    let w: SwimWorkout
    let today: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if today { Text("TODAY").font(.caption2).foregroundStyle(forgeOrange) }
            Text(w.name).font(.headline)
            Text("\(Int(w.meters)) · ~\(w.mins) min").font(.caption2).foregroundStyle(.secondary)
        }
    }
}

struct ConfirmSwim: View {
    let swim: SwimWorkout?
    @ObservedObject var wm = WorkoutManager.shared
    @AppStorage("forge.pool") private var poolRaw = Pool.m25.rawValue

    var body: some View {
        let pool = Pool(rawValue: poolRaw) ?? .m25
        ScrollView {
            VStack(spacing: 8) {
                Text(swim?.name ?? "Just swim").font(.headline).multilineTextAlignment(.center)
                if let w = swim {
                    Text("\(Int(w.meters)) \(pool.unit) · ~\(w.mins) min").font(.caption2).foregroundStyle(.secondary)
                    ForEach(Array(groups(w).enumerated()), id: \.offset) { _, g in
                        Text(g).font(.caption2).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                Picker("Pool", selection: $poolRaw) {
                    ForEach(Pool.allCases) { p in Text(p.label).tag(p.rawValue) }
                }
                .frame(height: 50)
                Text("The watch counts your lengths and measures the distance. Water Lock turns on — turn the Digital Crown to unlock.")
                    .font(.system(size: 11)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                Button { wm.startSwim(swim, pool: pool) } label: { Label("Start", systemImage: "play.fill") }
                    .tint(forgeOrange)
            }
        }
    }

    // "4 × 25 Breaststroke", "Rest 30 s" folded into one line per repeated block.
    func groups(_ w: SwimWorkout) -> [String] {
        var out: [String] = []
        var last = "", n = 0
        func flush() { if n > 0 { out.append(n > 1 ? "\(n) × \(last)" : last) } }
        for s in w.steps where !s.isRest {
            let t = "\(Int(s.m)) \(s.label)"
            if t == last { n += 1 } else { flush(); last = t; n = 1 }
        }
        flush()
        return out
    }
}

struct SwimView: View {
    @ObservedObject var wm = WorkoutManager.shared
    @State private var page = 1

    var body: some View {
        TabView(selection: $page) {
            SwimControls().tag(0)
            SwimMetrics().tag(1)
        }
    }
}

struct SwimMetrics: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        let unit = wm.pool.unit
        let lengths = Int((wm.swimDist / wm.pool.length).rounded(.down))
        let pace = wm.swimDist >= wm.pool.length ? wm.elapsed / wm.swimDist * 100 : nil
        VStack(spacing: 2) {
            if let s = wm.swimStep {
                HStack {
                    Text(s.isRest ? "Rest" : s.label).font(.caption2.bold()).lineLimit(1)
                    Spacer()
                    Text("\(min(wm.swimStepsDone + (s.isRest ? 0 : 1), wm.swimSwimSteps))/\(wm.swimSwimSteps)").font(.caption2.monospacedDigit())
                }
                ZStack {
                    RoundedRectangle(cornerRadius: 14).fill((s.isRest ? Color.blue : forgeOrange).opacity(0.25))
                    VStack(spacing: 0) {
                        if s.isRest {
                            Text(fmtTime(max(0, s.s - (wm.elapsed - wm.swimStepStartT)))).font(.system(size: 46, weight: .bold, design: .rounded).monospacedDigit())
                            Text("then \(nextLabel)").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                        } else {
                            let left = max(0, wm.swimNeed(s) - (wm.swimDist - wm.swimStepStartDist))
                            Text("\(Int(left))").font(.system(size: 46, weight: .bold, design: .rounded).monospacedDigit())
                            Text("\(unit) to go of \(Int(wm.swimNeed(s)))").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                .frame(maxHeight: .infinity)
            } else {
                HStack {
                    Text(wm.finishedPlan ? "Set done — swim easy or End" : "Just swim").font(.caption2)
                    Spacer()
                }
                VStack(spacing: 0) {
                    Text("\(Int(wm.swimDist))").font(.system(size: 52, weight: .bold, design: .rounded).monospacedDigit())
                    Text("\(unit) · \(lengths) lengths").font(.caption2).foregroundStyle(.secondary)
                }
                .frame(maxHeight: .infinity)
            }
            HStack {
                Metric(value: "\(Int(wm.swimDist))", unit: unit, color: .primary)
                Metric(value: fmtTime(wm.elapsed), unit: "time", color: .primary)
                Metric(value: wm.hr.map(String.init) ?? "--", unit: "♥", color: .red)
            }
            Text("pace \(fmtSwimPace(pace)) /100\(unit)").font(.system(size: 10)).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 4)
    }

    var nextLabel: String {
        guard let w = wm.swim else { return "" }
        return w.steps.dropFirst(wm.swimIdx + 1).first { !$0.isRest }.map { "\(Int($0.m)) \($0.label)" } ?? "done"
    }
}

struct SwimControls: View {
    @ObservedObject var wm = WorkoutManager.shared
    @State private var confirm = false

    var body: some View {
        VStack(spacing: 8) {
            if wm.swimStep != nil {
                Button { wm.nextSwimStep() } label: { Label("Next step", systemImage: "forward.fill") }.tint(forgeOrange)
            }
            Button { wm.paused ? wm.resume() : wm.pause() } label: {
                Label(wm.paused ? "Resume" : "Pause", systemImage: wm.paused ? "play.fill" : "pause.fill")
            }
            .tint(.yellow)
            Button { WKInterfaceDevice.current().enableWaterLock() } label: { Label("Water Lock", systemImage: "drop.fill") }
            Button(role: .destructive) { confirm = true } label: { Label("End", systemImage: "xmark") }
        }
        .confirmationDialog("End this swim?", isPresented: $confirm) {
            Button("End and save", role: .destructive) { wm.end() }
            Button("Keep going", role: .cancel) {}
        }
    }
}

func feelColor(_ k: String) -> Color {
    switch k {
    case "easy": return Color.blue
    case "good": return Color.green
    case "hard": return Color.orange
    default: return Color.red
    }
}

struct SwimSummaryView: View {
    let s: SwimSummary
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text(s.name).font(.headline)
                row("Distance", "\(Int(s.distance)) \(s.unit)")
                row("Time", fmtTime(s.time))
                if s.distance > 0 { row("Pace", "\(fmtSwimPace(s.time / s.distance * 100)) /100\(s.unit)") }
                if let h = s.avgHr { row("Avg HR", "\(h) bpm") }
                if s.stepsTotal > 0 { row("Set", "\(s.stepsDone) of \(s.stepsTotal)") }
                Text("How did that feel?").font(.footnote.bold()).padding(.top, 4)
                ForEach([("easy", "Too easy"), ("good", "Good"), ("hard", "Hard"), ("fail", "Couldn’t finish")], id: \.0) { k, t in
                    Button(t) { wm.sendSwim(s, feel: k) }.tint(feelColor(k))
                }
                Text("Saved to Apple Health. Forge on your iPhone moves your swim level from this.").font(.caption2).foregroundStyle(.secondary)
                Button("Skip") { wm.sendSwim(s, feel: nil) }.font(.caption2)
            }
        }
    }

    func row(_ k: String, _ v: String) -> some View {
        HStack { Text(k).foregroundStyle(.secondary); Spacer(); Text(v).bold().monospacedDigit() }.font(.footnote)
    }
}
