"use client";
import { useEffect, useRef, useState } from "react";
import { GripHorizontal, Minus, Plus } from "lucide-react";
/** Shared controls for inspectors and settings windows. */
export default function FloatingControls() {
  const ref = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const controls = ref.current!, header = controls.parentElement!;
    const panel = controls.closest<HTMLElement>(".modal,.inspector")!;
    const drag = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button,input,select,textarea")) return;
      e.preventDefault();
      const r = panel.getBoundingClientRect(), x = e.clientX, y = e.clientY;
      Object.assign(panel.style, { position: "fixed", left: r.left + "px", top: r.top + "px", right: "auto", bottom: "auto", transform: "none", width: r.width + "px", maxHeight: "calc(100dvh - 16px)" });
      const move = (ev: PointerEvent) => {
        panel.style.left = Math.max(8, Math.min(window.innerWidth - Math.min(r.width, window.innerWidth - 16) - 8, r.left + ev.clientX - x)) + "px";
        panel.style.top = Math.max(8, Math.min(window.innerHeight - 52, r.top + ev.clientY - y)) + "px";
      };
      const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop, { once: true }); window.addEventListener("pointercancel", stop, { once: true });
    };
    header.classList.add("floating-header");
    header.addEventListener("pointerdown", drag);
    return () => header.removeEventListener("pointerdown", drag);
  }, []);
  return <div className="floating-controls" ref={ref}>
    <span className="floating-grip" title="Kéo thanh tiêu đề để di chuyển"><GripHorizontal size={15}/></span>
    <button aria-label={collapsed ? "Mở rộng bảng" : "Thu gọn bảng"} aria-expanded={!collapsed} onClick={() => {
      const panel = ref.current!.closest<HTMLElement>(".modal,.inspector")!;
      panel.classList.toggle("floating-collapsed", !collapsed);
      setCollapsed(!collapsed);
    }}>{collapsed ? <Plus size={14}/> : <Minus size={14}/>}</button>
  </div>;
}
