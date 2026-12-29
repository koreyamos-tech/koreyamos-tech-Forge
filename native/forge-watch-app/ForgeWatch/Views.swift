import SwiftUI
import WatchKit
import CoreText

// The Alpha look, the same as the phone (css/app.css): black, ice as the one accent, basalt columns, tall condensed
// numerals. A colour only where it means something: amber = under the range or a heads-up, coral = over it, heart rate, missed.
let ice = Color(red: 0.796, green: 0.937, blue: 0.973)
let onIce = Color(red: 0.024, green: 0.063, blue: 0.078)
let stone = Color(red: 0.42, green: 0.50, blue: 0.53)
let amber = Color(red: 0.94, green: 0.78, blue: 0.38)
let coral = Color(red: 1.0, green: 0.44, blue: 0.38)
// The phone's tall numerals (Sofia Sans Extra Condensed, digits only), from the asset catalog so the project needs no
// resource or Info.plist entry. About 1.3× the size of the system's at the same width.
let numFont: String? = {
    guard let d = NSDataAsset(name: "NumFont"), let p = CGDataProvider(data: d.data as CFData), let f = CGFont(p) else { return nil }
    CTFontManagerRegisterGraphicsFont(f, nil)
    return f.postScriptName as String?
}()
func num(_ size: CGFloat) -> Font {
    numFont.map { Font.custom($0, fixedSize: size) } ?? Font.system(size: size / 1.3, weight: .semibold).width(.compressed).monospacedDigit()
}

// The one thing to do on a screen: solid ice, dark label.
struct IceButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).foregroundStyle(onIce).lineLimit(1).minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, minHeight: 42)
            .background(Capsule().fill(ice.opacity(configuration.isPressed ? 0.7 : 1)))
    }
}
// Start before the Stryd is there: possible, but quieter.
struct StartButton: ButtonStyle {
    let ready: Bool
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).foregroundStyle(ready ? onIce : Color.white).lineLimit(1).minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, minHeight: 42).padding(.horizontal, 4)
            .background(Capsule().fill((ready ? ice : stone.opacity(0.45)).opacity(configuration.isPressed ? 0.7 : 1)))
    }
}
// A basalt column cropped to its height: ice when it's the one, stone otherwise.
struct StoneBar: View {
    let height: CGFloat
    let lit: Bool
    var body: some View {
        Color.clear.frame(height: height)
            .overlay(alignment: .top) { Image(decorative: lit ? "Ice" : "Rock").resizable().scaledToFill().allowsHitTesting(false) }
            .clipped()
    }
}

extension View {
    // Double Tap (pinch twice, watchOS 11 on Series 9 / Ultra 2 and later) presses this button.
    @ViewBuilder func doubleTapAction() -> some View {
        if #available(watchOS 11.0, *) { self.handGestureShortcut(.primaryAction) } else { self }
    }
}

struct RootView: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        Group {
            if wm.recovering { VStack(spacing: 8) { ProgressView(); Text("Getting your workout back").font(.footnote).multilineTextAlignment(.center) } }
            else if wm.mode == .run { RunView() }
            else if wm.mode == .ride { RideView() }
            else if wm.mode == .swim { SwimView() }
            else if wm.mode == .lift { LiftView() }
            else if let r = wm.demoStart { RaceStart(race: r) }
            else if let s = wm.liftSummary { LiftSummaryView(s: s) }
            else if let s = wm.swimSummary { SwimSummaryView(s: s) }
            else if let s = wm.summary { SummaryView(s: s) }
            else if let a = wm.runAsk { EffortPicker(name: a.name) { wm.sendRunEffort(a, $0) } }
            else { HomeView() }
        }
        // During a workout: a line for a few seconds, over whatever is on.
        .overlay(alignment: .bottom) {
            if wm.running, let n = wm.notice {
                Text(n).font(.caption2).multilineTextAlignment(.center).padding(6).frame(maxWidth: .infinity).background(Color.black.opacity(0.9))
                    .onTapGesture { wm.notice = nil }
            }
        }
        .task {
            #if DEBUG
            if let i = Demo.args.firstIndex(of: "-live") {
                let a = Demo.args
                await wm.requestAuth()
                wm.demoLive(i + 1 < a.count ? a[i + 1] : ""); return
            }
            if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-demoLift") {
                let a = ProcessInfo.processInfo.arguments
                wm.demoLift(i + 1 < a.count ? a[i + 1] : "set"); return
            }
            #endif
            await wm.requestAuth()
        }
    }
}

// MARK: - Home

struct HomeView: View {
    @ObservedObject var ctx = ContextStore.shared
    @ObservedObject var stryd = Stryd.shared
    @ObservedObject var wm = WorkoutManager.shared
    @ObservedObject var link = PhoneLink.shared

