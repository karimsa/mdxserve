package expo.modules.selectabletext

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.Selection
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextPaint
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.text.style.LineHeightSpan
import android.text.style.MetricAffectingSpan
import android.text.style.ReplacementSpan
import android.text.style.StrikethroughSpan
import android.text.style.UnderlineSpan
import android.view.ActionMode
import android.view.GestureDetector
import android.view.Menu
import android.view.MenuItem
import android.view.MotionEvent
import android.view.View
import androidx.appcompat.widget.AppCompatTextView
import androidx.core.view.ViewCompat
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.uimanager.PixelUtil
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Marks the characters of one run with its index, for `onPressRun`. */
private class RunIndexSpan(val index: Int)

/** A run's face and size, as React Native's text spans set them on the paint. */
private class FaceSpan(private val typeface: Typeface, private val size: Float) : MetricAffectingSpan() {
  override fun updateDrawState(paint: TextPaint) = apply(paint)

  override fun updateMeasureState(paint: TextPaint) = apply(paint)

  private fun apply(paint: TextPaint) {
    paint.typeface = typeface
    paint.textSize = size
    paint.letterSpacing = 0f
  }
}

/**
 * Inline code's chip, drawn whole: a rounded box from the code face's ascent to its descent
 * around the code's baseline, raised by `lift` (`chipLift`), and the code in it. The room on each
 * side (`CHIP_PADDING`) is the letter spacing the runs give the character before the chip and the
 * chip's last character, which iOS adds after a character; Android's letter spacing would put
 * half of it before the character, so here the chip takes it as its own width instead: `leading`
 * (when something comes before the chip) and `trailing`. One span for the whole chip, so a chip,
 * a short code word with no space in it, never breaks inside, as `Text` keeps it whole.
 */
private class ChipSpan(
  private val typeface: Typeface,
  private val size: Float,
  private val color: Int,
  private val background: Int,
  private val leading: Float,
  private val trailing: Float,
  private val radius: Float,
) : ReplacementSpan() {
  var lift = 0f
  private val box = RectF()

  private fun apply(paint: Paint) {
    paint.typeface = typeface
    paint.textSize = size
    paint.letterSpacing = 0f
  }

  override fun getSize(paint: Paint, text: CharSequence, start: Int, end: Int, fm: Paint.FontMetricsInt?): Int {
    apply(paint)
    if (fm != null) paint.getFontMetricsInt(fm)
    return ceil(leading + paint.measureText(text, start, end) + trailing).toInt()
  }

  override fun draw(
    canvas: Canvas,
    text: CharSequence,
    start: Int,
    end: Int,
    x: Float,
    top: Int,
    y: Int,
    bottom: Int,
    paint: Paint,
  ) {
    apply(paint)
    val metrics = paint.fontMetrics
    val baseline = y - lift
    val width = paint.measureText(text, start, end)
    paint.color = background
    box.set(x, baseline + metrics.ascent, x + leading + width + trailing, baseline + metrics.descent)
    canvas.drawRoundRect(box, radius, radius, paint)
    paint.color = color
    canvas.drawText(text, start, end, x + leading, baseline, paint)
  }
}

/**
 * React Native's line height on Android (`CustomLineHeightSpan`): every line is `lineHeight`
 * tall, the leading split above the first font's ascent and below its descent, so the glyphs are
 * centred in the line as in a `Text`.
 */
private class LineHeight(height: Float) : LineHeightSpan {
  private val lineHeight = ceil(height.toDouble()).toInt()

  override fun chooseHeight(
    text: CharSequence,
    start: Int,
    end: Int,
    spanstartv: Int,
    v: Int,
    fm: Paint.FontMetricsInt,
  ) {
    val leading = lineHeight - (-fm.ascent + fm.descent)
    fm.ascent -= ceil(leading / 2.0f).toInt()
    fm.descent += floor(leading / 2.0f).toInt()
    if (start == 0) fm.top = fm.ascent
    if (end == text.length) fm.bottom = fm.descent
  }
}

/** The text view, which tells a tap from the start of a selection. */
@SuppressLint("ViewConstructor")
private class RunTextView(context: Context, private val owner: SelectableTextView) : AppCompatTextView(context) {
  /** Whether a selection showed when the touch began: a tap that only clears it opens nothing. */
  private var selectedAtTouch = false

