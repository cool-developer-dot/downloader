/**
 * B16 #163 — "Force dark web pages" on Android 13+ while VidoraX itself is light.
 *
 * From Android 13 a WebView darkens a page itself only while the app is dark (a platform rule, see PageLayout.kt), so
 * with a light app the switch was on and nothing happened. There the page is turned dark from inside: everything is
 * inverted with the hues turned back, and pictures and videos are inverted a second time, which gives them their own
 * colours again. A page that is dark already is left alone.
 *
 * Main frame only: a frame keeps its own colours, like a picture. Printing and "save as PDF" stay light. Runs at
 * document start (no white flash) and again when the choice changes. Plain string template (Hermes doesn't keep
 * function source).
 */

/** Shown in their own colours. SVG pictures are mostly icons in the text colour, so they turn with the page. */
const OWN_COLOURS = [
  'img:not([src$=".svg" i]):not([src^="data:image/svg" i])',
  'video',
  'canvas',
  'iframe',
  'embed',
  'object',
  'svg image',
  '[style*="background-image"]',
].join(', ');

const TURN = 'filter: invert(1) hue-rotate(180deg) !important;';

/** What an empty page background becomes after turning: #121212. */
export const PAGE_DARK_BASE = '#ededed';

/** The style sheet, with the colour behind the whole page (before turning). */
export function pageDarkCss(base: string): string {
  return [
    '@media screen {',
    `html { ${TURN} background-color: ${base} !important; }`,
    `:is(${OWN_COLOURS}) { ${TURN} }`,
    // Inside something that has its own colours back already, and in full screen, which the page's filter never reaches.
    `:is([style*="background-image"]) :is(${OWN_COLOURS}) { filter: none !important; }`,
    ':fullscreen, :fullscreen * { filter: none !important; }',
    '}',
  ].join('\n');
}

/** Whether a page has to be turned dark from inside: only where WebView won't do it. */
export function needsPageDarkScript(input: { forceDark: boolean; appDark: boolean; androidVersion: number | null }): boolean {
  return input.forceDark && !input.appDark && input.androidVersion != null && input.androidVersion >= 33;
}

/** The script; `on` false takes the style sheet away again. */
export function pageDarkScript(on: boolean): string {
  return `(function () {
  try {
    var ID = 'vidorax-page-dark';
    var on = ${on ? 'true' : 'false'};
    var state = window.__vidoraxDisplay || (window.__vidoraxDisplay = {});
    var token = (state.darkToken || 0) + 1;
    state.darkToken = token;
    var remove = function () {
      var el = document.getElementById(ID);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    };
    if (!on) { remove(); return; }
    var css = ${JSON.stringify(pageDarkCss('__BASE__'))};
    var put = function (base) {
      var root = document.documentElement;
      if (!root) return;
      var el = document.getElementById(ID);
      if (!el) { el = document.createElement('style'); el.id = ID; }
      var text = css.replace('__BASE__', base);
      if (el.textContent !== text) el.textContent = text;
      var parent = document.head || root;
      if (el.parentNode !== parent) parent.appendChild(el);
    };
    // The colour of an element's background, or null when it lets what is behind it through.
    var colourOf = function (node) {
      if (!node) return null;
      var m = /rgba?\\(([^)]+)\\)/.exec(getComputedStyle(node).backgroundColor || '');
      if (!m) return null;
      var p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(parseFloat);
      return p.length > 3 && p[3] < 0.5 ? null : p;
    };
    var check = function () {
      if (state.darkToken !== token || !document.body) return;
      // Measured without our own sheet, which gives the page a background.
      var own = document.getElementById(ID);
      if (own) own.disabled = true;
      var c = colourOf(document.body) || colourOf(document.documentElement);
      var scheme = String(getComputedStyle(document.documentElement).colorScheme || '');
      if (own) own.disabled = false;
      var dark = c ? (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) < 90 : /dark/.test(scheme) && !/light/.test(scheme);
      if (dark) remove();
      else put(c ? 'rgb(' + c[0] + ', ' + c[1] + ', ' + c[2] + ')' : '${PAGE_DARK_BASE}');
    };
    put('${PAGE_DARK_BASE}');
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check, { once: true });
    else check();
    if (document.readyState !== 'complete') window.addEventListener('load', check, { once: true });
    // Sites that paint their theme with a script do it a little later.
    setTimeout(check, 1200);
    setTimeout(check, 3500);
  } catch (e) {}
})(); true;`;
}
