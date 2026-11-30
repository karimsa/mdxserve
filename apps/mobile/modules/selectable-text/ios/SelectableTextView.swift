import ExpoModulesCore
import React
import UIKit

extension NSAttributedString.Key {
  /// The index of the run a character belongs to, for `onPressRun`.
  static let selectableTextRun = NSAttributedString.Key("SelectableTextRun")
  /// Set on inline code's chip: its background is drawn rounded, as tall as its font.
  static let selectableTextRounded = NSAttributedString.Key("SelectableTextRounded")
}

/// Draws every background as TextKit does (over the whole line, as React Native's `Text` draws a
/// nested run's), except a chip's: a rounded box from the code font's ascender to its descender
/// around the code's baseline, as tall as the chip view in `Text` and as the web's `<code>` box
/// before its padding, so its middle is the same height above the line's baseline in all three.
/// The room on each side of a chip is letter spacing on the character before it and on its last
/// character (JS `CHIP_PADDING`); the run's rect already holds the trailing one, the box reaches
/// into the leading. A chip that wraps (at a hyphen, say) is a box on each line around its own
/// glyphs there, cut flat at the break as the web's `<code>` is, never one that runs on to the
/// end of the line or out past the start of the next.
final class RunLayoutManager: NSLayoutManager {
  /// `CHIP_PADDING` in native-runs.ts.
  static let chipPadding: CGFloat = 4
  private static let radius: CGFloat = 3

  override func fillBackgroundRectArray(
    _ rectArray: UnsafePointer<CGRect>,
    count rectCount: Int,
    forCharacterRange charRange: NSRange,
    color: UIColor
  ) {
    guard let storage = textStorage,
      charRange.length > 0,
      NSMaxRange(charRange) <= storage.length,
      storage.attribute(.selectableTextRounded, at: charRange.location, effectiveRange: nil) as? Bool == true,
      let font = storage.attribute(.font, at: charRange.location, effectiveRange: nil) as? UIFont,
      let container = textContainers.first
    else {
      super.fillBackgroundRectArray(rectArray, count: rectCount, forCharacterRange: charRange, color: color)
      return
    }
    let glyphs = glyphRange(forCharacterRange: charRange, actualCharacterRange: nil)
    guard glyphs.length > 0 else { return }
    color.setFill()
    for index in 0..<rectCount {
      let rect = rectArray[index]
      // The baseline the code is drawn on, on the line this rect is on: the glyph under its
      // middle, clamped to the run. Its location already holds the run's baseline offset, so it
      // is not taken off again (that drew the box higher than the code by the offset).
      let hit = glyphIndex(for: CGPoint(x: rect.midX, y: rect.midY), in: container)
      let glyph = min(max(hit, glyphs.location), NSMaxRange(glyphs) - 1)
      let baseline = rect.minY + location(forGlyphAt: glyph).y
      // The run's glyphs on this line. TextKit fills a run that goes on to the next line up to
      // the end of this one, so the box ends at the last glyph instead; the room before the
      // chip is only where the chip starts, not at the start of the line it wraps onto.
      var line = NSRange(location: 0, length: 0)
      lineFragmentRect(forGlyphAt: glyph, effectiveRange: &line)
      let piece = NSIntersectionRange(glyphs, line)
      let left = piece.location == glyphs.location ? rect.minX - Self.chipPadding : rect.minX
      let right =
        NSMaxRange(piece) < NSMaxRange(glyphs)
        ? min(rect.maxX, boundingRect(forGlyphRange: piece, in: container).maxX)
        : rect.maxX
      let box = CGRect(
        x: left,
        y: baseline - font.ascender,
        width: right - left,
        height: font.ascender - font.descender
      )
      UIBezierPath(roundedRect: box, cornerRadius: Self.radius).fill()
    }
  }
}

/// The text view, with Copy that can leave the fonts and colours behind.
final class RunTextView: UITextView {
  /// Copy writes the selected characters as plain text only (code, where styled text is rarely wanted).
  var copiesPlainText = false

  override func copy(_ sender: Any?) {
    guard copiesPlainText, let range = selectedTextRange, let selected = text(in: range), !selected.isEmpty
    else {
      super.copy(sender)
      return
    }
    UIPasteboard.general.string = selected
  }

  /// A text view that stops being first responder (a tap elsewhere) hides its selection but keeps
  /// its range, and the next tap in it, which makes it first responder again, shows that range
  /// again. The selection goes with the focus, so a later tap selects nothing, and a tap on a
  /// link or a highlight is not taken for one that clears a selection (`selectedAtTouch`).
  override func resignFirstResponder() -> Bool {
    let resigned = super.resignFirstResponder()
    if resigned, selectedRange.length > 0 {
      selectedRange = NSRange(location: 0, length: 0)
    }
    return resigned
  }
}

