import ExpoModulesCore
import Foundation

/// The version of the `runs` JSON this module reads. JavaScript draws with `Text` instead when
/// it writes another (`RUNS_FORMAT` in ../index.ts), so an older build never gets runs it
/// cannot decode. 1 was a list of whole runs; 2 is a style table and `[text, style]` pairs.
let runsFormat = 2

/// How a run of the block's text is drawn (apps/mobile/src/selection/native-runs.ts).
struct RunStyle: Decodable {
  let fontFamily: String
  /// 100 to 900, as React Native's `fontWeight`.
  let fontWeight: Int
  /// Points, before the reader's text size is applied (`fontScale`).
  let fontSize: Double
  let italic: Bool
  /// A colour as React Native's `processColor` gives it on iOS: 0xAARRGGBB.
  let color: Double
  let backgroundColor: Double?
  /// Inline code's chip: its background is rounded and as tall as its glyphs.
  let rounded: Bool
  let strikethrough: Bool
  let underline: Bool
  /// A link's or a highlight's run: a tap on it is reported with `onPressRun`.
  let pressable: Bool
  /// Space after each character, in points, unscaled (React Native's `letterSpacing`).
  let letterSpacing: Double
}

/// One run of the block's text: `[text, index into styles]`.
struct StyledRun: Decodable {
  let text: String
  let style: Int

  init(from decoder: Decoder) throws {
    var pair = try decoder.unkeyedContainer()
    text = try pair.decode(String.self)
    style = try pair.decode(Int.self)
    guard pair.isAtEnd else {
      throw DecodingError.dataCorruptedError(in: pair, debugDescription: "A run has more than a text and a style")
    }
  }
}

/// A point in the view, from the `selectAt` prop's JSON.
struct SelectPoint: Decodable, Equatable {
  let x: Double
  let y: Double
}

/// The `runs` prop: each distinct style once, and the runs that use them.
struct TextContent: Decodable {
  let styles: [RunStyle]
  let runs: [StyledRun]
}

/// Why a run cannot be drawn although the JSON decoded.
struct StyleIndexError: Error, CustomStringConvertible {
  let run: Int
  let style: Int
  let styles: Int
  var description: String { "Run \(run) has style \(style), but there are \(styles) styles" }
}

/// A VoiceOver action for a link or a highlight: its label, and the run `onPressRun` reports.
struct RunAction: Decodable {
  let name: String
  let index: Int
}

/// Decodes a JSON prop. The runs and actions come as JSON text, decoded here with the types
/// above, so no conversion step between JavaScript and Swift can drop a field silently.
func decodeProp<Value: Decodable>(_ type: Value.Type, from json: String) -> Result<Value, Error> {
  Result { try JSONDecoder().decode(type, from: Data(json.utf8)) }
}

/// The runs prop decoded, with every run's style index checked against the table.
func decodeContent(from json: String) -> Result<TextContent, Error> {
  decodeProp(TextContent.self, from: json).flatMap { content in
    for (index, run) in content.runs.enumerated() where !content.styles.indices.contains(run.style) {
      return .failure(StyleIndexError(run: index, style: run.style, styles: content.styles.count))
    }
    return .success(content)
  }
}

/// Selectable document text: a non-editable `UITextView` drawn from styled runs, whose selection
/// menu adds "Comment" to the system's items (Copy, Look Up, …) and reports the selected range.
public final class SelectableTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SelectableText")

    /// The `runs` JSON this build reads, checked by JavaScript before it draws with the view.
    Constant("runsFormat") { runsFormat }
    /// This build takes a table cell's props (`textAlign`, `tabularNumbers`, `selectAt`).
    Constant("tableCells") { true }

    View(SelectableTextView.self) {
      Events("onComment", "onPressRun", "onTextSize", "onRunsError")

      /// The runs, as JSON (`TextContent`).
      Prop("runs") { (view: SelectableTextView, json: String) in
        view.setRuns(json: json)
      }
      /// The block's line height in points, before `fontScale`.
      Prop("lineHeight") { (view: SelectableTextView, lineHeight: Double) in
        view.lineHeight = lineHeight
      }
      /// The reader's text size (Dynamic Type), as React Native applies it to `Text`.
      Prop("fontScale") { (view: SelectableTextView, fontScale: Double) in
        view.fontScale = fontScale
      }
      /// The selection menu item's title; absent, the menu has the system's items only.
      Prop("commentTitle") { (view: SelectableTextView, title: String?) in
        view.commentTitle = title
      }
      /// The links and highlights, as VoiceOver actions (the rotor's Actions), since VoiceOver
      /// cannot tap a run.
      Prop("actions") { (view: SelectableTextView, json: String) in
        view.actions = (try? decodeProp([RunAction].self, from: json).get()) ?? []
      }
      /// A heading, for VoiceOver.
      Prop("heading") { (view: SelectableTextView, heading: Bool) in
        view.heading = heading
      }
      /// False for code: no line breaks but the text's own, however wide the view.
      Prop("wraps") { (view: SelectableTextView, wraps: Bool?) in
        view.wraps = wraps ?? true
      }
      /// Copy puts only the selected characters on the pasteboard, with no fonts or colours.
      Prop("copiesPlainText") { (view: SelectableTextView, plain: Bool?) in
        view.copiesPlainText = plain ?? false
      }
      /// How the lines are aligned: "left" (the default), "center" or "right".
      Prop("textAlign") { (view: SelectableTextView, align: String?) in
        view.textAlign = align ?? "left"
      }
      /// Digits of equal width (a table cell's `fontVariant: ["tabular-nums"]`).
      Prop("tabularNumbers") { (view: SelectableTextView, tabular: Bool?) in
        view.tabularNumbers = tabular ?? false
      }
      /// A point to select the word at once laid out, as JSON (`SelectPoint`); absent, none.
      Prop("selectAt") { (view: SelectableTextView, json: String?) in
        view.selectAt = json.flatMap { try? decodeProp(SelectPoint.self, from: $0).get() }
      }

      OnViewDidUpdateProps { (view: SelectableTextView) in
        view.rebuild()
      }
    }
  }
}
