#if canImport(UIKit)
  import UIKit
#else
  // Only for checking this file on a Mac (it has no other use there).
  import AppKit
#endif

/// A text container this long never ends a line: no line in a document comes near it.
let unboundedTextLength: CGFloat = 10_000_000

/// The size `text` takes with no line breaks but its own, laid out as `SelectableTextView` lays
/// out code (TextKit 1, no font leading, no line fragment padding): its longest line's width,
/// rounded up, and the height of all its lines. Measured in a layout of its own, so it does not
/// depend on the text view's frame or on how the text view sizes its container.
func unwrappedSize(of text: NSAttributedString) -> CGSize {
  let storage = NSTextStorage(attributedString: text)
  let manager = NSLayoutManager()
  manager.usesFontLeading = false
  storage.addLayoutManager(manager)
  let container = NSTextContainer(size: CGSize(width: unboundedTextLength, height: unboundedTextLength))
  container.lineFragmentPadding = 0
  container.widthTracksTextView = false
  manager.addTextContainer(container)
  manager.ensureLayout(for: container)
  let used = manager.usedRect(for: container)
  return CGSize(width: ceil(used.width), height: used.height)
}
