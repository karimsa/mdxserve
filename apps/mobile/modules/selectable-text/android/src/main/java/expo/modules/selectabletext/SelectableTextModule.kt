package expo.modules.selectabletext

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

/**
 * The version of the `runs` JSON this module reads, the same as ios/SelectableTextModule.swift.
 * JavaScript draws with `Text` instead when it writes another (`RUNS_FORMAT` in ../index.ts).
 * 2 is a style table and `[text, style]` pairs.
 */
const val RUNS_FORMAT = 2

/** How a run of the block's text is drawn (apps/mobile/src/selection/native-runs.ts). */
data class RunStyle(
  val fontFamily: String,
  /** 100 to 900, as React Native's `fontWeight`. */
  val fontWeight: Int,
  /** Points (dp), before the reader's text size is applied (`fontScale`). */
  val fontSize: Double,
  val italic: Boolean,
  /** A colour as React Native's `processColor` gives it on Android: 0xAARRGGBB. */
  val color: Int,
  val backgroundColor: Int?,
  /** Inline code's chip: its background is rounded and as tall as its glyphs. */
  val rounded: Boolean,
  val strikethrough: Boolean,
  val underline: Boolean,
  /** A link's or a highlight's run: a tap on it is reported with `onPressRun`. */
  val pressable: Boolean,
  /** Space after each character, in points, unscaled (React Native's `letterSpacing`). */
  val letterSpacing: Double,
)

/** One run of the block's text: its text and the index of its style. */
data class StyledRun(val text: String, val style: Int)

/** The `runs` prop: each distinct style once, and the runs that use them. */
data class TextContent(val styles: List<RunStyle>, val runs: List<StyledRun>)

/** A TalkBack action for a link or a highlight: its label, and the run `onPressRun` reports. */
data class RunAction(val name: String, val index: Int)

/** A colour number from JSON: `processColor` gives a signed 32-bit ARGB, which JSON may hold as a double. */
private fun colorOf(value: Any?): Int? =
  when (value) {
    null, JSONObject.NULL -> null
    is Number -> value.toLong().toInt()
    else -> throw IllegalArgumentException("A colour is not a number: $value")
  }

private fun styleOf(json: JSONObject): RunStyle =
  RunStyle(
    fontFamily = json.getString("fontFamily"),
    fontWeight = json.getInt("fontWeight"),
    fontSize = json.getDouble("fontSize"),
    italic = json.getBoolean("italic"),
    color = colorOf(json.get("color")) ?: throw IllegalArgumentException("A run has no colour"),
    backgroundColor = colorOf(json.opt("backgroundColor")),
    rounded = json.getBoolean("rounded"),
    strikethrough = json.getBoolean("strikethrough"),
    underline = json.getBoolean("underline"),
    pressable = json.getBoolean("pressable"),
    letterSpacing = json.getDouble("letterSpacing"),
  )

/**
 * The runs prop decoded, with every run's style index checked against the table. A field
 * missing or of the wrong type is an error, as Swift's `Decodable` makes it, so no field is
 * dropped silently.
 */
fun decodeContent(json: String): Result<TextContent> = runCatching {
  val root = JSONObject(json)
  val styleArray = root.getJSONArray("styles")
  val styles = (0 until styleArray.length()).map { styleOf(styleArray.getJSONObject(it)) }
  val runArray = root.getJSONArray("runs")
  val runs = (0 until runArray.length()).map { index ->
    val pair = runArray.getJSONArray(index)
    require(pair.length() == 2) { "Run $index has more than a text and a style" }
    val style = pair.getInt(1)
    require(style in styles.indices) { "Run $index has style $style, but there are ${styles.size} styles" }
    StyledRun(pair.getString(0), style)
  }
  TextContent(styles, runs)
}

/** The actions prop decoded; an unreadable one is no actions. */
fun decodeActions(json: String): List<RunAction> =
  runCatching {
    val array = JSONArray(json)
    (0 until array.length()).map { index ->
      val action = array.getJSONObject(index)
      RunAction(action.getString("name"), action.getInt("index"))
    }
  }.getOrDefault(emptyList())

/**
 * Selectable document text on Android: a `TextView` drawn from styled runs, whose selection
 * menu has Copy and, when `commentTitle` is set, Comment, which reports the selected range. The
 * same module, props and events as ios/SelectableTextModule.swift.
 */
class SelectableTextModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SelectableText")

    /** The `runs` JSON this build reads, checked by JavaScript before it draws with the view. */
    Constant("runsFormat") { RUNS_FORMAT }

    View(SelectableTextView::class) {
      Events("onComment", "onPressRun", "onTextSize", "onRunsError")

      Prop("runs") { view: SelectableTextView, json: String -> view.setRuns(json) }
      Prop("lineHeight") { view: SelectableTextView, lineHeight: Double -> view.lineHeight = lineHeight }
      Prop("fontScale") { view: SelectableTextView, fontScale: Double -> view.fontScale = fontScale }
      Prop("commentTitle") { view: SelectableTextView, title: String? -> view.commentTitle = title }
      Prop("actions") { view: SelectableTextView, json: String -> view.actions = decodeActions(json) }
      Prop("heading") { view: SelectableTextView, heading: Boolean -> view.heading = heading }
      Prop("wraps") { view: SelectableTextView, wraps: Boolean? -> view.wraps = wraps ?: true }
      Prop("copiesPlainText") { view: SelectableTextView, plain: Boolean? ->
        view.copiesPlainText = plain ?: false
      }

      OnViewDidUpdateProps { view: SelectableTextView -> view.rebuild() }
    }
  }
}
