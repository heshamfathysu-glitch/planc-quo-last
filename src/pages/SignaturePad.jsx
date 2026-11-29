// Draw a signature with a finger, pen or mouse, or upload a signature / stamp
// image. Reports { img, w, h }: a trimmed PNG data URL and its size.
import { useEffect, useRef, useState } from "react";
import { toast } from "../ui.jsx";

const INK = "#0B1F5C";

// crop the drawing to its strokes (plus a margin) so it fills the PDF box
function trimmed(canvas) {
  const ctx = canvas.getContext("2d");
  const { width: W, height: H } = canvas;
  const data = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const m = 8;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
  x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  // at most 600 px wide keeps the saved record small
  const k = Math.min(1, 600 / w);
  const out = document.createElement("canvas");
  out.width = Math.round(w * k); out.height = Math.round(h * k);
  out.getContext("2d").drawImage(canvas, x0, y0, w, h, 0, 0, out.width, out.height);
  return { img: out.toDataURL("image/png"), w: out.width, h: out.height };
}

function fromFile(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 600 / im.naturalWidth, 300 / im.naturalHeight);
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * k));
      c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok({ img: c.toDataURL("image/png"), w: c.width, h: c.height });
    };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error("تعذرت قراءة الصورة")); };
    im.src = url;
  });
}

export default function SignaturePad({ value, onChange, disabled, allowUpload = true }) {
  const box = useRef(null);
  const file = useRef(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  const has = !!value?.img;

  useEffect(() => {
    if (has) return;
    const c = box.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = Math.round(c.clientWidth * ratio);
    c.height = Math.round(c.clientHeight * ratio);
    const ctx = c.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    setDirty(false);
  }, [has]);

  const at = (e) => {
    const r = box.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const down = (e) => {
    if (disabled) return;
    e.preventDefault();
    box.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const ctx = box.current.getContext("2d");
    const [x, y] = at(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setDirty(true);
  };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = box.current.getContext("2d");
    const [x, y] = at(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const up = () => { drawing.current = false; };

  function clear() {
    const c = box.current;
    if (!c) return;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setDirty(false);
  }
  function confirm() {
    const s = trimmed(box.current);
    if (!s) return toast("ارسم التوقيع أولا", "error");
    onChange(s);
  }
  async function upload(f) {
    if (!f) return;
    try { onChange(await fromFile(f)); } catch (e) { toast(e.message, "error"); }
  }

  if (has) {
    return (
      <div className="sigpad done">
        <img src={value.img} alt="التوقيع" />
        {!disabled && (
          <div className="row">
            <button type="button" className="lq sm" onClick={() => onChange({ img: "", w: 0, h: 0 })}>إعادة التوقيع</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="sigpad">
      <canvas
        ref={box} aria-label="مساحة التوقيع" role="img"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
      />
      <span className="hint" aria-hidden="true">{dirty ? "" : "وقّع هنا بإصبعك أو بالقلم أو بالفأرة"}</span>
      <div className="row">
        <button type="button" className="lq sm primary" disabled={disabled || !dirty} onClick={confirm}>اعتماد التوقيع</button>
        <button type="button" className="lq sm" disabled={disabled || !dirty} onClick={clear}>مسح</button>
        {allowUpload && (
          <>
            <button type="button" className="lq sm" disabled={disabled} onClick={() => file.current?.click()}>رفع صورة توقيع أو ختم</button>
            <input ref={file} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ""; }} />
          </>
        )}
      </div>
    </div>
  );
}
