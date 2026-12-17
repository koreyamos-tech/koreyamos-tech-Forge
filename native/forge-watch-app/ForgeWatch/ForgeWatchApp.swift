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
    }

    // Forge on the iPhone launched us through HealthKit (HKHealthStore.startWatchApp):
    //  • cycling → "Ride HR": an indoor-cycling session that streams heart rate to the phone;
    //  • running → a run picked in the phone's Run tab (which workout arrives from the phone within a few seconds;
    //    without one it's a free run with zones).
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in
            let wm = WorkoutManager.shared
            await wm.requestAuth()
            guard workoutConfiguration.activityType == .running else {
                wm.begin(workoutConfiguration, mode: .ride, workout: nil)
                return
            }
            var req = PhoneLink.shared.takeStart()
            for _ in 0..<16 where req == nil {
                try? await Task.sleep(nanoseconds: 250_000_000)
                req = PhoneLink.shared.takeStart()
            }
            wm.begin(workoutConfiguration, mode: .run, workout: req?.workout)
        }
    }
}

@main
struct ForgeWatchApp: App {
    @WKApplicationDelegateAdaptor var delegate: AppDelegate

    var body: some Scene {
        WindowGroup { RootView() }
    }
}
