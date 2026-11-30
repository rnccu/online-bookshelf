// 掃描書背 ISBN 條碼：用相機讀 EAN-13，只接受 978／979 開頭的 ISBN。
// 瀏覽器內建 BarcodeDetector（Android Chrome）就直接用；Safari 等沒有的瀏覽器，載入網站內附的 zxing-wasm（約 1 MB，第一次掃描才下載）。
import { normIsbn } from "./isbn.js?v=20261130043621";

const VENDOR = new URL("../vendor/barcode-detector/", import.meta.url);
let detectorP = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = Object.assign(document.createElement("script"), { src, async: true });
    s.onload = res; s.onerror = () => rej(new Error("條碼元件載入失敗"));
    document.head.append(s);
  });
}

async function getDetector() {
  const formats = ["ean_13"];
  if ("BarcodeDetector" in window) {
    try { if ((await BarcodeDetector.getSupportedFormats()).includes("ean_13")) return new BarcodeDetector({ formats }); } catch { /* 改用內附元件 */ }
  }
  if (!window.BarcodeDetectionAPI) await loadScript(new URL("ponyfill.js", VENDOR).href);
  const api = window.BarcodeDetectionAPI;
  await api.prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith(".wasm") ? new URL(path, VENDOR).href : prefix + path) },
    fireImmediately: true,
  });
  return new api.BarcodeDetector({ formats });
}

export const canScan = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

/**
 * 開啟掃描畫面。成功回傳 ISBN-13 字串；按取消回傳 null；無法使用相機時丟出錯誤（message 可直接顯示給使用者）。
 */
export function scanIsbn() {
  return new Promise((resolve, reject) => {
    const d = document.createElement("dialog");
    d.className = "scan";
    d.setAttribute("aria-label", "掃描 ISBN 條碼");
    d.innerHTML = `<video playsinline muted autoplay></video>
      <div class="scan-frame" aria-hidden="true"><i></i></div>
      <div class="scan-ui">
        <p class="scan-hint" role="status" aria-live="polite">正在開啟相機…</p>
        <button type="button" class="btn scan-cancel">取消</button>
      </div>`;
    document.body.append(d);
    const video = d.querySelector("video"), hint = d.querySelector(".scan-hint");
    let stream = null, done = false, timer = 0, lastBad = "";

    const finish = (val, err) => {
      if (done) return; done = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
      if (d.open) d.close();
      d.remove();
      err ? reject(err) : resolve(val);
    };
    d.querySelector(".scan-cancel").onclick = () => finish(null);
    d.addEventListener("cancel", e => { e.preventDefault(); finish(null); });   // Esc
    d.showModal();

    (async () => {
      try {
        const [s, det] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } }),
          getDetector(),
        ]);
        stream = s;
        if (done) return s.getTracks().forEach(t => t.stop());
        video.srcObject = s;
        await video.play().catch(() => {});
        hint.textContent = "把書背上的 ISBN 條碼對準框內";
        const tick = async () => {
          if (done) return;
          try {
            if (video.readyState >= 2) {
              for (const c of await det.detect(video)) {
                const raw = (c.rawValue || "").replace(/\D/g, "");
                const n = normIsbn(raw);
                if (n && /^97[89]/.test(raw)) {
                  if (navigator.vibrate) navigator.vibrate(40);
                  return finish(n);
                }
                if (raw && raw !== lastBad) { lastBad = raw; hint.textContent = "這是商品條碼，不是 ISBN。請改掃旁邊標著「ISBN」字樣的那一條。"; }
              }
            }
          } catch { /* 單一畫格辨識失敗就略過 */ }
          timer = setTimeout(tick, 120);
        };
        tick();
      } catch (e) {
        const name = e?.name || "";
        const msg = name === "NotAllowedError" || name === "SecurityError"
          ? "沒有相機權限。請在瀏覽器設定中允許這個網站使用相機，或直接輸入 ISBN。"
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "找不到可用的相機，請直接輸入 ISBN。"
            : name === "NotReadableError" ? "相機正被其他 App 使用，請關閉後再試一次。"
              : "無法啟動掃描，請直接輸入 ISBN。";
        finish(null, new Error(msg));
      }
    })();
  });
}