    var body: some View {
        NavigationStack {
            List {
                Color.clear.frame(height: WKInterfaceDevice.current().screenBounds.width * 0.45).listRowBackground(Color.clear)   // his face, clear of the first row
                if let n = wm.notice {
                    Button { wm.notice = nil } label: { Text(n).font(.caption2) }
                }
                if link.waiting > 0 {
                    Button { link.pushOutbox(force: true); WKInterfaceDevice.current().play(.click) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(link.waiting) workout\(link.waiting == 1 ? "" : "s") not on iPhone yet").font(.caption2).foregroundStyle(amber)
                            Text("Send now").font(.headline)
                            Text(link.reachable ? "Saved here. Tap to send." : "Saved here. Goes when your iPhone is near.").font(.caption2).foregroundStyle(.secondary)
                            if let p = link.problem { Text("Last try: \(p)").font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(3) }
                        }
                    }
                }
                if let t = ctx.todayWorkout {
                    NavigationLink { StartView(workout: t) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(ctx.runDoneToday ? "Today, done ✓" : "Today").font(.caption2).foregroundStyle(ctx.runDoneToday ? .secondary : ice)
                            Text(t.name).font(.headline)
                            Text("\(t.mins) min · \(t.cat)").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                if let r = ctx.ctx.race {
                    let today = r.date == localDay()
                    NavigationLink { RaceStart(race: r) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(today ? "Race day" : "Race pacer").font(.caption2).foregroundStyle(ice)
                            Text(r.name).font(.headline)
                            Text("Goal \(fmtTime(r.goal))").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                NavigationLink { RunPicker(outdoor: false) } label: { Label("Treadmill", systemImage: "figure.run.treadmill") }
                NavigationLink { RunPicker(outdoor: true) } label: { Label("Outdoor run", systemImage: "figure.run") }
                NavigationLink { StartView(workout: nil) } label: { Label("Free run", systemImage: "bolt.heart.fill") }
                NavigationLink { SwimPicker() } label: { Label("Pool swim", systemImage: "figure.pool.swim") }
                if let l = ctx.todayLift {
                    NavigationLink { ConfirmLift(lift: l) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(ctx.liftDoneToday ? "Strength today, done ✓" : "Strength today").font(.caption2).foregroundStyle(ctx.liftDoneToday ? .secondary : ice)
                            Text(l.name).font(.headline).lineLimit(2)
                            Text("\(l.exercises.count) exercises · ~\(l.mins) min").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                } else {
                    Label("Strength: tap Start under Lift on your iPhone", systemImage: "dumbbell.fill")
                        .font(.caption2).foregroundStyle(.secondary)
                }
                Button { wm.startRide() } label: { Label("Ride HR", systemImage: "heart.fill") }
                Section {
                    StrydRow()
                    Text(ctx.fromPhone ? "CP \(Int(ctx.ctx.cp)) W" : "Open Forge on your iPhone once to load your CP and workouts.")
                        .font(.caption2).foregroundStyle(.secondary)
                    if let age = ctx.planAgeDays, age >= 6 {
                        Text("Plan from \(age) days ago — open Forge on the iPhone when you can to load the next week. Runs still work.")
                            .font(.caption2).foregroundStyle(amber)
                    }
                }
                if let e = wm.error { Text(e).font(.caption2).foregroundStyle(coral) }
            }
            .scrollContentBackground(.hidden)
            .background(alignment: .top) {
                GeometryReader { g in
                    let w = g.size.width * 0.74
                    Image(decorative: "Wolf").resizable().scaledToFit().frame(width: w, height: w)
                        .mask(LinearGradient(colors: [.black, .black, .black, .clear], startPoint: .top, endPoint: .bottom))
                        .mask(LinearGradient(colors: [.clear, .black, .black, .black, .black, .clear], startPoint: .leading, endPoint: .trailing))
                        .frame(maxWidth: .infinity)
                }
                .ignoresSafeArea()
            }
            .navigationTitle("")   // he is the title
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
        case .connected: return ice
        case .connecting, .searching: return amber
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
                        Text("Today").font(.caption2).foregroundStyle(ice)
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
                ForEach(ctx.ctx.workouts.filter { $0.id != ctx.todayRunId }) { w in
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
                Text(outdoor ? "Outdoor · GPS + Stryd" : "Treadmill · Stryd pace").font(.caption2).foregroundStyle(ice)
                if let w = workout {
                    Text("\(w.mins) min · \(w.cat)").font(.caption2).foregroundStyle(.secondary)
                    if !w.desc.isEmpty { Text(w.desc).font(.caption2).multilineTextAlignment(.center) }
                }
                StrydRow().padding(.vertical, 2)
                Button { wm.startRun(workout, outdoor: outdoor) } label: { Label("Start", systemImage: "play.fill") }
                    .buttonStyle(IceButton())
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
                    .buttonStyle(IceButton())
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
        if wm.holding {
            StrydCheck()
        } else {
            TabView(selection: $page) {
                ControlsView().tag(0)
                if wm.race != nil { RaceMetrics().tag(1) } else { RunMetrics().tag(1) }
                if !wm.steps.isEmpty { RunStepsView().tag(2) }
            }
            .onAppear { page = 1 }
        }
    }
}

// The race, or a two-mile practice of its pace (treadmill or outside) to learn the screen before race day.
struct RaceStart: View {
    let race: RacePlan
    @ObservedObject var wm = WorkoutManager.shared
    var body: some View {
        let watts = race.goal > 0 && race.eff > 0 ? RacePacer.round(race.dist / race.goal / race.eff) : 0
        ScrollView {
            VStack(spacing: 8) {
                Text(race.name).font(.headline)
                if let way = ["go": "Going for it", "steady": "Steady", "safe": "Safe"][race.way ?? ""] { Text(way).font(.callout.weight(.semibold)).foregroundStyle(ice) }
                Text("Goal \(fmtTime(race.goal)) · \(fmtPace(race.dist / race.goal)) /mi · about \(watts) W").font(.caption2).multilineTextAlignment(.center).foregroundStyle(.secondary)
                if race.old { Text("More than a week old. Open Forge on your iPhone first, so it knows how fit you are now.").font(.caption2).multilineTextAlignment(.center).foregroundStyle(.orange) }
                StrydRow().padding(.vertical, 2)
                Button { wm.startRun(nil, outdoor: true, race: race) } label: { Label("Race", systemImage: "flag.checkered") }.buttonStyle(IceButton())
                Text(race.today == nil ? "Practice 2 miles at race pace" : "Practice 2 miles at today’s race pace").font(.caption2).foregroundStyle(.secondary)
                HStack {
                    Button { wm.startRun(nil, outdoor: false, race: practice) } label: { Image(systemName: "figure.run.treadmill") }.accessibilityLabel("Practice on the treadmill")
                    Button { wm.startRun(nil, outdoor: true, race: practice) } label: { Image(systemName: "figure.run") }.accessibilityLabel("Practice outside")
                }
                Text("At each \(race.unit ?? 1609 > 1500 ? "mile" : "km") marker tap the flag: it corrects the distance.").font(.caption2).multilineTextAlignment(.center).foregroundStyle(.secondary)
            }
        }
        .defaultScrollAnchor(demoAnchor)
        .onAppear { Stryd.shared.start() }
    }
    var practice: RacePlan {
        let d = 2 * 1609.344
        return RacePlan(name: "\(race.name) pace practice", dist: d, goal: (race.today ?? race.goal) * d / race.dist, eff: race.eff, cp: race.cp, tau: race.tau, hrMax: race.hrMax, date: nil, unit: 1609.344, rehearsal: true)
    }
}

// The race screen: finish time and where he stands on top, the power to hold in the middle, the marker button below.
struct RaceMetrics: View {
    @ObservedObject var wm = WorkoutManager.shared
    var body: some View {
        let o = wm.pace, p = wm.power3
        VStack(spacing: 2) {
            HStack(alignment: .top, spacing: 4) {
                VStack(alignment: .leading, spacing: -2) {
                    Text(o?.done == true ? "TIME" : "FINISH").font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
                    Text(fmtTime(o?.done == true ? (wm.raceFinish ?? 0) : Double(o?.proj ?? Int(wm.race?.goal ?? 0))))
                        .font(num(32)).lineLimit(1).minimumScaleFactor(0.7)
                }
                Spacer(minLength: 2)
                VStack(alignment: .trailing, spacing: -2) {
                    let g = o?.gap ?? 0
                    Text(g >= 0 ? "AHEAD" : "BEHIND").font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
                    Text(fmtGap(g)).font(num(32))
                        .foregroundStyle(g >= -3 ? ice : g >= -20 ? amber : coral).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            ZStack {
                RoundedRectangle(cornerRadius: 4).fill(color.opacity(0.28))
                RoundedRectangle(cornerRadius: 4).stroke(color, lineWidth: 3)
                VStack(spacing: 0) {
                    Text(wm.raceNote ?? word).font(.system(size: 15, weight: .heavy)).foregroundStyle(wm.raceNote == nil ? color : amber)
                        .lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 6)
                    Text(p.map(String.init) ?? "--").font(num(62)).minimumScaleFactor(0.5)
                        .accessibilityLabel("\(p.map(String.init) ?? "no") watts")
                    if let o = o, !o.done {
                        Text("\(o.lo)–\(o.hi) W").font(.system(size: 15, weight: .semibold).monospacedDigit())
                    } else if o?.done == true {
                        Text("Tap End at the line").font(.system(size: 13, weight: .semibold))
                    }
                }
            }
            .frame(maxHeight: .infinity)
            HStack(spacing: 2) {
                Metric(value: wm.hr.map(String.init) ?? "--", unit: "♥", color: coral)
                Metric(value: fmtPace(wm.paceSpeed), unit: "/mi", color: .primary)
                Metric(value: String(format: "%.2f", (o?.left ?? wm.race?.dist ?? 0) / wm.raceUnit), unit: wm.raceUnit > 1500 ? "mi left" : "km left", color: .primary)
                Button { wm.atMarker() } label: {
                    VStack(spacing: 0) {
                        Image(systemName: "flag.fill").font(.system(size: 13, weight: .bold))
                        Text(wm.nearMark.map { "\(wm.raceUnitName) \($0)" } ?? "–").font(.system(size: 10, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .frame(width: 44, height: 34).background(RoundedRectangle(cornerRadius: 4).fill(ice.opacity(wm.nearMark == nil ? 0.15 : 0.45)))
                }
                .buttonStyle(.plain).doubleTapAction()
                .accessibilityLabel("At the marker")
            }
        }
        .padding(.horizontal, 4)
        .overlay { if wm.paused { PausedOverlay() } }
    }
    var word: String {
        guard let o = wm.pace else { return "HOLD" }
        if o.done { return "TO THE LINE" }
        return o.state == "push" ? "▲ PUSH" : o.state == "ease" ? "▼ EASE OFF" : "HOLD"
    }
    var color: Color {
        switch wm.pace?.state ?? "hold" { case "push": return amber; case "ease": return coral; default: return ice }
    }
    func fmtGap(_ g: Int) -> String { let a = abs(g); return a >= 60 ? String(format: "%d:%02d", a / 60, a % 60) : "\(a) s" }
}

// Before every run (Korey: "a Stryd pop before starting run on watch to show it's connected"): the pod's state, live
// watts once data flows, and Start. Nothing is timed or recorded until Start (the workout session is only prepared).
struct StrydCheck: View {
    @ObservedObject var wm = WorkoutManager.shared
    @ObservedObject var stryd = Stryd.shared

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            let ok = stryd.state == .connected && ctx.date.timeIntervalSince(stryd.lastData) < 3
            let bad = stryd.state == .bluetoothOff
            ScrollView {
                VStack(spacing: 6) {
                    Text(wm.race.map { "\($0.name) · goal \(fmtTime($0.goal))" } ?? wm.workout?.name ?? "Free run").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                    Image(systemName: ok ? "checkmark.circle.fill" : bad ? "exclamationmark.triangle.fill" : "antenna.radiowaves.left.and.right")
                        .font(.system(size: 34))
                        .foregroundStyle(ok ? ice : bad ? coral : amber)
                        .symbolEffect(.pulse, isActive: !ok && !bad)
                    Text(title(ok)).font(.headline).multilineTextAlignment(.center)
                    Text(detail(ok)).font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Button { wm.startHeld() } label: {
                        Label(wm.race != nil ? (ok ? "Start race" : "Start without Stryd") : ok ? "Start run" : "Start without Stryd", systemImage: "play.fill")
                    }
                    .buttonStyle(StartButton(ready: ok))
                    .doubleTapAction()
                    Button("Cancel") { wm.cancelHeld() }.font(.caption2)
                }
            }
            .onChange(of: ok) { _, v in if v { WKInterfaceDevice.current().play(.success) } }
        }
    }

    func title(_ ok: Bool) -> String {
        if ok { return "Stryd connected" }
        switch stryd.state {
        case .connected: return "Stryd connected — no data yet"
        case .connecting: return "Connecting to Stryd…"
        case .bluetoothOff: return "Bluetooth is off"
        default: return "Looking for your Stryd…"
        }
    }
    func detail(_ ok: Bool) -> String {
        let place = wm.outdoor ? "Outdoor · GPS + Stryd" : "Treadmill · Stryd pace"
        if ok {
            let w = stryd.power.map { "\($0) W" } ?? "– W"
            let c = stryd.cadence.map { " · \($0) spm" } ?? ""
            return "\(stryd.name.isEmpty ? "Stryd" : stryd.name) · \(w)\(c)\n\(place)"
        }
        switch stryd.state {
        case .connected: return "Take a few steps — power shows here when it comes in."
        case .bluetoothOff: return "Turn Bluetooth on: Settings → Bluetooth."
        case .connecting: return "\(stryd.name.isEmpty ? "Stryd" : stryd.name) — keep it close to the watch."
        default: return "Tap the pod or take a few steps to wake it."
        }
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
            HStack(spacing: 4) {
                if !wm.paused {   // the paused screen has Resume (and the Double Tap) instead
                    Button { wm.pause() } label: {
                        Image(systemName: "pause.fill").font(.system(size: 11, weight: .bold))
                            .frame(width: 30, height: 20).background(Capsule().fill(Color.white.opacity(0.16)))
                    }
                    .buttonStyle(.plain).foregroundStyle(.white)
                    .doubleTapAction()
                    .accessibilityLabel("Pause run")
                }
                if let s = step {
                    // "3/9 Threshold   4:12" — which step you're on, of how many, and (big — Korey: "time left in current
                    // interval on watch screen") its time left, yellow in the last 10 s; swipe left for the list.
                    let left = max(0, s.start + s.d - wm.elapsed)
                    VStack(alignment: .leading, spacing: -1) {
                        Text("\(wm.stepIndex + 1)/\(wm.steps.count)").font(.system(size: 11, weight: .bold).monospacedDigit()).foregroundStyle(ice)
                        Text(s.label.isEmpty ? "Step" : s.label).font(.system(size: 11, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6)
                    }
                    Spacer(minLength: 2)
                    Text(fmtTime(left)).font(num(30))
                        .foregroundStyle(left <= 10 ? amber : Color.primary)
                        .lineLimit(1).minimumScaleFactor(0.7)
                        .accessibilityLabel("\(fmtTime(left)) left in this interval")
                } else {
                    Text(wm.finishedPlan ? "Plan done — cool down" : fmtTime(wm.elapsed)).font(.caption2.monospacedDigit())
                    Spacer()
                }
            }
            ZStack {
                RoundedRectangle(cornerRadius: 4).fill(band.opacity(0.28))
                RoundedRectangle(cornerRadius: 4).stroke(band, lineWidth: 3)
                VStack(spacing: 0) {
                    if let n = upcoming {
                        // Last 10 s of a step: what's next and its range, so you can match it the moment it starts.
                        Text("NEXT \(Int((n.from * (1 - runBand)).rounded()))–\(Int((n.from * (1 + runBand)).rounded())) W")
                            .font(.system(size: 13, weight: .heavy).monospacedDigit()).foregroundStyle(amber)
                            .lineLimit(1).minimumScaleFactor(0.7)
                            .accessibilityLabel("Next interval \(n.label), \(Int(n.from.rounded())) watts")
                    } else if let c = wm.cue, wm.target != nil {
                        // A ramp's speed change (warm-up building, cool-down easing off): 4 s, with the wrist tap.
                        Text(c).font(.system(size: 13, weight: .heavy)).foregroundStyle(amber)
                            .lineLimit(1).minimumScaleFactor(0.7)
                    } else if wm.target != nil {
                        Text(stateText).font(.system(size: 13, weight: .heavy)).foregroundStyle(band)
                    }
                    // Tap the number: live / 5 s / 10 s average (shown after the range).
                    Text(p.map(String.init) ?? "--").font(num(84)).padding(.vertical, -9)
                        .lineLimit(1).minimumScaleFactor(0.5)
                        .contentShape(Rectangle()).onTapGesture { wm.cyclePowerWindow() }
                        .accessibilityLabel("\(p.map(String.init) ?? "no") watts, \(wm.powerWindow <= 1 ? "live" : "\(wm.powerWindow) second average")")
                        .accessibilityAddTraits(.isButton).accessibilityHint("Changes the averaging")
                    if let t = wm.target {
                        (Text("\(Int((t * (1 - runBand)).rounded()))–\(Int((t * (1 + runBand)).rounded())) W").font(.system(size: 15, weight: .semibold).monospacedDigit())
                         + Text("  \(wm.powerLabel)").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary))
                        BandBar(power: p.map(Double.init), target: t).frame(height: 10).padding(.horizontal, 10).padding(.top, 3)
                    } else {
                        Text(p == nil ? (stryd.state == .connected ? "W" : "No Stryd") : "Z\(zone.n) \(zone.name) · \(wm.powerLabel)")
                            .font(.caption2.bold()).foregroundStyle(p == nil ? .secondary : zone.color)
                    }
                }
            }
            .frame(maxHeight: .infinity)
            HStack {
                Metric(value: wm.hr.map(String.init) ?? "--", unit: "♥", color: coral)
                Metric(value: fmtPace(wm.paceSpeed), unit: "/mi", color: .primary)
                Metric(value: fmtMiles(wm.distance), unit: "mi", color: .primary)
            }
        }
        .padding(.horizontal, 4)
        .overlay { if wm.paused { PausedOverlay() } }
    }

    /// The next step, during the last 10 s of the current one (none after the last step).
    var upcoming: LiveStep? {
        guard !wm.steps.isEmpty, !wm.finishedPlan, wm.stepIndex + 1 < wm.steps.count else { return nil }
        let s = wm.steps[wm.stepIndex]
        let left = s.start + s.d - wm.elapsed
        return left > 0 && left <= 10 ? wm.steps[wm.stepIndex + 1] : nil
    }
    var stateText: String {
        switch wm.targetState { case .inZone: return "IN ZONE"; case .under: return "▲ PUSH"; case .over: return "▼ EASE OFF" }
    }
    var stateColor: Color {
        switch wm.targetState { case .inZone: return ice; case .under: return amber; case .over: return coral }
    }
}

// Swipe left from the run screen: every step of the workout — the current one lit with its time left, done ones
// faded, the rest with their length and target — kept scrolled to the current step.
struct RunStepsView: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        let cur = wm.finishedPlan ? wm.steps.count : wm.stepIndex
        let left = wm.steps.dropFirst(cur + 1).count
        ScrollViewReader { proxy in
            List {
                Section(header: Text(wm.finishedPlan ? "All steps done" : "Step \(cur + 1) of \(wm.steps.count) · \(left) to go")) {
                    ForEach(Array(wm.steps.enumerated()), id: \.offset) { i, s in
                        StepRow(step: s, index: i, current: i == cur, done: i < cur, left: s.start + s.d - wm.elapsed)
                            .id(i)
                            .listRowBackground(RoundedRectangle(cornerRadius: 4).fill(i == cur ? ice.opacity(0.35) : Color(white: 0.13)))
                    }
                }
            }
            .onAppear { proxy.scrollTo(max(0, cur - 1), anchor: .top) }
            .onChange(of: wm.stepIndex) { _, i in withAnimation { proxy.scrollTo(max(0, i - 1), anchor: .top) } }
        }
    }
}

struct StepRow: View {
    let step: LiveStep
    let index: Int
    let current: Bool
    let done: Bool
    let left: Double
    var body: some View {
        HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 2).fill(Zones.of(step.pct).color).frame(width: 4)
            VStack(alignment: .leading, spacing: 0) {
                Text(step.label.isEmpty ? "Step \(index + 1)" : step.label).font(.caption.bold()).lineLimit(1)
                Text(step.to != step.from ? "\(Int(step.from))→\(Int(step.to)) W" : "\(Int(step.from)) W")
                    .font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
            }
            Spacer(minLength: 2)
            Text(current ? fmtTime(left) : fmtTime(step.d)).font((current ? Font.body.bold() : Font.caption).monospacedDigit())
            if done { Image(systemName: "checkmark").font(.caption2).foregroundStyle(ice) }
        }
        .opacity(done ? 0.45 : 1)
    }
}

// Paused (header ⏸, Double Tap, the controls page or the phone): the run's clock, distance and steps stop.
struct PausedOverlay: View {
    @ObservedObject var wm = WorkoutManager.shared
    @State private var confirm = false
    var body: some View {
        VStack(spacing: 6) {
            Text("PAUSED").font(.headline).foregroundStyle(amber)
            Text(fmtTime(wm.elapsed)).font(.title3.monospacedDigit())
            Button { wm.resume() } label: { Label("Resume", systemImage: "play.fill") }
                .buttonStyle(IceButton())
                .doubleTapAction()
            Button("End run", role: .destructive) { confirm = true }.font(.caption2)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.black.opacity(0.88))
        .confirmationDialog("End this run?", isPresented: $confirm) {
            Button("End run", role: .destructive) { wm.end() }
            Button("Keep going", role: .cancel) {}
        }
    }
}

// Where the shown power sits against the ±8 % target band (green), on a scale of target ±20 %.
struct BandBar: View {
    let power: Double?
    let target: Double
    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            let x = { (v: Double) -> Double in min(w, max(0, (v / self.target - 0.8) / 0.4 * w)) }
            ZStack(alignment: .leading) {
                Capsule().fill(Color.white.opacity(0.15))
                Capsule().fill(ice.opacity(0.55)).frame(width: x(target * (1 + runBand)) - x(target * (1 - runBand))).offset(x: x(target * (1 - runBand)))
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
            .tint(amber)
            Button(role: .destructive) { confirm = true } label: { Label("End", systemImage: "xmark") }
            StrydRow()
        }
        .confirmationDialog("End this run?", isPresented: $confirm) {
            Button("End run", role: .destructive) { wm.end() }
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
            Text(wm.feedLabel).font(.caption2.bold()).foregroundStyle(ice)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(wm.hr.map(String.init) ?? "--").font(num(76)).lineLimit(1).minimumScaleFactor(0.6)
                Image(systemName: "heart.fill").foregroundStyle(coral)
            }
            Text(link.reachable ? "Sending to iPhone" : "Open Forge on iPhone").lineLimit(1).minimumScaleFactor(0.7)
                .font(.caption2).foregroundStyle(link.reachable ? ice : amber)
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
    @State private var trash = false
    @State private var prog: [(String, Bool?)] = []   // vs earlier runs, worked out once (before this one is saved)

    // Korey: "an overview screen of distance, average power, heart rate and mile pace with a check to upload and
    // trash can to discard run". ✓ saves it to Apple Health and sends it to Forge on the iPhone; 🗑 keeps nothing.
    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Text(s.name).font(.headline).lineLimit(2).multilineTextAlignment(.center)
                Grid(horizontalSpacing: 6, verticalSpacing: 6) {
                    if let r = s.race, let f = s.finish {
                        GridRow { tile(fmtTime(f), "finish"); tile(fmtTime(r.goal), f <= r.goal ? "goal ✓" : "goal") }
                    }
                    GridRow { tile(String(format: "%.2f", s.miles), "miles"); tile(fmtPace(s.speed), "/mi pace") }
                    GridRow { tile(s.avgPower.map(String.init) ?? "--", "avg W"); tile(s.avgHr.map(String.init) ?? "--", "avg ♥") }
                    GridRow { SumTile(v: s.kcal.map(String.init) ?? "--", k: "kcal", c: amber); tile(fmtTime(s.time), "time") }
                }
                HStack(spacing: 14) {
                    Button { trash = true } label: { Image(systemName: "trash.fill").font(.title3) }
                        .tint(coral).accessibilityLabel("Discard run")
                    Button { wm.keepRun(true, ask: true) } label: { Image(systemName: "checkmark") }
                        .buttonStyle(IceButton()).accessibilityLabel("Save run")
                }
                .padding(.top, 2)
                if let at = wm.autoSaveAt {
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in
                        Text("Saves by itself in \(fmtTime(max(0, at.timeIntervalSince(ctx.date))))")
                            .font(.caption2.monospacedDigit()).foregroundStyle(ice)
                    }
                }
                Text("✓ saves to Apple Health and sends it to Forge on your iPhone").font(.system(size: 10))
                    .foregroundStyle(.secondary).multilineTextAlignment(.center)
                if let z = s.inZone { row(s.race == nil ? "On target ±8%" : "On pace ±3%", "\(z)%") }
                if let u = s.under, let o = s.over { row("Under / over", "\(u)% / \(o)%") }
                if let d = s.drift { row("HR drift", String(format: "%+.1f%%", d)) }
                if !prog.isEmpty {
                    Text("PROGRESS").font(.system(size: 11, weight: .bold)).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 2)
                    ForEach(prog.indices, id: \.self) { i in
                        Text(prog[i].0).font(.caption2.bold())
                            .foregroundStyle(prog[i].1 == true ? ice : prog[i].1 == false ? amber : .secondary)
                            .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .onAppear { if prog.isEmpty { prog = RunHistory.progress(s) } }
        .defaultScrollAnchor(demoAnchor)
        .onChange(of: trash) { _, asking in wm.autoSave(asking ? 600 : nil) }      // it doesn't save itself while he decides
        .confirmationDialog("Discard this run?", isPresented: $trash) {
            Button("Discard", role: .destructive) { wm.keepRun(false) }
            Button("Keep it", role: .cancel) {}
        } message: { Text("It won't be saved to Apple Health or sent to Forge.") }
    }

    func tile(_ v: String, _ k: String) -> some View {
        VStack(spacing: 0) {
            Text(v).font(num(32)).minimumScaleFactor(0.6).lineLimit(1)
            Text(k).font(.system(size: 10)).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 4)
        .background(RoundedRectangle(cornerRadius: 4).fill(Color(white: 0.14)))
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
            ForEach((ctx.ctx.swims ?? []).filter { $0.id != ctx.todaySwimId }) { w in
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
            if today { Text("Today").font(.caption2).foregroundStyle(ice) }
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
                    .buttonStyle(IceButton())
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
                    RoundedRectangle(cornerRadius: 4).fill((s.isRest ? stone : ice).opacity(0.25))
                    VStack(spacing: 0) {
                        if s.isRest {
                            Text(fmtTime(max(0, s.s - (wm.elapsed - wm.swimStepStartT)))).font(num(62)).lineLimit(1).minimumScaleFactor(0.6)
                            Text("then \(nextLabel)").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                        } else {
                            let left = max(0, wm.swimNeed(s) - (wm.swimDist - wm.swimStepStartDist))
                            Text("\(Int(left))").font(num(62)).lineLimit(1).minimumScaleFactor(0.6)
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
                    Text("\(Int(wm.swimDist))").font(num(72)).lineLimit(1).minimumScaleFactor(0.6)
                    Text("\(unit) · \(lengths) lengths").font(.caption2).foregroundStyle(.secondary)
                }
                .frame(maxHeight: .infinity)
            }
            HStack {
                Metric(value: "\(Int(wm.swimDist))", unit: unit, color: .primary)
                Metric(value: fmtTime(wm.elapsed), unit: "time", color: .primary)
                Metric(value: wm.hr.map(String.init) ?? "--", unit: "♥", color: coral)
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
                Button { wm.nextSwimStep() } label: { Label("Next step", systemImage: "forward.fill") }.tint(ice)
            }
            Button { wm.paused ? wm.resume() : wm.pause() } label: {
                Label(wm.paused ? "Resume" : "Pause", systemImage: wm.paused ? "play.fill" : "pause.fill")
            }
            .tint(amber)
            Button { WKInterfaceDevice.current().enableWaterLock() } label: { Label("Water Lock", systemImage: "drop.fill") }
            Button(role: .destructive) { confirm = true } label: { Label("End", systemImage: "xmark") }
        }
        .confirmationDialog("End this swim?", isPresented: $confirm) {
            Button("End and save", role: .destructive) { wm.end() }
            Button("Keep going", role: .cancel) {}
        }
    }
}

// How hard the whole session was, 1–10: turn the crown (or − / +), then Save.
struct EffortPicker: View {
    let name: String
    let done: (Effort?) -> Void
    @State private var v = 6.0
    @State private var touched = false
    @FocusState private var crown: Bool
    static let words = ["", "Barely moving", "Very easy", "Easy", "Comfortable", "Some work", "Working", "Hard", "Very hard", "Nearly all out", "Everything I had"]

    var body: some View {
        let n = max(1, min(10, Int(v.rounded())))
        VStack(spacing: 3) {
            Text("How hard was it?").font(.footnote.bold()).lineLimit(1).minimumScaleFactor(0.8)
            HStack(spacing: 0) {
                step("minus", "Easier") { v = Double(max(1, n - 1)) }
                Text("\(n)").font(num(64)).padding(.vertical, -9).lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity)
                step("plus", "Harder") { v = Double(min(10, n + 1)) }
            }
            // Which workout it's about, until he starts choosing.
            Text(touched || name.isEmpty ? EffortPicker.words[n] : name).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
            HStack(alignment: .bottom, spacing: 2) { ForEach(1...10, id: \.self) { i in StoneBar(height: CGFloat(3 + i * 2), lit: i <= n) } }
                .accessibilityHidden(true)
            Button { done(.rpe(n)) } label: { Text("Save") }.buttonStyle(IceButton()).doubleTapAction()
            HStack {
                Button("Couldn’t finish") { done(.failed) }
                Spacer(minLength: 4)
                Button("Skip") { done(nil) }
            }
            .buttonStyle(.plain).font(.system(size: 13)).foregroundStyle(.secondary).frame(minHeight: 24)
        }
        .dynamicTypeSize(...DynamicTypeSize.large)      // it all has to fit one small screen
        .focusable().focused($crown).focusEffectDisabled()
        .onChange(of: n) { _, _ in touched = true }
        .digitalCrownRotation($v, from: 1, through: 10, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        .onAppear { crown = true }
        .accessibilityElement(children: .contain).accessibilityLabel("Effort \(n) of 10, \(EffortPicker.words[n])")
    }
    private func step(_ icon: String, _ label: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.title3).frame(width: 40, height: 40).contentShape(Rectangle()) }.buttonStyle(.plain).foregroundStyle(ice).accessibilityLabel(label)
    }
}

