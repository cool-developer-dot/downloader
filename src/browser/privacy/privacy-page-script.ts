/**
 * B12 #115 Do Not Track — what pages can read: `navigator.doNotTrack` is "1" and `navigator.globalPrivacyControl` is
 * true (the newer signal most privacy laws name). A fixed script with no data from the app, run at document start.
 */
export const DO_NOT_TRACK_PAGE_SCRIPT = `(function () {
  try {
    var define = function (name, value) {
      try { Object.defineProperty(Navigator.prototype, name, { configurable: true, get: function () { return value; } }); } catch (e) {}
    };
    define('doNotTrack', '1');
    define('globalPrivacyControl', true);
  } catch (e) {}
})();`;

/** Request headers sent with the pages the browser opens itself (a typed address, a tab restored, a reload). */
export const DO_NOT_TRACK_HEADERS: Readonly<Record<string, string>> = { DNT: '1', 'Sec-GPC': '1' };

/**
 * Privacy → Anti-fingerprinting (`antiFingerprint`): the device details sites combine into a fingerprint read as common
 * values (4 CPU cores, 4 GB memory, a generic WebGL graphics chip), and canvas read-backs differ by one bit in a few
 * pixels on every page load, on a copy, so nothing on screen changes. Runs before the page's own scripts.
 */
export const ANTI_FINGERPRINT_PAGE_SCRIPT = `(function () {
  try {
    if (window.__vidoraxAntiFingerprint) return;
    window.__vidoraxAntiFingerprint = true;
    var seed = Math.floor(Math.random() * 1e9);
    var flip = function (i) { var x = Math.sin(seed + i) * 10000; return x - Math.floor(x) > 0.5 ? 1 : 0; };
    var define = function (name, value) {
      try { Object.defineProperty(Navigator.prototype, name, { configurable: true, get: function () { return value; } }); } catch (e) {}
    };
    define('hardwareConcurrency', 4);
    define('deviceMemory', 4);
    var noise = function (data) { for (var i = 0; i < data.length; i += 388) data[i] = data[i] ^ flip(i); };
    var getImageData = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function () {
      var image = getImageData.apply(this, arguments);
      try { noise(image.data); } catch (e) {}
      return image;
    };
    var copyOf = function (canvas) {
      if (!canvas.width || !canvas.height || canvas.width * canvas.height > 4000000) return null;
      var copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      var context = copy.getContext('2d');
      context.drawImage(canvas, 0, 0);
      var image = getImageData.call(context, 0, 0, copy.width, copy.height);
      noise(image.data);
      context.putImageData(image, 0, 0);
      return copy;
    };
    var toDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function () {
      try { var copy = copyOf(this); if (copy) return toDataURL.apply(copy, arguments); } catch (e) {}
      return toDataURL.apply(this, arguments);
    };
    var toBlob = HTMLCanvasElement.prototype.toBlob;
    if (toBlob) {
      HTMLCanvasElement.prototype.toBlob = function () {
        try { var copy = copyOf(this); if (copy) return toBlob.apply(copy, arguments); } catch (e) {}
        return toBlob.apply(this, arguments);
      };
    }
    [window.WebGLRenderingContext, window.WebGL2RenderingContext].forEach(function (Context) {
      if (!Context || !Context.prototype) return;
      var getParameter = Context.prototype.getParameter;
      Context.prototype.getParameter = function (name) {
        if (name === 37445) return 'WebKit';
        if (name === 37446) return 'WebKit WebGL';
        return getParameter.apply(this, arguments);
      };
    });
  } catch (e) {}
})();`;

