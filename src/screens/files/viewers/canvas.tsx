/**
 * Works on pictures with the phone's own WebView canvas (rotate, crop, resize, a small fingerprint, JPEG): React Native
 * has no way to read a picture's pixels. The page is VidoraX's own, has no network and shows nothing.
 */
import { memo, useRef } from 'react';
import { View } from 'react-native';
import WebView from 'react-native-webview';

import { createStore } from '@/store/shared/create-store';

export type PictureEdit = {
  /** Clockwise quarter turns. */
  turns: number;
  /** Of the turned picture, each 0 … 1. */
  crop: { x: number; y: number; width: number; height: number };
  /** Pixels; null keeps the size. */
  width: number | null;
  format: 'image/jpeg' | 'image/png';
};
type Task =
  | { kind: 'edit'; base64: string; mimeType: string; edit: PictureEdit }
  | { kind: 'hash'; base64: string; mimeType: string };
type Answer = { base64: string; width: number; height: number } | { hash: string };

const PAGE = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'"></head><body><script>
const say = (id, body) => window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({ id }, body)));
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
window.run = async (id, task) => {
  try {
    const image = new Image();
    image.src = 'data:' + task.mimeType + ';base64,' + task.base64;
    await image.decode();
    let w = image.naturalWidth || 512, h = image.naturalHeight || 512;
    if (task.kind === 'hash') {
      const small = canvasOf(9, 8), pen = small.getContext('2d', { willReadFrequently: true });
      pen.fillStyle = '#fff'; pen.fillRect(0, 0, 9, 8);
      pen.drawImage(image, 0, 0, 9, 8);
      const p = pen.getImageData(0, 0, 9, 8).data, grey = (x, y) => { const i = (y * 9 + x) * 4; return p[i] * 3 + p[i + 1] * 6 + p[i + 2]; };
      let hash = '';
      for (let y = 0; y < 8; y++) { let row = 0; for (let x = 0; x < 8; x++) row = row * 2 + (grey(x, y) > grey(x + 1, y) ? 1 : 0); hash += row.toString(16).padStart(2, '0'); }
      const mean = [0, 0, 0];
      for (let i = 0; i < p.length; i += 4) for (let c = 0; c < 3; c++) mean[c] += p[i + c] * 4 / p.length;
      return say(id, { hash: hash + ':' + mean.map((v) => Math.min(255, Math.round(v)).toString(16).padStart(2, '0')).join('') });
    }
    const { turns, crop, width, format } = task.edit, side = turns % 2 === 1;
    const tw = side ? h : w, th = side ? w : h;
    const cw = Math.max(1, Math.round(crop.width * tw)), ch = Math.max(1, Math.round(crop.height * th));
    let scale = width ? width / cw : 1;
    scale = Math.min(scale, 8192 / Math.max(cw, ch), Math.sqrt(40e6 / (cw * ch)));
    const out = canvasOf(Math.max(1, Math.round(cw * scale)), Math.max(1, Math.round(ch * scale))), pen = out.getContext('2d');
    if (format === 'image/jpeg') { pen.fillStyle = '#fff'; pen.fillRect(0, 0, out.width, out.height); }
    pen.imageSmoothingQuality = 'high';
    pen.scale(scale, scale);
    pen.translate(-crop.x * tw, -crop.y * th);
    pen.translate(tw / 2, th / 2); pen.rotate(turns * Math.PI / 2); pen.translate(-w / 2, -h / 2);
    pen.drawImage(image, 0, 0, w, h);
    say(id, { base64: out.toDataURL(format, 0.92).split(',')[1], width: out.width, height: out.height });
  } catch (error) { say(id, { failed: String(error) }); }
};
say(0, {});
</script></body></html>`;

type Waiting = { task: Task; resolve: (answer: Answer) => void; reject: (error: Error) => void };
const useCanvas = createStore<{ open: boolean }>()(() => ({ open: false }));
const waiting = new Map<number, Waiting>();
let lastId = 0;
let runNow: ((id: number, task: Task) => void) | null = null;
let closing: ReturnType<typeof setTimeout> | null = null;

function finish(id: number, work: (entry: Waiting) => void): void {
  const entry = waiting.get(id);
  if (!entry) return;
  waiting.delete(id);
  work(entry);
  // The page holds memory: it goes a little after the last picture.
  if (waiting.size === 0) {
    closing = setTimeout(() => {
      if (waiting.size > 0) return;
      runNow = null;
      useCanvas.setState({ open: false });
    }, 4000);
  }
}

function onCanvas(task: Task): Promise<Answer> {
  return new Promise((resolve, reject) => {
    if (closing) clearTimeout(closing);
    const id = (lastId += 1);
    waiting.set(id, { task, resolve, reject });
    useCanvas.setState({ open: true });
    runNow?.(id, task);
    setTimeout(() => finish(id, (entry) => entry.reject(new Error('timeout'))), 60_000);
  });
}

export const editPicture = async (base64: string, mimeType: string, edit: PictureEdit) => (await onCanvas({ kind: 'edit', base64, mimeType, edit })) as { base64: string; width: number; height: number };
/** 64 bits and an average colour that stay nearly the same for the same picture in another size or quality. */
export const pictureHash = async (base64: string, mimeType: string) => ((await onCanvas({ kind: 'hash', base64, mimeType })) as { hash: string }).hash;

export const CanvasHost = memo(function CanvasHost() {
  const open = useCanvas((state) => state.open);
  const view = useRef<WebView>(null);
  if (!open) return null;
  const onMessage = (data: string) => {
    const { id, failed, ...answer } = JSON.parse(data) as { id: number; failed?: string } & Answer;
    if (id !== 0) {
      finish(id, (entry) => (failed ? entry.reject(new Error(failed)) : entry.resolve(answer as Answer)));
      return;
    }
    const run = (next: number, task: Task) => view.current?.injectJavaScript(`run(${next}, ${JSON.stringify(task)}); true;`);
    startCanvas(run);
  };
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
      <WebView ref={view} source={{ html: PAGE }} originWhitelist={['about:blank']} onMessage={(event) => onMessage(event.nativeEvent.data)} />
    </View>
  );
});

function startCanvas(run: (id: number, task: Task) => void): void {
  runNow = run;
  for (const [id, { task }] of waiting) run(id, task);
}
