import type { Quality } from "../stage/quality";
import { buildSaltyGeometry } from "./build";
import type { FurStyle } from "./fur";
import { pack } from "./pack";

// Builds Salty's geometry off the page (load.ts starts it on the start card).

type In = { quality: Quality; furStyle: FurStyle };
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<In>) => void) | null;
  postMessage: (message: unknown, transfer: Transferable[]) => void;
};

scope.onmessage = (e) => {
  try {
    const { packed, transfer } = pack(buildSaltyGeometry(e.data.quality, e.data.furStyle));
    scope.postMessage({ ok: true, packed }, transfer);
  } catch (err) {
    scope.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) }, []);
  }
};