  private val taps = GestureDetector(
    context,
    object : GestureDetector.SimpleOnGestureListener() {
      override fun onSingleTapUp(event: MotionEvent): Boolean {
        if (!selectedAtTouch && !hasSelection()) owner.tapped(event.x, event.y)
        return false
      }
    },
  )

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) selectedAtTouch = hasSelection()
    taps.onTouchEvent(event)
    return super.onTouchEvent(event)
  }

  /**
   * A selection starts by taking focus (the editor's long press asks for it), and every scrolling
   * ancestor then scrolls the focused view into view: `ReactScrollView.requestChildFocus` scrolls
   * the whole text view on screen, so a block partly under the header moved the document, and the
   * long press went on to select the moved text. Focus here is only for the selection, so each
   * ancestor is put back where it was, before anything is drawn.
   */
  override fun requestFocus(direction: Int, previouslyFocusedRect: Rect?): Boolean {
    val ancestors = generateSequence(parent as? View) { it.parent as? View }.toList()
    val offsets = ancestors.map { it.scrollX to it.scrollY }
    val focused = super.requestFocus(direction, previouslyFocusedRect)
    ancestors.forEachIndexed { index, ancestor ->
      val (x, y) = offsets[index]
      if (ancestor.scrollX != x || ancestor.scrollY != y) ancestor.scrollTo(x, y)
    }
    return focused
  }
}

/**
 * A block of document text the reader can select, as ios/SelectableTextView.swift: a
 * non-editable, selectable `TextView` laid out with React Native's own text settings on Android
 * (its fonts, its line height rule, high-quality line breaking, no hyphenation), so it wraps as
 * the same runs drawn by `Text` wrap. Its selection menu has Copy and, when `commentTitle` is
 * set, Comment, which reports the selection with `onComment`; the system's other items are
 * removed. It reports the size its text needs (`onTextSize`) for the block to grow if it needs
 * more room than the `Text` laid out under it.
 */
