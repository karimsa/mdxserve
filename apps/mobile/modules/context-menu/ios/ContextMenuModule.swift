import ExpoModulesCore
import Foundation

/// The version of the `items` JSON this module reads. JavaScript treats a build that reads
/// another (`MENU_FORMAT` in ../index.ts) as having no module.
let menuFormat = 1

/// One item of the menu (apps/mobile/modules/context-menu/index.ts `MenuItemSpec`).
struct MenuItem: Decodable {
  /// What `onAction` reports when the item is chosen.
  let id: String
  let title: String
  /// A second line under the title: what the item copies or opens.
  let subtitle: String?
  /// An SF Symbol's name.
  let icon: String?
  /// Shown with a checkmark (the current sort order).
  let checked: Bool?
}

/// Decodes the `items` prop. The items come as JSON text, decoded here with the type above, so
/// no conversion step between JavaScript and Swift can drop a field silently.
func decodeMenuItems(from json: String) -> Result<[MenuItem], Error> {
  Result { try JSONDecoder().decode([MenuItem].self, from: Data(json.utf8)) }
}

/// The system context menu on a React Native view: touch and hold lifts the view, with the
/// system's haptic, and shows the items; choosing one sends `onAction`.
public final class ContextMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ContextMenu")

    /// The `items` JSON this build reads, checked by JavaScript before it uses the view.
    Constant("menuFormat") { menuFormat }

    View(ContextMenuView.self) {
      Events("onAction", "onItemsError")

      /// The items, as JSON (`[MenuItem]`). None: no menu.
      Prop("items") { (view: ContextMenuView, json: String) in
        view.setItems(json: json)
      }
      /// The lifted view's background, as `processColor` gives it (0xAARRGGBB).
      Prop("previewColor") { (view: ContextMenuView, color: Double?) in
        view.previewColor = color
      }
      /// The lifted view's corner radius, in points.
      Prop("cornerRadius") { (view: ContextMenuView, radius: Double?) in
        view.cornerRadius = radius ?? 8
      }
    }
  }
}