struct SwimSummaryView: View {
    let s: SwimSummary
    @ObservedObject var wm = WorkoutManager.shared
    @State private var ask = false

    var body: some View {
        // In place of the overview, not a sheet: a small watch has no room for a sheet's close button over the picker.
        if ask { EffortPicker(name: s.name) { e in if let e = e { wm.sendSwimEffort(s, e) } else { ask = false } } } else { overview }
    }
    private var overview: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text(s.name).font(.headline)
                row("Distance", "\(Int(s.distance)) \(s.unit)")
                row("Time", fmtTime(s.time))
                if s.distance > 0 { row("Pace", "\(fmtSwimPace(s.time / s.distance * 100)) /100\(s.unit)") }
                if let h = s.avgHr { row("Avg HR", "\(h) bpm") }
                if s.stepsTotal > 0 { row("Set", "\(s.stepsDone) of \(s.stepsTotal)") }
                Button { ask = true } label: { Text("How hard was it?") }.buttonStyle(IceButton()).padding(.top, 4)
                Text("Saved to Apple Health. Forge on your iPhone moves your swim level from your answer.").font(.caption2).foregroundStyle(.secondary)
                Button("Skip") { wm.sendSwimEffort(s, nil) }.font(.caption2)
            }
        }
    }

    func row(_ k: String, _ v: String) -> some View {
        HStack { Text(k).foregroundStyle(.secondary); Spacer(); Text(v).bold().monospacedDigit() }.font(.footnote)
    }
}


