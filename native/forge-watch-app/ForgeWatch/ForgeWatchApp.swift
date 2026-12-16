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

    // Forge on the iPhone asked for heart rate (HKHealthStore.startWatchApp): start an indoor-cycling session.
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in
            await WorkoutManager.shared.requestAuth()
            WorkoutManager.shared.begin(workoutConfiguration, mode: .ride, workout: nil)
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