/// A block of document text the reader can select. The text is drawn by a non-editable,
/// non-scrolling `UITextView` on TextKit 1 with React Native's text settings (no line fragment
/// padding, no font leading, a fixed line height with the glyphs centred in it), so it wraps as
/// the same runs drawn by `Text` wrap. Its selection menu holds the system's items and, when
/// `commentTitle` is set, one more that reports the selection with `onComment`.
final class SelectableTextView: ExpoView, UITextViewDelegate, UIGestureRecognizerDelegate {
  let onComment = EventDispatcher()
  let onPressRun = EventDispatcher()
  let onTextSize = EventDispatcher()
  let onRunsError = EventDispatcher()

  private(set) var styles: [RunStyle] = []
  private(set) var runs: [StyledRun] = []
  /// Why the last `runs` could not be read, if they could not; reported with `onRunsError`.
  private(set) var runsError: String?
  private var reportedError: String?
  /// False for code: lines break only at the text's own line breaks.
  var wraps = true
  var copiesPlainText = false
  var lineHeight: Double = 0
  var fontScale: Double = 1
  var commentTitle: String?
  var heading = false
  var actions: [RunAction] = []

  /// The view holding a selection, so that selecting in another block clears it.
  private static weak var selecting: SelectableTextView?
  private static var fonts: [String: UIFont] = [:]
  /// A press longer than this is the start of a selection, not a tap.
  private static let tapDuration: TimeInterval = 0.5
  /// How much room is kept beside the moving end of a selection when the frame scrolls to it.
  private static let selectionMargin: CGFloat = 24

  private let storage = NSTextStorage()
  private let textView: RunTextView
  private var reportedSize = CGSize(width: -1, height: -1)
  /// With `wraps` false, the text's size with no line breaks but its own (`unwrappedSize`).
  private var unwrapped: CGSize?
  private var lastSelection = NSRange(location: 0, length: 0)
  private var touchStart: TimeInterval = 0
  private var selectedAtTouch = false

  required init(appContext: AppContext? = nil) {
    let manager = RunLayoutManager()
    manager.usesFontLeading = false
    storage.addLayoutManager(manager)
    let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
    container.lineFragmentPadding = 0
    container.widthTracksTextView = true
    manager.addTextContainer(container)
    // A text view made with its own container stays on TextKit 1, which React Native's text uses.
    textView = RunTextView(frame: .zero, textContainer: container)
    super.init(appContext: appContext)

    textView.isEditable = false
    textView.isSelectable = true
    textView.isScrollEnabled = false
    textView.showsVerticalScrollIndicator = false
    textView.showsHorizontalScrollIndicator = false
    textView.contentInsetAdjustmentBehavior = .never
    textView.textContainerInset = .zero
    textView.backgroundColor = .clear
    textView.clipsToBounds = false
    textView.dataDetectorTypes = []
    textView.linkTextAttributes = [:]
    textView.adjustsFontForContentSizeCategory = false
    // Dragging selected text out would fight the document's scrolling.
    textView.textDragInteraction?.isEnabled = false
    textView.delegate = self

    let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    textView.addGestureRecognizer(tap)

    addSubview(textView)
  }

  // MARK: - Content

  func setRuns(json: String) {
    switch decodeContent(from: json) {
    case .success(let decoded):
      styles = decoded.styles
      runs = decoded.runs
      runsError = nil
    case .failure(let error):
      styles = []
      runs = []
      runsError = String(describing: error)
    }
    reportedError = nil
  }

