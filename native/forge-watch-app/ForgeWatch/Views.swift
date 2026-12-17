import SwiftUI
import WatchKit

let forgeOrange = Color(red: 1.0, green: 0.42, blue: 0.13)

struct RootView: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        Group {
            if wm.mode == .run { RunView() }
            else if wm.mode == .ride { RideView() }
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
                    Text(p.map(String.init) ?? "--").font(.system(size: 52, weight: .bold, design: .rounded).monospacedDigit())
                        .minimumScaleFactor(0.6)
                    if let t = wm.target {
                        Text("\(Int(t * 0.95))–\(Int(t * 1.05)) W · \(stateText)").font(.caption2.bold()).foregroundStyle(band)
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
        switch wm.targetState { case .inZone: return "in zone"; case .under: return "push"; case .over: return "ease off" }
    }
    var stateColor: Color {
        switch wm.targetState { case .inZone: return .green; case .under: return Color(red: 0.25, green: 0.55, blue: 0.95); case .over: return forgeOrange }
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
                if let z = s.inZone { row("In zone", "\(z)%") }
                Text(s.saved ? "Saved to Apple Health." : "").font(.caption2).foregroundStyle(.secondary)
                Button("Done") { wm.summary = nil }.tint(forgeOrange)
            }
        }
    }

    func row(_ k: String, _ v: String) -> some View {
        HStack { Text(k).foregroundStyle(.secondary); Spacer(); Text(v).bold().monospacedDigit() }.font(.footnote)
    }
}