// MARK: - Strength

func fmtW(_ w: Double) -> String { w == w.rounded() ? String(Int(w)) : String(format: "%.1f", w) }

struct ConfirmLift: View {
    let lift: LiftWorkout
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text(lift.name).font(.headline)
                Text("~\(lift.mins) min · the clock runs from Start; rest starts when you finish a set").font(.caption2).foregroundStyle(.secondary)
                ForEach(Array(lift.exercises.enumerated()), id: \.offset) { i, ex in
                    let sets = lift.sets.filter { $0.e == i && !$0.isWarm }
                    VStack(alignment: .leading, spacing: 0) {
                        Text(ex.name).font(.footnote.bold())
                        if let f = sets.first {
                            Text("\(sets.count) × \(f.reps)\(ex.timed ? " s" : "")\(ex.bw ? "" : " · \(fmtW(f.w)) \(ex.unit)")")
                                .font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                Button { wm.startLift(lift) } label: { Label("Start", systemImage: "play.fill") }
                    .buttonStyle(IceButton()).padding(.top, 4)
            }
        }
    }
}

struct LiftView: View {
    @State private var page = 1
    @ObservedObject var wm = WorkoutManager.shared
    var body: some View {
        TabView(selection: $page) {
            LiftControls().tag(0)
            LiftMain().tag(1)
        }
        // On the whole screen, so it stays when the rest runs out meanwhile.
        .sheet(item: $wm.miss) { MissedView(m: $0) }
    }
}

