import React from "react";
import { Lock } from "lucide-react";

export interface BrowserFrameProps {
  src: string;
  mobileSrc?: string;
  alt: string;
  width: number;
  height: number;
  sizes?: string;
  url?: string;
  badge?: string;
  priority?: "eager" | "lazy";
  className?: string;
  overlayAction?: React.ReactNode;
}

/**
 * Consistent browser window frame for authentic MyZkool UI screenshots.
 */
export const BrowserFrame: React.FC<BrowserFrameProps> = ({
  src,
  mobileSrc,
  alt,
  width,
  height,
  sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 92vw, 720px",
  url = "app.myzkool.in",
  badge,
  priority = "lazy",
  className = "",
  overlayAction,
}) => {
  return (
    <div
      className={`rounded-2xl border border-[#E2E8F0] bg-white shadow-lg shadow-slate-900/5 overflow-hidden ${className}`}
    >
      {/* Minimal Browser Top Bar */}
      <div className="flex items-center justify-between px-3.5 sm:px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full bg-[#FCA5A5]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#FCD34D]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#86EFAC]" />
        </div>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white border border-[#E2E8F0] text-[11px] font-medium text-[#64748B] truncate max-w-[65%]">
          <Lock className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />
          <span className="truncate">{url}</span>
        </div>
        {badge ? (
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[10px] font-bold text-[#2563EB] shrink-0">
            {badge}
          </span>
        ) : (
          <span className="w-8 hidden sm:inline-block" aria-hidden="true" />
        )}
      </div>

      {/* Screenshot Viewport */}
      <div className="relative bg-[#F1F5F9]">
        <img
          src={src}
          srcSet={mobileSrc ? `${mobileSrc} 640w, ${src} 1024w` : undefined}
          sizes={mobileSrc ? sizes : undefined}
          alt={alt}
          width={width}
          height={height}
          loading={priority}
          decoding="async"
          className="w-full h-auto block object-cover object-top"
        />
        {overlayAction}
      </div>
    </div>
  );
};

export default BrowserFrame;