  /// Builds the attributed text from the runs, as React Native builds a `Text`'s.
  func rebuild() {
    let scale = CGFloat(fontScale > 0 ? fontScale : 1)
    let line = CGFloat(lineHeight) * scale
    let paragraph = NSMutableParagraphStyle()
    // Code never wraps: a line ends only at its own line break, whatever the container's width.
    paragraph.lineBreakMode = wraps ? .byWordWrapping : .byClipping
    if line > 0 {
      paragraph.minimumLineHeight = line
      paragraph.maximumLineHeight = line
    }
    let text = NSMutableAttributedString()
    var tallest: CGFloat = 0
    /// The block's own face (its first run that is not a chip), for `chipLift`.
    var blockFont: UIFont?
    for (index, styled) in runs.enumerated() {
      // decodeContent checked every index.
      let run = styles[styled.style]
      let font = Self.font(
        family: run.fontFamily,
        size: CGFloat(run.fontSize) * scale,
        weight: run.fontWeight,
        italic: run.italic
      )
      tallest = max(tallest, font.lineHeight)
      if !run.rounded, blockFont == nil {
        blockFont = font
      }
      var attributes: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: Self.color(run.color),
        .paragraphStyle: paragraph,
        .selectableTextRun: index,
      ]
      if let background = run.backgroundColor {
        attributes[.backgroundColor] = Self.color(background)
        if run.rounded {
          attributes[.selectableTextRounded] = true
        }
      }
      if run.strikethrough {
        attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
      }
      if run.underline {
        attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
      }
      if run.letterSpacing != 0 {
        attributes[.kern] = run.letterSpacing
      }
      text.append(NSAttributedString(string: styled.text, attributes: attributes))
    }
    // React Native centres the glyphs in a line taller than the font (RCTApplyBaselineOffset).
    // Every run moves by the same offset, so all of them share one baseline, and a chip's code
    // then rises by `chipLift` above it, as the chip view in `Text` does. This moves glyphs (and
    // the chip's box, drawn from them), not lines: the line height is fixed.
    if line > 0, text.length > 0 {
      let offset = line >= tallest ? (line - tallest) / 2 : 0
      text.addAttribute(.baselineOffset, value: offset, range: NSRange(location: 0, length: text.length))
      if let blockFont {
        text.enumerateAttribute(.selectableTextRounded, in: NSRange(location: 0, length: text.length)) {
          value, range, _ in
          guard value as? Bool == true, let code = text.attribute(.font, at: range.location, effectiveRange: nil) as? UIFont
          else { return }
          text.addAttribute(.baselineOffset, value: offset + Self.chipLift(code: code, around: blockFont), range: range)
        }
      }
    }
    unwrapped = wraps ? nil : unwrappedSize(of: text)
    fitContainer()
    textView.copiesPlainText = copiesPlainText
    // Through the text view's own setter, so it lays out and redraws as for any text it is given.
    textView.attributedText = text
    textView.setNeedsDisplay()
    textView.accessibilityTraits = heading ? [.staticText, .header] : .staticText
    textView.accessibilityCustomActions = actions.map { action in
      let index = action.index
      return UIAccessibilityCustomAction(name: action.name) { [weak self] _ in
        self?.onPressRun(["index": index])
        return true
      }
    }
    reportedSize = CGSize(width: -1, height: -1)
    setNeedsLayout()
  }

  /// How far a chip's code rises above the line's baseline: half the difference of the two
  /// x-heights, so the code's lowercase is centred on the text's. This is optical, not
  /// typographic: on a shared baseline the code's shorter lowercase reads as sitting low.
  /// `chipLift` in packages/ui/src/document/elements.tsx is the same rule for the chip view.
  private static func chipLift(code: UIFont, around: UIFont) -> CGFloat {
    max(0, (around.xHeight - code.xHeight) / 2)
  }

  /// The face React Native's text picks for a family, weight and style (RCTFontWithFontProperties):
  /// the family's face of that style closest in weight, else its first face.
  private static func font(family: String, size: CGFloat, weight: Int, italic: Bool) -> UIFont {
    let key = "\(family)/\(size)/\(weight)/\(italic)"
    if let cached = fonts[key] {
      return cached
    }
    let wanted = uiWeight(weight)
    var names = family.isEmpty ? [] : UIFont.fontNames(forFamilyName: family)
    if names.isEmpty, !family.isEmpty, let named = UIFont(name: family, size: size) {
      names = UIFont.fontNames(forFamilyName: named.familyName)
    }
    var best: UIFont?
    var closest = CGFloat.infinity
    for name in names {
      guard let candidate = UIFont(name: name, size: size) else {
        continue
      }
      if candidate.fontDescriptor.symbolicTraits.contains(.traitItalic) != italic {
        continue
      }
      let candidateWeight = RCTGetFontWeight(candidate)
      if abs(candidateWeight - wanted.rawValue) < abs(closest - wanted.rawValue) {
        best = candidate
        closest = candidateWeight
      }
    }
    let font =
      best ?? names.first.flatMap { UIFont(name: $0, size: size) }
      ?? UIFont.systemFont(ofSize: size, weight: wanted)
    fonts[key] = font
    return font
  }

  private static func uiWeight(_ weight: Int) -> UIFont.Weight {
    switch weight {
    case ..<150: return .ultraLight
    case ..<250: return .thin
    case ..<350: return .light
    case ..<450: return .regular
    case ..<550: return .medium
    case ..<650: return .semibold
    case ..<750: return .bold
    case ..<850: return .heavy
    default: return .black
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

  // MARK: - Layout

  /// Sizes the text container for `wraps`, every time rather than when the flag changes: a text
  /// view that does not scroll may size its container to its frame when the frame changes.
  private func fitContainer() {
    let container = textView.textContainer
    container.widthTracksTextView = wraps
    container.size = CGSize(
      width: wraps ? textView.bounds.width : unboundedTextLength,
      height: unboundedTextLength
    )
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if let size = unwrapped {
      // Code: the text view is as wide and tall as the text, even before JavaScript has widened
      // this view to the width reported below, so no line is ever laid out at a narrower width.
      textView.frame = CGRect(
        x: 0,
        y: 0,
        width: max(bounds.width, size.width),
        height: max(bounds.height, size.height)
      )
      fitContainer()
    } else {
      textView.frame = bounds
    }
    // Reported from here rather than from the prop setter, once the view is in place to send it.
    if let error = runsError, error != reportedError {
      reportedError = error
      onRunsError(["message": error])
    }
    let size: CGSize
    if let measured = unwrapped {
      // Code: its longest line's width and all its lines, measured apart from the text view.
      size = measured
    } else {
      guard bounds.width > 0 else {
        return
      }
      // The height the text needs at this width, for the block to grow if it needs more room
      // than the same runs laid out by React Native took.
      let manager = textView.layoutManager
      manager.ensureLayout(for: textView.textContainer)
      let used = manager.usedRect(for: textView.textContainer)
      size = CGSize(width: ceil(used.width), height: used.height)
    }
    if abs(size.width - reportedSize.width) >= 0.5 || abs(size.height - reportedSize.height) >= 0.5 {
      reportedSize = size
      onTextSize(["width": size.width, "height": size.height])
    }
  }

  // MARK: - Selection

  func textViewDidChangeSelection(_ textView: UITextView) {
    let previous = lastSelection
    let current = textView.selectedRange
    lastSelection = current
    guard current.length > 0 else {
      return
    }
    if let other = Self.selecting, other !== self {
      other.clearSelection()
    }
    Self.selecting = self
    if !wraps {
      keepInView(previous.length > 0 && current.location == previous.location ? NSMaxRange(current) : current.location)
    }
  }

  /// Scrolls the code frame (the nearest scroll view around this one) so the end of the selection
  /// the reader is dragging stays on screen, with room beside it.
  private func keepInView(_ offset: Int) {
    var ancestor = superview
    while let view = ancestor, !(view is UIScrollView) {
      ancestor = view.superview
    }
    guard let scroller = ancestor as? UIScrollView,
      let position = textView.position(from: textView.beginningOfDocument, offset: offset)
    else {
      return
    }
    let caret = textView.caretRect(for: position)
    guard !caret.isNull, !caret.isInfinite else {
      return
    }
    let rect = textView.convert(caret, to: scroller).insetBy(dx: -Self.selectionMargin, dy: 0)
    scroller.scrollRectToVisible(rect, animated: false)
  }

  private func clearSelection() {
    textView.selectedRange = NSRange(location: 0, length: 0)
    textView.resignFirstResponder()
  }

  func textView(
    _ textView: UITextView,
    editMenuForTextIn range: NSRange,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    guard let title = commentTitle, range.length > 0 else {
      return UIMenu(children: suggestedActions)
    }
    let comment = UIAction(title: title, image: UIImage(systemName: "text.bubble")) { [weak self] _ in
      self?.comment(range)
    }
    // First, so it is on the menu's first page beside Copy.
    return UIMenu(children: [comment] + suggestedActions)
  }

  private func comment(_ menuRange: NSRange) {
    let current = textView.selectedRange
    let range = current.length > 0 ? current : menuRange
    guard range.length > 0, NSMaxRange(range) <= storage.length else {
      return
    }
    let text = (storage.string as NSString).substring(with: range)
    onComment([
      "start": range.location,
      "end": NSMaxRange(range),
      "text": text,
    ])
    clearSelection()
  }

  // MARK: - Taps on links and highlights

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    return true
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    // A tap that only clears a selection opens nothing.
    selectedAtTouch = textView.selectedRange.length > 0
    touchStart = touch.timestamp
    return true
  }

  @objc private func tapped(_ recognizer: UITapGestureRecognizer) {
    guard recognizer.state == .ended,
      !selectedAtTouch,
      textView.selectedRange.length == 0,
      ProcessInfo.processInfo.systemUptime - touchStart < Self.tapDuration
    else {
      return
    }
    let manager = textView.layoutManager
    let container = textView.textContainer
    let point = recognizer.location(in: textView)
    let glyph = manager.glyphIndex(for: point, in: container)
    guard glyph < manager.numberOfGlyphs else {
      return
    }
    // Only a tap on the glyph itself, not past the end of its line.
    let bounds = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
    guard bounds.insetBy(dx: -4, dy: -4).contains(point) else {
      return
    }
    let character = manager.characterIndexForGlyph(at: glyph)
    guard character < storage.length,
      let index = storage.attribute(.selectableTextRun, at: character, effectiveRange: nil) as? Int,
      index < runs.count,
      styles[runs[index].style].pressable
    else {
      return
    }
    onPressRun(["index": index])
  }
}
