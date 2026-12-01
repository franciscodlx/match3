import ExpoModulesCore
import Foundation
import ObjectiveC
import QuartzCore
import UIKit

// Ported from the AR spike (ar-spike, día 6), where it was validated on the iPhone 17 Pro.
public final class ArTuningModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ArTuning")

    // ProcessInfo is thread-safe: fine to call synchronously from JS.
    Function("getThermalState") { () -> String in
      switch ProcessInfo.processInfo.thermalState {
      case .nominal: return "nominal"
      case .fair: return "fair"
      case .serious: return "serious"
      case .critical: return "critical"
      @unknown default: return "unknown"
      }
    }

    // ViroKit 3.2.3 caps its render CADisplayLink at 30 fps unless -[VRODeviceUtil isBionicA12]
    // is true, and that check only matches the A12 iPhones (iPhone11,x): every newer device is
    // throttled. This finds the live VROViewAR(s) and lifts the cap through the private
    // `_displayLink` ivar. Returns views patched (0 = AR view not mounted yet, -1 = no Viro).
    AsyncFunction("unlockArFrameRate") { (fps: Int) -> Int in
      guard let viewClass = NSClassFromString("VROViewAR"),
            let ivar = class_getInstanceVariable(viewClass, "_displayLink") else { return -1 }
      var patched = 0
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      for window in scenes.flatMap(\.windows) {
        var stack: [UIView] = [window]
        while let view = stack.popLast() {
          if view.isKind(of: viewClass), let link = object_getIvar(view, ivar) as? CADisplayLink {
            let target = Float(fps)
            link.preferredFrameRateRange = CAFrameRateRange(minimum: min(30, target), maximum: target, preferred: target)
            patched += 1
          }
          stack.append(contentsOf: view.subviews)
        }
      }
      return patched
    }.runOnQueue(.main)
  }
}