struct LiftMain: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        if let end = wm.restEnd {
            RestPanel(end: end)
        } else if let s = wm.liftSet, let ex = wm.liftExercise(s) {
            SetPanel(s: s, ex: ex)
        } else {
            VStack(spacing: 5) {
                LiftHeader(label: "Done", color: ice)
                Label("All \(wm.liftDone.filter { !$0.warm }.count) sets done", systemImage: "checkmark.circle.fill")
                    .font(.footnote.bold()).foregroundStyle(ice).frame(maxWidth: .infinity, alignment: .leading)
                LeftRow()
                Spacer(minLength: 0)
                Button { wm.end() } label: { Label("Finish", systemImage: "flag.checkered") }.buttonStyle(IceButton())
            }
        }
    }
}

// Top line of every strength screen: what it is, the total workout time since the start, heart rate.
struct LiftHeader: View {
    let label: String
    let color: Color
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            HStack(spacing: 4) {
                Text(label).font(.caption2.bold()).foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.7)
                Spacer(minLength: 2)
                HStack(spacing: 2) {
                    Image(systemName: "stopwatch").font(.system(size: 9))
                    Text(fmtTime(wm.liftClock(at: ctx.date))).monospacedDigit()
                }
                .font(.caption2.bold()).foregroundStyle(.white)
                Text(wm.hr.map { "♥\($0)" } ?? "♥--").font(.caption2.monospacedDigit()).foregroundStyle(coral)
            }
        }
    }
}

