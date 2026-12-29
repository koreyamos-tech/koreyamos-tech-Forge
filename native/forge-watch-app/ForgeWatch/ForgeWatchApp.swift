// Forge on Apple Watch: runs with Stryd power zones (free or a Forge workout) and heart rate for Forge rides.
import SwiftUI
import WatchKit
import HealthKit

final class AppDelegate: NSObject, WKApplicationDelegate {
    func applicationDidFinishLaunching() {
        PhoneLink.shared.start()
        PhoneLink.shared.onStopRide = {
            if WorkoutManager.shared.mode == .ride { WorkoutManager.shared.end() }
        }
        WorkoutManager.shared.recover()
    }

    // watchOS started Forge again after it crashed in a workout.
    func handleActiveWorkoutRecovery() { WorkoutManager.shared.recover(relaunched: true) }

    // Forge on the iPhone launched us through HealthKit (HKHealthStore.startWatchApp):
    //  • cycling → "Ride HR": an indoor-cycling session that streams heart rate to the phone;
    //  • running → a run picked in the phone's Run tab (which workout arrives from the phone within a few seconds;
    //    without one it's a free run with zones);
    //  • strength → Strength → "Do it on Apple Watch" (sets with default weights and reps, rest timer).
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in
            let wm = WorkoutManager.shared
            // A workout being picked up after a restart comes first.
            for _ in 0..<80 where wm.recovering { try? await Task.sleep(nanoseconds: 250_000_000) }
            await wm.requestAuth()
            if workoutConfiguration.activityType == .traditionalStrengthTraining {
                // Strength from the phone: "Do it on Apple Watch", or a session started on the phone that the watch
                // mirrors set by set. The workout arrives within a few seconds (else today's from the context); if none
                // does, heart rate still starts (saved to Apple Health as strength) — strength never runs without it.
                var lift = PhoneLink.shared.takeLift()
                for _ in 0..<16 where lift == nil {
                    try? await Task.sleep(nanoseconds: 250_000_000)
                    lift = PhoneLink.shared.takeLift()
                }
                if let l = lift ?? ContextStore.shared.todayLift { wm.beginLift(workoutConfiguration, lift: l) }
                else { wm.beginHrFeed(workoutConfiguration, label: "STRENGTH HR") }
                return
            }
            guard workoutConfiguration.activityType == .running else {
                wm.begin(workoutConfiguration, mode: .ride, workout: nil)
                return
            }
            var req = PhoneLink.shared.takeStart()
            for _ in 0..<16 where req == nil {
                try? await Task.sleep(nanoseconds: 250_000_000)
                req = PhoneLink.shared.takeStart()
            }
            wm.begin(workoutConfiguration, mode: .run, workout: req?.race == nil ? req?.workout : nil, race: req?.race)
        }
    }
}

@main
struct ForgeWatchApp: App {
    @WKApplicationDelegateAdaptor var delegate: AppDelegate
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup { RootView() }
            .onChange(of: phase) { _, p in
                guard p == .active else { return }
                if WorkoutManager.shared.runAsk?.old == true { WorkoutManager.shared.runAsk = nil }
                PhoneLink.shared.pushOutbox(force: true)
            }
    }
}
