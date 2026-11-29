import ExpoModulesCore
import UIKit

/// An empty view inside a presented sheet. While `disablesVerticalBar` is true and the view is in
/// a window, the sheet's view controllers (the one nearest this view, each parent up to the
/// presented one) answer `disabled` for `preferredVerticalBarBehavior`; every other controller,
/// the window's root among them, keeps its answer. Removing the view, or setting it false, gives
/// them back their own answer.
final class SheetVerticalBarView: ExpoView {
  var disablesVerticalBar = false {
    didSet {
      if disablesVerticalBar != oldValue {
        update()
      }
    }
  }

  /// The controllers this view has marked, held weakly: a dismissed sheet's are freed with it.
  private let marked = NSHashTable<UIViewController>.weakObjects()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    update()
  }

  private func update() {
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      let wanted = disablesVerticalBar && window != nil ? presentedControllers() : []
      SheetVerticalBarOverride.mark(wanted, ownedBy: marked)
    }
    #endif
  }

  /// The controller nearest this view and each parent up to the presented one. Empty when the
  /// topmost is not presented: the view is not in a sheet, and the window's root controller
  /// must keep its answer.
  private func presentedControllers() -> [UIViewController] {
    var responder = next
    while let current = responder, !(current is UIViewController) {
      responder = current.next
    }
    guard var controller = responder as? UIViewController else {
      return []
    }
    var chain = [controller]
    while let parent = controller.parent {
      chain.append(parent)
      controller = parent
    }
    return controller.presentingViewController == nil ? [] : chain
  }
}

#if canImport(UIKit, _version: 9127.0.85)
/// The controllers that answer `disabled`, and the one replacement of the base
/// `UIViewController.preferredVerticalBarBehavior` getter that makes them. The replacement wraps
/// whichever implementation is current when it is installed: UIKit's, or expo-status-bar's
/// (`VerticalBarBehaviorOverride`, which forces one value on every controller and is installed the
/// first time the app asks for `disabled`). If expo-status-bar installs after this, it wraps this
/// one in turn. Either way a marked controller answers `disabled` and every other one answers what
/// it would without this module, so expo-status-bar's wide-window `disabled` still applies to all.
@available(iOS 27.1, *)
@MainActor
enum SheetVerticalBarOverride {
  nonisolated(unsafe) private static let disabledControllers =
    NSHashTable<UIViewController>.weakObjects()
  private static var isInstalled = false

  /// Marks `wanted` and unmarks the rest of `owned` (one view's earlier marks), then asks UIKit
  /// to read the answers again where one changed.
  static func mark(_ wanted: [UIViewController], ownedBy owned: NSHashTable<UIViewController>) {
    var changed: [UIViewController] = []
    for controller in owned.allObjects where !wanted.contains(controller) {
      owned.remove(controller)
      disabledControllers.remove(controller)
      changed.append(controller)
    }
    for controller in wanted where !owned.contains(controller) {
      owned.add(controller)
      disabledControllers.add(controller)
      changed.append(controller)
    }
    guard !changed.isEmpty else {
      return
    }
    install()
    // Asked inside an animation with the sheet's own spring (critically damped, as a sheet
    // settles), so the status bar moves between the axes with the sheet rather than fading out
    // and back in. UIKit documents this for `setNeedsStatusBarAppearanceUpdate()` ("the changes
    // are animated along with the rest of the animation block") and says it animates a vertical
    // bar change itself; that the vertical bar request joins the block too is to be seen on a
    // device. The sheet's screen asks for the slide status bar animation (app/_layout.tsx).
    UIView.animate(
      springDuration: 0.5, bounce: 0, options: [.allowUserInteraction, .beginFromCurrentState]
    ) {
      for controller in changed {
        controller.setNeedsUpdateOfVerticalBarConfiguration()
        controller.setNeedsStatusBarAppearanceUpdate()
      }
      // The presentations above each window's root as well, as expo-status-bar does, since the
      // status bar is placed for the whole window.
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      for window in scenes.flatMap(\.windows) {
        var controller = window.rootViewController
        while let current = controller {
          current.setNeedsUpdateOfVerticalBarConfiguration()
          controller = current.presentedViewController
        }
      }
    }
  }

  private static func install() {
    let selector = #selector(getter: UIViewController.preferredVerticalBarBehavior)
    guard !isInstalled, let method = class_getInstanceMethod(UIViewController.self, selector) else {
      return
    }
    isInstalled = true
    typealias Getter = @convention(c) (UIViewController, Selector) -> UIVerticalBarBehavior
    let current = unsafeBitCast(method_getImplementation(method), to: Getter.self)
    let implementation: @convention(block) (UIViewController) -> UIVerticalBarBehavior = {
      controller in
      SheetVerticalBarOverride.disabledControllers.contains(controller)
        ? .disabled : current(controller, selector)
    }
    method_setImplementation(method, imp_implementationWithBlock(implementation))
  }
}
#endif