// The set to do now (Korey: "cleaner with weight selection and rep selection"): two big tiles, weight and reps.
// Tap one, turn the Digital Crown: one click = one weight step / one rep (5 s on a timed hold). Done starts the rest.
struct SetPanel: View {
    let s: LiftSet
    let ex: LiftExercise
    @ObservedObject var wm = WorkoutManager.shared
    enum Field { case weight, reps }
    @State private var field: Field = .weight
    @State private var crown = 0.0
    @State private var applied = 0
    @FocusState private var crownFocus: Bool

    var body: some View {
        let f: Field = ex.bw ? .reps : field
        VStack(spacing: 4) {
            LiftHeader(label: wm.setLabel(wm.liftIdx), color: s.isWarm ? amber : ice)
            Text(ex.name).font(.footnote.bold()).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, alignment: .leading)
            if s.isWarm, let t = wm.workingTarget(s) {
                Text("Light — working sets \(ex.bw ? "" : "\(fmtW(t.w)) × ")\(t.reps)").font(.system(size: 10)).foregroundStyle(amber)
                    .lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 5) {
                if !ex.bw { tile(fmtW(s.w), ex.unit, on: f == .weight) { field = .weight; crownFocus = true } }
                tile("\(s.reps)", ex.timed ? "sec" : "reps", on: f == .reps) { field = .reps; crownFocus = true }
            }
            Text(ex.bw ? "Turn the crown to change" : "Tap one, turn the crown").font(.system(size: 10)).foregroundStyle(.secondary)
            Button { wm.completeSet() } label: { Label("Done", systemImage: "checkmark") }
                .buttonStyle(IceButton())
        }
        .padding(.horizontal, 2)
        .focusable(true)
        .focusEffectDisabled()
        .focused($crownFocus)
        .onAppear { crownFocus = true }
        .digitalCrownRotation($crown, from: -100_000, through: 100_000, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        .onChange(of: crown) { _, v in
            let n = Int(v.rounded()), d = n - applied
            guard d != 0 else { return }
            applied = n
            for _ in 0..<min(abs(d), 20) {
                if f == .weight { wm.bumpWeight(d > 0 ? 1 : -1, haptic: false) } else { wm.bumpReps(d > 0 ? 1 : -1, haptic: false) }
            }
        }
        .onChange(of: wm.liftIdx) { _, _ in field = .weight }
    }

