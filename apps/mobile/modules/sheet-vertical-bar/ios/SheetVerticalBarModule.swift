import ExpoModulesCore

/// The version of the view's props this module reads. JavaScript (`PROPS_FORMAT` in ../index.ts)
/// uses the view only with a build that reads its version, and treats any other as absent.
let propsFormat = 1

/// A view the comments sheet renders: while its `behavior` is `disabled`, the presented sheet it
/// is in answers `disabled` for `preferredVerticalBarBehavior` (iOS 27.1), so iOS moves the
/// status bar out of a folded display's vertical bar while the sheet is up. Nothing else changes
/// its answer (SheetVerticalBarView.swift).
public final class SheetVerticalBarModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SheetVerticalBar")

    /// The props this build reads, checked by JavaScript before it uses the view.
    Constant("propsFormat") { propsFormat }

    View(SheetVerticalBarView.self) {
      /// `automatic` (iOS decides) or `disabled` (the bar's content moves to the top).
      Prop("behavior") { (view: SheetVerticalBarView, behavior: String) in
        view.disablesVerticalBar = behavior == "disabled"
      }
    }
  }
}
