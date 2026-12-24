"use client";

import { openHelp, useHasHelp } from "@/app/ui/help/open-help";
import { HelpIcon } from "@/app/ui/icons";
import { menuItemClass } from "@/app/ui/nav-item-class";

/** Help in the phone's menu: closes the menu and opens the panel. */
export function HelpRow() {
  if (!useHasHelp()) return null;
  return (
    <div className="px-3 pb-3">
      <button type="button" data-closes-menu className={`${menuItemClass(false, false)} w-full`} onClick={() => openHelp("start")}>
        <HelpIcon className="size-5 shrink-0" />
        Help
      </button>
    </div>
  );
}