    private func tile(_ v: String, _ unit: String, on: Bool, tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            VStack(spacing: -2) {
                Text(v).font(num(50)).minimumScaleFactor(0.5).lineLimit(1).padding(.vertical, -5)
                Text(unit).font(.system(size: 10)).foregroundStyle(on ? ice : .secondary)
            }
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(RoundedRectangle(cornerRadius: 4).fill(on ? ice.opacity(0.2) : Color.white.opacity(0.08)))
            .overlay(RoundedRectangle(cornerRadius: 4).stroke(on ? ice : Color.clear, lineWidth: 2))
        }
        .buttonStyle(.plain)
    }
}

// After a set: how many more he could have done — 0, 1, 2, 3+ — or Missed: couldn't do them all, then how many he got.
// (Korey: "ask how many more reps could have been done in a one, two, 3+ format … if I couldn't do all the reps have the
// app learn from how many I did".) The next sets follow at once; no answer counts as 2 left. Nothing after a warm-up or jumps.
struct LeftRow: View {
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        if let d = wm.askSet {
            let t = wm.askTimed
            VStack(spacing: 2) {
                Text(t ? "How much longer?" : "How many more could you do?").font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                HStack(alignment: .bottom, spacing: 3) {
                    if (d.goal ?? d.reps) > (t ? 5 : 1) { cell(d.goal.map { "\(d.reps)/\($0)" } ?? "Missed", on: d.goal != nil, step: 0, small: true) { wm.askMissed() } }
                    ForEach(0..<4, id: \.self) { k in
                        cell((t ? ["0s", "5s", "10s", "15s+"] : ["0", "1", "2", "3+"])[k], on: d.goal == nil && d.left == k, step: k + 1, small: t) { wm.answer(k) }
                    }
                }
            }
        }
    }

    private func cell(_ s: String, on: Bool, step: Int, small: Bool, tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            VStack(spacing: 1) {
                Text(s).font(small ? .system(size: 11, weight: .semibold) : num(22)).lineLimit(1).minimumScaleFactor(0.6).foregroundStyle(on ? ice : .white)
                StoneBar(height: CGFloat(5 + step * 5), lit: on)
            }
            .frame(maxWidth: .infinity, minHeight: 42, alignment: .bottom).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// Missed: how many he got, with the Digital Crown.
struct MissedView: View {
    let m: WorkoutManager.Miss
    @ObservedObject var wm = WorkoutManager.shared
    @State private var got = 0.0
    @FocusState private var focus: Bool

    private var by: Int { m.timed ? 5 : 1 }
    private var most: Int { max(by, m.planned - by) }
    private var n: Int { max(by, min(most, Int(got.rounded()))) }

    var body: some View {
        VStack(spacing: 4) {
            Text("How many did you get?").font(.footnote.bold()).lineLimit(1).minimumScaleFactor(0.7)
            HStack(spacing: 8) {
                Button { got = Double(max(by, n - by)) } label: { Image(systemName: "minus") }.buttonStyle(.borderless).frame(width: 36, height: 44)
                VStack(spacing: -2) {
                    Text("\(n)").font(num(56)).lineLimit(1).minimumScaleFactor(0.6)
                    Text("of \(m.planned)\(m.timed ? " s" : "")").font(.system(size: 11)).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                Button { got = Double(min(most, n + by)) } label: { Image(systemName: "plus") }.buttonStyle(.borderless).frame(width: 36, height: 44)
            }
            Button { wm.answer(0, got: n, for: m); wm.miss = nil } label: { Text("Save") }.buttonStyle(IceButton())
        }
        .focusable(true).focusEffectDisabled().focused($focus)
        .digitalCrownRotation($got, from: Double(by), through: Double(max(most, 2 * by)), by: Double(by), sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        .onAppear { got = Double(most); focus = true }
    }
}

// Rest: started by itself after Done; taps in the last 3 s and an alert when it's over.
struct RestPanel: View {
    let end: Date
    @ObservedObject var wm = WorkoutManager.shared

    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.5)) { ctx in
            let left = max(0, end.timeIntervalSince(ctx.date))
            VStack(spacing: 3) {
                LiftHeader(label: "Rest", color: ice)
                HStack(alignment: .center, spacing: 4) {
                    Button { wm.addRest(30) } label: { Text("+30s").font(.system(size: 12, weight: .semibold)) }
                        .buttonStyle(.borderless).foregroundStyle(ice).frame(width: 40)
                    Text(fmtTime(left)).font(num(56)).padding(.vertical, -8)
                        .frame(maxWidth: .infinity).minimumScaleFactor(0.7)
                    Button { wm.skipRest() } label: { Text("Skip").font(.system(size: 12, weight: .semibold)) }
                        .buttonStyle(.borderless).foregroundStyle(ice).frame(width: 40)
                }
                ProgressView(value: wm.restFor > 0 ? min(1, max(0, 1 - left / wm.restFor)) : 1).tint(ice)
                if let n = wm.liftSet, let ex = wm.liftExercise(n) {
                    Text("Next: \(ex.name)\(ex.bw ? "" : " · \(fmtW(n.w))") × \(n.reps)").font(.system(size: 11)).lineLimit(1).minimumScaleFactor(0.7)
                }
                Spacer(minLength: 0)
                LeftRow()
            }
        }
    }
}

