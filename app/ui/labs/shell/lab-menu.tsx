"use client";

import { useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { CHANNELS, type ChannelId } from "./radio/radio";
import type { GraphicsSetting, Quality } from "./stage/quality";

/**
 * The Menu (top right), the same in every lab: graphics, the radio, the
 * lab's own items (`items`, given a way to close the menu), then Controls
 * and Leave lab. A click anywhere else closes it.
 */
export function LabMenu({
  graphics,
  quality,
  onGraphics,
  channel,
  onChannel,
  items,
  onControls,
  onLeave,
}: {
  graphics: GraphicsSetting;
  /** The level Auto has chosen, shown beside it. */
  quality: Quality;
  onGraphics: (g: GraphicsSetting) => void;
  channel: ChannelId;
  onChannel: (c: ChannelId) => void;
  items?: (close: () => void) => React.ReactNode;
  onControls: () => void;
  onLeave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="lab-menu" className={`${secondaryButtonClass} gap-2`} data-testid="menu">
        <svg viewBox="0 0 16 12" className="h-3 w-4 fill-current" aria-hidden>
          <path d="M0 0h16v2H0zM0 5h16v2H0zM0 10h16v2H0z" />
        </svg>
        Menu
      </button>
      {open && (
        <>
          {/* A click anywhere else closes it. */}
          <div className="fixed inset-0" onPointerDown={close} aria-hidden />
          <div id="lab-menu" role="group" aria-label="Menu" className="absolute top-full right-0 paper mt-2 w-80 space-y-3 rounded-[10px] border-[1.5px] border-navy bg-white p-4 shadow-xl" data-testid="menu-panel">
            <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-700">
              Graphics
              <select
                value={graphics}
                onChange={(e) => onGraphics(e.target.value as GraphicsSetting)}
                className="min-h-10 rounded-md border-[1.5px] border-box bg-white px-2 font-semibold text-brand-700"
                data-testid="graphics"
              >
                <option value="auto">Auto{graphics === "auto" ? ` (${quality})` : ""}</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-700">
              Radio
              <select
                value={channel}
                onChange={(e) => onChannel(e.target.value as ChannelId)}
                className="max-w-52 min-h-10 rounded-md border-[1.5px] border-box bg-white px-2 font-semibold text-brand-700"
                data-testid="radio"
              >
                {CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id === "off" ? "Off" : `${c.name} (${c.style})`}
                  </option>
                ))}
              </select>
            </label>
            {items?.(close)}
            <div className="flex gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  close();
                  onControls();
                }}
                className={`${secondaryButtonClass} flex-1`}
                data-testid="menu-controls"
              >
                Controls
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  onLeave();
                }}
                className={`${secondaryButtonClass} flex-1`}
                data-testid="leave-lab"
              >
                Leave lab
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
