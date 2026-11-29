import ExpoModulesCore
import UIKit

/// A view whose React children get the system context menu: a `UIContextMenuInteraction` on the
/// view itself, so a touch and hold lifts exactly this view (rounded, on `previewColor`), with the
/// system's haptic, and shows `items`. A tap is left to the children (links, highlights, a
/// header's sort).
final class ContextMenuView: ExpoView, UIContextMenuInteractionDelegate {
  let onAction = EventDispatcher()
  let onItemsError = EventDispatcher()

  private(set) var items: [MenuItem] = []
  /// Why the last `items` could not be read, if they could not; reported with `onItemsError`.
  private(set) var itemsError: String?
  private var reportedError: String?
  var previewColor: Double?
  var cornerRadius: Double = 8

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
  }

  func setItems(json: String) {
    switch decodeMenuItems(from: json) {
    case .success(let decoded):
      items = decoded
      itemsError = nil
    case .failure(let error):
      items = []
      itemsError = String(describing: error)
    }
    reportedError = nil
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // Reported from here rather than from the prop setter, once the view is in place to send it.
    if let error = itemsError, error != reportedError {
      reportedError = error
      onItemsError(["message": error])
    }
  }

  // MARK: - UIContextMenuInteractionDelegate

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    guard !items.isEmpty else {
      return nil
    }
    cancelReactNativeTouches()
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      self?.menu()
    }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    highlightPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    preview()
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    dismissalPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    preview()
  }

  /// This view, lifted with its own rounded shape rather than a rectangle of the screen.
  private func preview() -> UITargetedPreview? {
    guard window != nil, bounds.width > 0, bounds.height > 0 else {
      return nil
    }
    let parameters = UIPreviewParameters()
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: CGFloat(cornerRadius))
    if let color = previewColor {
      parameters.backgroundColor = Self.color(color)
    }
    return UITargetedPreview(view: self, parameters: parameters)
  }

  private func menu() -> UIMenu {
    UIMenu(children: items.map(element))
  }

  /// An item as the menu draws it: an action, or a submenu (the system's nested presentation) of
  /// its `children`.
  private func element(_ item: MenuItem) -> UIMenuElement {
    let image = item.icon.flatMap { UIImage(systemName: $0) }
    if let children = item.children, !children.isEmpty {
      let submenu = UIMenu(title: item.title, image: image, children: children.map(element))
      submenu.subtitle = item.subtitle
      return submenu
    }
    let action = UIAction(
      title: item.title,
      image: image,
      state: item.checked == true ? .on : .off
    ) { [weak self] _ in
      self?.onAction(["id": item.id])
    }
    action.subtitle = item.subtitle
    return action
  }

  // A press released before the menu presents would still be a tap to React Native (a link in
  // the cell, a header's sort), so its in-flight touch is cancelled when the menu begins, as
  // expo-router's link preview does. Toggling the recognizer cancels its touches.
  private func cancelReactNativeTouches() {
    let handlers = ["RCTSurfaceTouchHandler", "RCTTouchHandler"].compactMap { NSClassFromString($0) }
    var view: UIView? = self
    while let current = view {
      if let recognizer = current.gestureRecognizers?.first(where: { candidate in
        handlers.contains { candidate.isKind(of: $0) }
      }) {
        if recognizer.isEnabled {
          recognizer.isEnabled = false
          recognizer.isEnabled = true
        }
        return
      }
      view = current.superview
    }
  }

  /// A colour from React Native's `processColor` on iOS (0xAARRGGBB).
  private static func color(_ value: Double) -> UIColor {
    let argb = UInt32(truncatingIfNeeded: Int64(value))
    return UIColor(
      red: CGFloat((argb >> 16) & 0xFF) / 255,
      green: CGFloat((argb >> 8) & 0xFF) / 255,
      blue: CGFloat(argb & 0xFF) / 255,
      alpha: CGFloat((argb >> 24) & 0xFF) / 255
    )
  }
}