struct LiftControls: View {
    @ObservedObject var wm = WorkoutManager.shared
    @State private var confirm = false

    var body: some View {
        VStack(spacing: 8) {
            TimelineView(.periodic(from: .now, by: 1)) { ctx in Text(fmtTime(wm.liftClock(at: ctx.date))).font(.title3.monospacedDigit()) }
            Button { wm.paused ? wm.resume() : wm.pause() } label: {
                Label(wm.paused ? "Resume" : "Pause", systemImage: wm.paused ? "play.fill" : "pause.fill")
            }
            .tint(amber)
            Button(role: .destructive) { confirm = true } label: { Label("End", systemImage: "xmark") }
        }
        .confirmationDialog("End this workout?", isPresented: $confirm) {
            Button("End and save", role: .destructive) { wm.end() }
            Button("Keep going", role: .cancel) {}
        }
    }
}

struct LiftSummaryView: View {
    let s: LiftSummary
    @ObservedObject var wm = WorkoutManager.shared
    @State private var ask = false

    // Korey: "at the end of the workout I want a workout overview screen that shows everything and calories burned and
    // progress": time, calories, sets, pounds, heart rate, then every exercise's sets and how it compares with last time.
    var body: some View {
        if ask { EffortPicker(name: s.lift.name) { e in if let e = e { wm.sendLiftFeel(s, effort: e) } else { ask = false } } } else { overview }
    }
    private var overview: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text(s.lift.name).font(.headline).lineLimit(2)
                Grid(horizontalSpacing: 6, verticalSpacing: 6) {
                    GridRow { SumTile(v: fmtTime(s.time), k: "time"); SumTile(v: s.kcal.map(String.init) ?? "--", k: "kcal", c: amber) }
                    GridRow { SumTile(v: "\(s.sets)", k: "sets"); SumTile(v: Int(s.volume).formatted(), k: "lb lifted") }
                    GridRow { SumTile(v: s.avgHr.map(String.init) ?? "--", k: "avg ♥", c: coral); SumTile(v: s.maxHr.map(String.init) ?? "--", k: "max ♥", c: coral) }
                }
                Button { ask = true } label: { Text("How hard was it?") }.buttonStyle(IceButton()).padding(.top, 2)
                if !s.rows.isEmpty { Text("PROGRESS").font(.system(size: 11, weight: .bold)).foregroundStyle(.secondary).padding(.top, 4) }
                ForEach(s.rows) { r in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(r.name).font(.footnote.bold()).lineLimit(1).minimumScaleFactor(0.8)
                        Text(r.sets).font(.caption2.monospacedDigit()).foregroundStyle(.secondary).lineLimit(2)
                        if let p = r.progress {
                            Text(p).font(.caption2.bold()).foregroundStyle(r.up == true ? ice : r.up == false ? amber : .secondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.vertical, 2)
                }
                Text("Saved to Apple Health and sent to Forge on your iPhone (sets, Today, Body, strain).").font(.caption2).foregroundStyle(.secondary)
                Button("Done") { wm.sendLiftFeel(s, effort: nil) }.font(.caption2)
            }
        }
        .defaultScrollAnchor(demoAnchor)
    }
}

// Simulator screenshots only: `-demoAnchor center|bottom` opens the overviews scrolled there.
#if DEBUG
let demoAnchor: UnitPoint = {
    let a = ProcessInfo.processInfo.arguments
    guard let i = a.firstIndex(of: "-demoAnchor"), i + 1 < a.count else { return .top }
    return a[i + 1] == "bottom" ? .bottom : a[i + 1] == "center" ? .center : .top
}()
#else
let demoAnchor: UnitPoint = .top
#endif

// A number with its label, for the end-of-workout overviews.
struct SumTile: View {
    let v: String
    let k: String
    var c: Color = .primary
    var body: some View {
        VStack(spacing: 0) {
            Text(v).font(num(32)).foregroundStyle(c).minimumScaleFactor(0.6).lineLimit(1)
            Text(k).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 4)
        .background(RoundedRectangle(cornerRadius: 4).fill(Color(white: 0.14)))
    }
}