class SelectableTextView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onComment by EventDispatcher()
  private val onPressRun by EventDispatcher()
  private val onTextSize by EventDispatcher()
  private val onRunsError by EventDispatcher()

  private var styles: List<RunStyle> = emptyList()
  private var runs: List<StyledRun> = emptyList()
  private var runsError: String? = null
  private var reportedError: String? = null
  var wraps = true
  var copiesPlainText = false
  var lineHeight = 0.0
  var fontScale = 1.0
  var commentTitle: String? = null
  var heading = false
  var actions: List<RunAction> = emptyList()

  private val textView = RunTextView(context, this)
  private val density = resources.displayMetrics.density
  /** With `wraps` false, the text's size in pixels with no line breaks but its own. */
  private var unwrapped: Pair<Int, Int>? = null
  private var reportedWidth = -1f
  private var reportedHeight = -1f
  private var actionMode: ActionMode? = null
  private val accessibilityActionIds = mutableListOf<Int>()

  init {
    clipChildren = false
    textView.setTextIsSelectable(true)
    textView.background = null
    textView.setPadding(0, 0, 0, 0)
    textView.includeFontPadding = true
    textView.breakStrategy = Layout.BREAK_STRATEGY_HIGH_QUALITY
    textView.hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE
    textView.isVerticalScrollBarEnabled = false
    textView.isHorizontalScrollBarEnabled = false
    textView.linksClickable = false
    textView.customSelectionActionModeCallback = SelectionMenu()
    addView(textView)
  }

  // Content

  fun setRuns(json: String) {
    decodeContent(json).fold(
      onSuccess = { content ->
        styles = content.styles
        runs = content.runs
        runsError = null
      },
      onFailure = { error ->
        styles = emptyList()
        runs = emptyList()
        runsError = error.message ?: error.toString()
      },
    )
    reportedError = null
  }

  /**
   * Builds the spanned text from the runs, as React Native builds a `Text`'s on Android. Sizes,
   * line heights and letter spacing go from points to pixels as React Native's text attributes
   * convert them (`PixelUtil.toPixelFromSP`): Android 14 and later scale text non-linearly, large
   * sizes less than small ones, so multiplying by `fontScale` drew larger than `Text` (B24).
   * `fontScale` is still a prop: a change to it rebuilds the text.
   */
  fun rebuild() {
    val text = SpannableStringBuilder()
    /** Each chip's range and look; a chip is the run or runs `rounded` marks. */
    val chips = mutableListOf<Triple<Int, Int, RunStyle>>()
    var blockFace: Pair<Typeface, Float>? = null
    runs.forEachIndexed { index, styled ->
      val run = styles[styled.style]
      val size = ceil(sp(run.fontSize)).toFloat()
      val face = typeface(run.fontFamily, run.fontWeight, run.italic)
      if (!run.rounded && blockFace == null) blockFace = face to size
      val start = text.length
      text.append(styled.text)
      val end = text.length
      if (end == start) return@forEachIndexed
      // A chip's runs get no face of their own: `ChipSpan` sets it, and a face span ending inside
      // the chip would have Android measure and draw the chip in two pieces, breakable between.
      if (!(run.rounded && run.backgroundColor != null)) {
        text.setSpan(FaceSpan(face, size), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
      text.setSpan(ForegroundColorSpan(run.color), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      text.setSpan(RunIndexSpan(index), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      val background = run.backgroundColor
      if (background != null && run.rounded) {
        val last = chips.lastOrNull()
        // A chip's runs (its characters, its last character) make one chip.
        if (last != null && last.second == start) chips[chips.size - 1] = Triple(last.first, end, last.third)
        else chips += Triple(start, end, run)
      } else if (background != null) {
        text.setSpan(BackgroundColorSpan(background), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
      if (run.strikethrough) text.setSpan(StrikethroughSpan(), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      if (run.underline) text.setSpan(UnderlineSpan(), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    val padding = sp(CHIP_PADDING.toDouble())
    for ((start, end, run) in chips) {
      val size = ceil(sp(run.fontSize)).toFloat()
      val face = typeface(run.fontFamily, run.fontWeight, run.italic)
      val chip = ChipSpan(
        face,
        size,
        run.color,
        run.backgroundColor ?: continue,
        leading = if (start > 0) padding else 0f,
        trailing = padding,
        radius = CHIP_RADIUS * density,
      )
      blockFace?.let { around -> chip.lift = chipLift(around, face, size) }
      text.setSpan(chip, start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    val line = sp(lineHeight)
    if (line > 0 && text.isNotEmpty()) {
      text.setSpan(LineHeight(line), 0, text.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    }
    textView.setText(text, android.widget.TextView.BufferType.SPANNABLE)
    unwrapped = if (wraps) null else unwrappedSize(text)
    ViewCompat.setAccessibilityHeading(textView, heading)
    for (id in accessibilityActionIds) ViewCompat.removeAccessibilityAction(textView, id)
    accessibilityActionIds.clear()
    for (action in actions) {
      val index = action.index
      accessibilityActionIds += ViewCompat.addAccessibilityAction(textView, action.name) { _, _ ->
        onPressRun(mapOf("index" to index))
        true
      }
    }
    reportedWidth = -1f
    reportedHeight = -1f
    layoutText()
  }

  /** Points to pixels at the reader's text size, as React Native's `Text` converts them. */
  private fun sp(points: Double): Float = PixelUtil.toPixelFromSP(points.toFloat())

  /**
   * How far a chip's code rises above the line's baseline: half the difference of the two
   * x-heights, as `chipLift` in ios/SelectableTextView.swift and packages/ui/src/document/elements.tsx.
   */
  private fun chipLift(around: Pair<Typeface, Float>, code: Typeface, codeSize: Float): Float {
    val bounds = Rect()
    val paint = TextPaint()
    paint.typeface = around.first
    paint.textSize = around.second
    paint.getTextBounds("x", 0, 1, bounds)
    val aroundX = bounds.height().toFloat()
    paint.typeface = code
    paint.textSize = codeSize
    paint.getTextBounds("x", 0, 1, bounds)
    return max(0f, (aroundX - bounds.height()) / 2)
  }

  /**
   * The face React Native's `Text` picks on Android for a family, weight and style: its own font
   * manager, which caches the faces, so the view resolves a family exactly as `Text` does.
   */
  private fun typeface(family: String, weight: Int, italic: Boolean): Typeface =
    ReactFontManager.getInstance().getTypeface(family, weight, italic, context.assets)

  /** The size `text` takes with no line breaks but its own: its longest line's width, and all its lines. */
  private fun unwrappedSize(text: CharSequence): Pair<Int, Int> {
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, textView.paint, UNBOUNDED)
      .setIncludePad(true)
      .setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY)
      .setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE)
      .build()
    var widest = 0f
    for (line in 0 until layout.lineCount) widest = max(widest, layout.getLineWidth(line))
    return ceil(widest).toInt() to layout.height
  }

  // Layout

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    layoutText()
  }

  /**
   * Lays the text view out at this view's width (code: at least its unwrapped width, so no line
   * breaks), and reports the size the text needs, in points.
   */
  private fun layoutText() {
    if (width <= 0) return
    runsError?.let { error ->
      if (error != reportedError) {
        reportedError = error
        onRunsError(mapOf("message" to error))
      }
    }
    val measured = unwrapped
    val childWidth = if (measured != null) max(width, measured.first + 1) else width
    textView.measure(
      MeasureSpec.makeMeasureSpec(childWidth, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED),
    )
    textView.layout(0, 0, childWidth, max(height, textView.measuredHeight))
    val reportWidth: Float
    val reportHeight: Float
    if (measured != null) {
      reportWidth = measured.first / density
      reportHeight = measured.second / density
    } else {
      val layout = textView.layout ?: return
      var widest = 0f
      for (line in 0 until layout.lineCount) widest = max(widest, layout.getLineWidth(line))
      reportWidth = ceil(widest) / density
      reportHeight = layout.height / density
    }
    if (kotlin.math.abs(reportWidth - reportedWidth) >= 0.5f || kotlin.math.abs(reportHeight - reportedHeight) >= 0.5f) {
      reportedWidth = reportWidth
      reportedHeight = reportHeight
      onTextSize(mapOf("width" to reportWidth.toDouble(), "height" to reportHeight.toDouble()))
    }
  }

  // Taps on links and highlights

  /** A tap at (`x`, `y`) in the text view, with no selection showing: a pressable run reports it. */
  internal fun tapped(x: Float, y: Float) {
    val layout = textView.layout ?: return
    val line = layout.getLineForVertical(y.toInt())
    val slop = TAP_SLOP * density
    if (x < layout.getLineLeft(line) - slop || x > layout.getLineRight(line) + slop) return
    if (y < layout.getLineTop(line) || y > layout.getLineBottom(line)) return
    var offset = layout.getOffsetForHorizontal(line, x)
    // The character under the tap: the one before the caret position when the tap is left of it.
    if (offset > layout.getLineStart(line) && x < layout.getPrimaryHorizontal(offset)) offset -= 1
    val text = textView.text as? Spanned ?: return
    if (offset >= text.length) offset = text.length - 1
    if (offset < 0) return
    val index = text.getSpans(offset, offset + 1, RunIndexSpan::class.java).firstOrNull()?.index ?: return
    val styled = runs.getOrNull(index) ?: return
    if (!styles[styled.style].pressable) return
    onPressRun(mapOf("index" to index))
  }

  // Selection

  private fun clearSelection() {
    actionMode?.finish()
    actionMode = null
    (textView.text as? Spannable)?.let { Selection.removeSelection(it) }
    textView.clearFocus()
  }

  private fun comment() {
    val start = min(textView.selectionStart, textView.selectionEnd)
    val end = max(textView.selectionStart, textView.selectionEnd)
    val text = textView.text
    if (start < 0 || end <= start || end > text.length) return
    onComment(mapOf("start" to start, "end" to end, "text" to text.subSequence(start, end).toString()))
    clearSelection()
  }

  /** Copy as plain text: the selected characters only, with no styles (code). */
  private fun copyPlain() {
    val start = min(textView.selectionStart, textView.selectionEnd)
    val end = max(textView.selectionStart, textView.selectionEnd)
    if (start < 0 || end <= start) return
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText(null, textView.text.subSequence(start, end).toString()))
    clearSelection()
  }

  /**
   * The selection menu: Copy and, when `commentTitle` is set, Comment first, as on iOS. Every
   * other item the system adds (Select all, Share, Translate, a smart action, processing apps)
   * is removed when the menu is made and each time the system prepares it again.
   */
  private inner class SelectionMenu : ActionMode.Callback {
    override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
      selecting?.get()?.takeIf { it !== this@SelectableTextView }?.clearSelection()
      selecting = WeakReference(this@SelectableTextView)
      actionMode = mode
      prune(menu)
      return true
    }

    override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean {
      prune(menu)
      return true
    }

    override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean =
      when {
        item.itemId == COMMENT_ID -> {
          comment()
          true
        }
        item.itemId == android.R.id.copy && copiesPlainText -> {
          copyPlain()
          true
        }
        else -> false
      }

    override fun onDestroyActionMode(mode: ActionMode) {
      if (actionMode === mode) actionMode = null
    }

    private fun prune(menu: Menu) {
      val remove = mutableListOf<Int>()
      for (position in 0 until menu.size()) {
        val id = menu.getItem(position).itemId
        if (id != android.R.id.copy && id != COMMENT_ID) remove += id
      }
      for (id in remove) menu.removeItem(id)
      val title = commentTitle
      if (title == null) {
        menu.removeItem(COMMENT_ID)
      } else if (menu.findItem(COMMENT_ID) == null) {
        menu.add(Menu.NONE, COMMENT_ID, 0, title).setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
      }
    }
  }

  private companion object {
    /** `CHIP_PADDING` in native-runs.ts, in dp. */
    const val CHIP_PADDING = 4f
    const val CHIP_RADIUS = 3f
    /** How far from a line's ends a tap still counts as on it, in dp. */
    const val TAP_SLOP = 4f
    /** A layout this wide never ends a line: no line in a document comes near it. */
    const val UNBOUNDED = 10_000_000
    /** The Comment item's id: any id the system's items do not use. */
    val COMMENT_ID = android.R.id.custom
    /** The view holding a selection, so that selecting in another block clears it. */
    var selecting: WeakReference<SelectableTextView>? = null
  }
}
