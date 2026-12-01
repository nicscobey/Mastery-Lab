import { useId } from "react";
import { BURETTE_CAPACITY_ML } from "@/lib/labs/titration/constants";
import { toCss, type RGBA } from "@/lib/labs/titration/indicators";

// The static titration bench, drawn in SVG (viewBox 1000 × 700). Everything
// that changes comes in as props computed by the chemistry engine; this file
// only draws. The left 260 units are left empty for Salty and his dialogue.

export type SceneProps = {
  /** Burette scale reading, mL (0.05 mL resolution). */
  buretteReadingML: number;
  /** Liquid in the flask, mL. */
  flaskVolumeML: number;
  /** Indicator color in the flask, or null for no indicator. */
  indicatorColor: RGBA | null;
  /** Engine pH. */
  pH: number;
  /** Plain-language description for screen readers. */
  description: string;
};

const VIEW_W = 1000;
const VIEW_H = 700;
const BENCH_Y = 592; // where standing objects rest

// Burette geometry.
const BX = 470; // center x
const B_TOP = 24;
const B_ZERO = 48; // y of the 0.00 mL line
const PX_PER_ML = 6; // so 50.00 mL is at y 348
const B_FIFTY = B_ZERO + BURETTE_CAPACITY_ML * PX_PER_ML;
const B_TUBE_END = B_FIFTY + 14;
const B_OUTER = 7;
const B_INNER = 5;

// Flask geometry (250 mL Erlenmeyer).
const FX = 470;
const F_BOTTOM = 580; // outer base, sits on the tile
const F_INNER_BOTTOM = 578;
const F_SHOULDER = 470;
const F_BASE_R = 74;
const F_NECK_R = 21;
const F_INNER_BASE_R = 71;
const F_INNER_NECK_R = 19;

const GLASS = "rgba(226, 238, 248, 0.35)";
const GLASS_STROKE = "#8aa1b4";
const NAOH_COLOR = "rgba(196, 220, 240, 0.7)";
const WATER_COLOR = "rgba(205, 226, 242, 0.55)";
const INK = "#1f2937";

/** Height of liquid in the conical part of the flask for a volume (frustum), in SVG units. */
function flaskLiquidHeight(volumeML: number): number {
  const H = F_INNER_BOTTOM - F_SHOULDER;
  const radiusAt = (h: number) => F_INNER_BASE_R - ((F_INNER_BASE_R - F_INNER_NECK_R) * h) / H;
  const frustum = (h: number) => {
    const r = radiusAt(h);
    return (Math.PI * h * (F_INNER_BASE_R ** 2 + F_INNER_BASE_R * r + r * r)) / 3;
  };
  const perML = frustum(H) / 250; // the shoulder is the 250 mL mark
  const target = Math.max(0, volumeML) * perML;
  if (target >= frustum(H)) return H;
  let lo = 0;
  let hi = H;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (frustum(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function TitrationScene({ buretteReadingML, flaskVolumeML, indicatorColor, pH, description }: SceneProps) {
  const id = useId().replace(/:/g, "");
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
      className="h-full w-full overflow-visible font-sans"
      data-testid="titration-scene"
    >
      <title id={titleId}>Titration lab bench</title>
      <desc id={descId}>{description}</desc>
      <defs>
        <clipPath id={`${id}-flask-inner`}>
          <path d={flaskPath(F_INNER_BOTTOM, F_INNER_BASE_R, F_INNER_NECK_R, 0)} />
        </clipPath>
        <clipPath id={`${id}-burette-inner`}>
          <rect x={BX - B_INNER} y={B_TOP} width={B_INNER * 2} height={B_TUBE_END - B_TOP} />
        </clipPath>
      </defs>

      <Room />
      <RingStand />
      <Burette readingML={buretteReadingML} clipId={`${id}-burette-inner`} />
      <BuretteCloseUp readingML={buretteReadingML} clipId={`${id}-closeup`} />
      <Flask volumeML={flaskVolumeML} indicatorColor={indicatorColor} clipId={`${id}-flask-inner`} />
      <PHMeter pH={pH} />
      <WashBottle />
      <IndicatorBottles />
      <StockBottle x={830} label={["0.100 M", "NaOH"]} cap="#00284d" liquid="rgba(200, 222, 240, 0.7)" />
      <StockBottle x={910} label={["Unknown", "HCl"]} cap="#9f1d1d" liquid="rgba(214, 232, 244, 0.7)" />
      <Pipette />
    </svg>
  );
}

// ---------------------------------------------------------------- room

// The room extends past the viewBox on both sides (the SVG overflows its
// box), so the scene fills wider screens instead of showing white strips.
const ROOM_L = -1000;
const ROOM_W = 3000;

function Room() {
  const tiles = Array.from({ length: 76 }, (_, i) => ROOM_L + i * 40);
  return (
    <g aria-hidden="true">
      {/* Wall and tiled backsplash */}
      <rect x={ROOM_L} y={-400} width={ROOM_W} height={BENCH_Y + 400} fill="#edf1f5" />
      <rect x={ROOM_L} y={518} width={ROOM_W} height={BENCH_Y - 518} fill="#e1e8ee" />
      <line x1={ROOM_L} y1={518} x2={ROOM_L + ROOM_W} y2={518} stroke="#cfd8e0" />
      <line x1={ROOM_L} y1={555} x2={ROOM_L + ROOM_W} y2={555} stroke="#d5dde5" />
      {tiles.map((x) => (
        <line key={x} x1={x} y1={518} x2={x} y2={BENCH_Y} stroke="#d5dde5" />
      ))}
      {/* Countertop (black epoxy) and cabinets */}
      <rect x={ROOM_L} y={584} width={ROOM_W} height={20} fill="#3a4651" />
      <rect x={ROOM_L} y={604} width={ROOM_W} height={10} fill="#2b343d" />
      <rect x={ROOM_L} y={614} width={ROOM_W} height={VIEW_H - 614 + 400} fill="#d8c6a8" />
      {[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
        <g key={i}>
          <rect x={14 + i * 198} y={626} width={182} height={64} rx={3} fill="none" stroke="#bda886" strokeWidth={2} />
          <rect x={94 + i * 198} y={636} width={22} height={4} rx={2} fill="#8f7a58" />
        </g>
      ))}
    </g>
  );
}

function RingStand() {
  return (
    <g aria-hidden="true">
      <rect x={400} y={584} width={210} height={8} rx={2} fill="#56616b" />
      <rect x={586} y={30} width={7} height={556} rx={3} fill="#8c97a1" />
      <rect x={587} y={30} width={2} height={556} fill="#b4bcc4" />
      {/* White tile under the flask */}
      <rect x={404} y={578} width={132} height={6} fill="#ffffff" stroke="#cbd5df" />
      {/* Burette clamp */}
      {/* Burette clamp, between the 10 and 15 mL labels */}
      <rect x={BX + 9} y={120} width={586 - (BX + 9)} height={7} rx={2} fill="#6b7680" />
      <rect x={BX - 12} y={113} width={6} height={20} rx={2} fill="#4b5563" />
      <rect x={BX + 6} y={113} width={6} height={20} rx={2} fill="#4b5563" />
      <rect x={580} y={114} width={18} height={18} rx={3} fill="#4b5563" />
    </g>
  );
}

// ---------------------------------------------------------------- burette

function Burette({ readingML, clipId }: { readingML: number; clipId: string }) {
  const level = B_ZERO + Math.min(BURETTE_CAPACITY_ML, Math.max(0, readingML)) * PX_PER_ML;
  const lines = [];
  for (let i = 0; i <= BURETTE_CAPACITY_ML * 10; i += 1) {
    const y = B_ZERO + (i / 10) * PX_PER_ML;
    const major = i % 10 === 0;
    const half = i % 5 === 0;
    lines.push(
      <line
        key={i}
        x1={BX - B_OUTER}
        x2={BX - B_OUTER + (major ? 9 : half ? 6 : 3.5)}
        y1={y}
        y2={y}
        stroke={INK}
        strokeWidth={major ? 0.55 : 0.22}
      />,
    );
  }
  const labels = Array.from({ length: 11 }, (_, i) => i * 5);

  return (
    <g data-testid="burette">
      {/* Liquid: meniscus at the reading, filled down through the tip */}
      <g clipPath={`url(#${clipId})`}>
        <path
          d={`M ${BX - B_INNER} ${level - 2.2} Q ${BX} ${level + 2.2} ${BX + B_INNER} ${level - 2.2} L ${BX + B_INNER} ${B_TUBE_END} L ${BX - B_INNER} ${B_TUBE_END} Z`}
          fill={NAOH_COLOR}
        />
        <path
          d={`M ${BX - B_INNER} ${level - 2.2} Q ${BX} ${level + 2.2} ${BX + B_INNER} ${level - 2.2}`}
          fill="none"
          stroke="rgba(40, 70, 100, 0.75)"
          strokeWidth={0.8}
          data-testid="burette-meniscus"
          data-y={level.toFixed(2)}
        />
      </g>
      <path
        d={`M ${BX - 2.6} ${B_TUBE_END + 30} L ${BX + 2.6} ${B_TUBE_END + 30} L ${BX + 1.4} ${B_TUBE_END + 72} L ${BX - 1.4} ${B_TUBE_END + 72} Z`}
        fill={NAOH_COLOR}
      />
      {/* Glass tube, taper and tip */}
      <path
        d={`M ${BX - B_OUTER - 1.5} ${B_TOP} L ${BX - B_OUTER} ${B_TOP + 4} L ${BX - B_OUTER} ${B_TUBE_END} L ${BX - 4} ${B_TUBE_END + 10}
            L ${BX + 4} ${B_TUBE_END + 10} L ${BX + B_OUTER} ${B_TUBE_END} L ${BX + B_OUTER} ${B_TOP + 4} L ${BX + B_OUTER + 1.5} ${B_TOP}`}
        fill={GLASS}
        stroke={GLASS_STROKE}
        strokeWidth={1.2}
      />
      <path
        d={`M ${BX - 3.5} ${B_TUBE_END + 30} L ${BX + 3.5} ${B_TUBE_END + 30} L ${BX + 1.8} ${B_TUBE_END + 74} L ${BX - 1.8} ${B_TUBE_END + 74} Z`}
        fill={GLASS}
        stroke={GLASS_STROKE}
        strokeWidth={1}
      />
      <line x1={BX + 3.5} y1={B_TOP + 6} x2={BX + 3.5} y2={B_TUBE_END - 4} stroke="rgba(255,255,255,0.8)" strokeWidth={1.2} />
      {/* Graduations: major every 1 mL, labeled every 5 mL, minor every 0.1 mL */}
      <g aria-hidden="true">{lines}</g>
      {labels.map((mL) => (
        <text
          key={mL}
          x={BX - B_OUTER - 3}
          y={B_ZERO + mL * PX_PER_ML + 2.5}
          textAnchor="end"
          fontSize={7.5}
          fill={INK}
          aria-hidden="true"
        >
          {mL}
        </text>
      ))}
      <text x={BX + B_OUTER + 4} y={B_ZERO - 8} fontSize={7} fill="#475569" aria-hidden="true">
        mL
      </text>
      {/* Stopcock (closed: handle across the tube) */}
      <rect x={BX - 6} y={B_TUBE_END + 10} width={12} height={20} rx={2} fill="#e8edf2" stroke="#94a3b8" />
      <rect x={BX - 22} y={B_TUBE_END + 17} width={44} height={6} rx={3} fill="#1d4f91" />
      <circle cx={BX} cy={B_TUBE_END + 20} r={4} fill="#163d70" />
    </g>
  );
}

/** Magnified view of the burette around the current reading, so 0.1 mL lines can be read. */
function BuretteCloseUp({ readingML, clipId }: { readingML: number; clipId: string }) {
  const panel = { x: 720, y: 28, w: 250, h: 306 };
  const win = { x: 790, y: 62, w: 120, h: 248 };
  const scale = 40; // px per mL
  const center = Math.min(BURETTE_CAPACITY_ML, Math.max(0, readingML));
  const yFor = (mL: number) => win.y + win.h / 2 + (mL - center) * scale;
  const tubeL = win.x + 25;
  const tubeR = win.x + win.w - 25;
  const levelY = yFor(center);

  const lines = [];
  const from = Math.max(0, Math.floor((center - 3.5) * 10));
  const to = Math.min(BURETTE_CAPACITY_ML * 10, Math.ceil((center + 3.5) * 10));
  for (let i = from; i <= to; i += 1) {
    const y = yFor(i / 10);
    const major = i % 10 === 0;
    const half = i % 5 === 0;
    lines.push(
      <line
        key={i}
        x1={tubeL}
        x2={tubeL + (major ? 44 : half ? 30 : 18)}
        y1={y}
        y2={y}
        stroke={INK}
        strokeWidth={major ? 1.4 : 0.8}
      />,
    );
    if (major) {
      lines.push(
        <text key={`t${i}`} x={tubeL - 6} y={y + 4} textAnchor="end" fontSize={12} fill={INK}>
          {i / 10}
        </text>,
      );
    }
  }

  // Leader from the close-up to the spot on the burette.
  const spotY = B_ZERO + center * PX_PER_ML;
  return (
    <g data-testid="burette-closeup" aria-hidden="true">
      <line x1={BX + 14} y1={spotY} x2={panel.x} y2={panel.y + panel.h / 2} stroke="#80aad0" strokeDasharray="4 3" />
      <circle cx={BX} cy={spotY} r={13} fill="none" stroke="#80aad0" strokeWidth={1.5} />
      <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} rx={10} fill="#ffffff" stroke="#cbd5e1" />
      <text x={panel.x + 14} y={panel.y + 22} fontSize={13} fontWeight={600} fill="#003260">
        Burette close-up
      </text>
      <defs>
        <clipPath id={clipId}>
          <rect x={win.x} y={win.y} width={win.w} height={win.h} rx={6} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x={win.x} y={win.y} width={win.w} height={win.h} fill="#f4f7fa" />
        <path
          d={`M ${tubeL} ${levelY - 9} Q ${(tubeL + tubeR) / 2} ${levelY + 9} ${tubeR} ${levelY - 9} L ${tubeR} ${win.y + win.h} L ${tubeL} ${win.y + win.h} Z`}
          fill={NAOH_COLOR}
        />
        <path
          d={`M ${tubeL} ${levelY - 9} Q ${(tubeL + tubeR) / 2} ${levelY + 9} ${tubeR} ${levelY - 9}`}
          fill="none"
          stroke="rgba(40, 70, 100, 0.85)"
          strokeWidth={1.6}
        />
        <rect x={tubeL} y={win.y - 2} width={tubeR - tubeL} height={win.h + 4} fill="none" stroke={GLASS_STROKE} strokeWidth={2} />
        {lines}
      </g>
      <rect x={win.x} y={win.y} width={win.w} height={win.h} rx={6} fill="none" stroke="#cbd5e1" />
      <text x={panel.x + panel.w / 2} y={panel.y + panel.h - 10} textAnchor="middle" fontSize={11} fill="#475569">
        Read at the bottom of the meniscus
      </text>
    </g>
  );
}

// ---------------------------------------------------------------- flask

/** Erlenmeyer outline: base at `bottom`, base half-width `baseR`, neck half-width `neckR`. */
function flaskPath(bottom: number, baseR: number, neckR: number, lip: number) {
  const neckTop = 436;
  return [
    `M ${FX - baseR + 4} ${bottom}`,
    `Q ${FX - baseR - 2} ${bottom} ${FX - baseR} ${bottom - 6}`,
    `L ${FX - neckR} ${F_SHOULDER}`,
    `L ${FX - neckR} ${neckTop}`,
    lip ? `L ${FX - neckR - lip} ${neckTop - 2} L ${FX - neckR - lip} ${neckTop - 6} L ${FX + neckR + lip} ${neckTop - 6} L ${FX + neckR + lip} ${neckTop - 2}` : `L ${FX + neckR} ${neckTop}`,
    `L ${FX + neckR} ${neckTop}`,
    `L ${FX + neckR} ${F_SHOULDER}`,
    `L ${FX + baseR} ${bottom - 6}`,
    `Q ${FX + baseR + 2} ${bottom} ${FX + baseR - 4} ${bottom}`,
    "Z",
  ].join(" ");
}

function Flask({ volumeML, indicatorColor, clipId }: { volumeML: number; indicatorColor: RGBA | null; clipId: string }) {
  const h = flaskLiquidHeight(volumeML);
  const top = F_INNER_BOTTOM - h;
  const marks = [50, 100, 150, 200];
  return (
    <g data-testid="flask">
      <g clipPath={`url(#${clipId})`}>
        <rect x={FX - 80} y={top} width={160} height={h + 2} fill={WATER_COLOR} />
        {indicatorColor && (
          <rect
            x={FX - 80}
            y={top}
            width={160}
            height={h + 2}
            fill={toCss(indicatorColor)}
            data-testid="flask-liquid-color"
            data-color={toCss(indicatorColor)}
          />
        )}
        <line x1={FX - 80} x2={FX + 80} y1={top} y2={top} stroke="rgba(60, 90, 120, 0.5)" strokeWidth={0.8} />
      </g>
      <rect x={FX - 80} y={top} width={0} height={0} data-testid="flask-liquid" data-top={top.toFixed(2)} />
      <path d={flaskPath(F_BOTTOM, F_BASE_R, F_NECK_R, 4)} fill={GLASS} stroke={GLASS_STROKE} strokeWidth={1.6} />
      <path d={`M ${FX + 30} ${F_SHOULDER + 18} L ${FX + 56} ${F_BOTTOM - 22}`} stroke="rgba(255,255,255,0.85)" strokeWidth={2} strokeLinecap="round" />
      {/* Approximate volume marks */}
      <g aria-hidden="true">
        {marks.map((mL) => {
          const y = F_INNER_BOTTOM - flaskLiquidHeight(mL);
          const half = F_INNER_BASE_R - ((F_INNER_BASE_R - F_INNER_NECK_R) * (F_INNER_BOTTOM - y)) / (F_INNER_BOTTOM - F_SHOULDER);
          return (
            <g key={mL}>
              <line x1={FX - half + 6} x2={FX - half + 16} y1={y} y2={y} stroke="#64748b" strokeWidth={0.8} />
              <text x={FX - half + 19} y={y + 2.5} fontSize={6.5} fill="#64748b">
                {mL}
              </text>
            </g>
          );
        })}
        <text x={FX + 24} y={F_SHOULDER + 46} fontSize={8} fill="#64748b">
          250 mL
        </text>
      </g>
    </g>
  );
}

// ---------------------------------------------------------------- pH meter and probe

function PHMeter({ pH }: { pH: number }) {
  const probeX = 484;
  return (
    <g data-testid="ph-meter">
      {/* Probe clamp from the stand */}
      <rect x={probeX + 4} y={408} width={586 - probeX - 4} height={6} rx={2} fill="#6b7680" />
      {/* Cable */}
      <path d={`M ${probeX} 398 C 540 400, 650 430, 700 496`} fill="none" stroke="#1f2937" strokeWidth={2.5} />
      {/* Probe body and glass bulb */}
      <rect x={probeX - 3.5} y={396} width={7} height={170} rx={3} fill="#2f3b47" />
      <rect x={probeX - 2.5} y={540} width={5} height={30} fill="rgba(226,238,248,0.8)" stroke="#8aa1b4" strokeWidth={0.6} />
      <circle cx={probeX} cy={573} r={3.6} fill="rgba(226,238,248,0.9)" stroke="#8aa1b4" strokeWidth={0.6} />
      {/* Meter */}
      <rect x={640} y={496} width={130} height={96} rx={10} fill="#f8fafc" stroke="#94a3b8" strokeWidth={1.5} />
      <rect x={652} y={508} width={106} height={44} rx={5} fill="#00122a" />
      <text x={662} y={522} fontSize={9} fill="#5cc285" className="font-mono">
        pH
      </text>
      <text
        x={750}
        y={544}
        textAnchor="end"
        fontSize={24}
        fill="#7ce0a2"
        className="font-mono"
        data-testid="ph-readout"
      >
        {pH.toFixed(2)}
      </text>
      <circle cx={672} cy={572} r={6} fill="#cbd5e1" />
      <circle cx={692} cy={572} r={6} fill="#cbd5e1" />
      <text x={740} y={576} textAnchor="middle" fontSize={8} fontWeight={600} fill="#475569" letterSpacing={0.5}>
        pH METER
      </text>
    </g>
  );
}

// ---------------------------------------------------------------- bench items

function WashBottle() {
  const x = 286;
  return (
    <g data-testid="wash-bottle" aria-hidden="true">
      <path d={`M ${x} 516 L ${x} 502 Q ${x} 494 ${x + 8} 494 L ${x + 26} 490`} fill="none" stroke="#cbd5e1" strokeWidth={3} strokeLinecap="round" />
      <rect x={x - 8} y={516} width={16} height={12} rx={2} fill="#1d4f91" />
      <rect x={x - 18} y={528} width={36} height={64} rx={9} fill="rgba(244, 248, 252, 0.95)" stroke="#a9b8c6" />
      <rect x={x - 15} y={550} width={30} height={40} rx={6} fill="rgba(205, 226, 242, 0.5)" />
      <text x={x} y={546} textAnchor="middle" fontSize={9} fontWeight={600} fill="#003260">
        H₂O
      </text>
    </g>
  );
}

function IndicatorBottles() {
  // Dropper bottles; labels run up the bottle so the full names fit.
  const bottles: { x: number; name: string; liquid: string }[] = [
    { x: 324, name: "phenolphthalein", liquid: "rgba(232, 238, 244, 0.9)" },
    { x: 353, name: "bromothymol blue", liquid: "rgba(46, 120, 150, 0.85)" },
    { x: 382, name: "methyl orange", liquid: "rgba(232, 112, 40, 0.9)" },
  ];
  return (
    <g data-testid="indicator-bottles" aria-hidden="true">
      {bottles.map((b) => (
        <g key={b.x}>
          <ellipse cx={b.x} cy={507} rx={5} ry={8} fill="#1f2937" />
          <rect x={b.x - 6} y={514} width={12} height={9} rx={1.5} fill="#334155" />
          <rect x={b.x - 12.5} y={523} width={25} height={69} rx={4} fill="rgba(140, 96, 44, 0.35)" stroke="#8a6a44" strokeWidth={0.8} />
          <rect x={b.x - 10.5} y={560} width={21} height={30} rx={2} fill={b.liquid} />
          <rect x={b.x - 8} y={527} width={16} height={61} rx={1.5} fill="#ffffff" />
          <text
            x={0}
            y={0}
            transform={`translate(${b.x + 2.6} ${557.5}) rotate(-90)`}
            textAnchor="middle"
            fontSize={7.2}
            fontWeight={600}
            fill="#003260"
          >
            {b.name}
          </text>
        </g>
      ))}
    </g>
  );
}

function StockBottle({ x, label, cap, liquid }: { x: number; label: [string, string]; cap: string; liquid: string }) {
  return (
    <g aria-hidden="true">
      <rect x={x - 13} y={482} width={26} height={14} rx={3} fill={cap} />
      <path
        d={`M ${x - 11} 496 L ${x + 11} 496 L ${x + 11} 506 Q ${x + 32} 510 ${x + 32} 526 L ${x + 32} 586 Q ${x + 32} 592 ${x + 26} 592 L ${x - 26} 592 Q ${x - 32} 592 ${x - 32} 586 L ${x - 32} 526 Q ${x - 32} 510 ${x - 11} 506 Z`}
        fill="rgba(232, 240, 247, 0.55)"
        stroke="#8aa1b4"
        strokeWidth={1.2}
      />
      <rect x={x - 29} y={532} width={58} height={57} rx={4} fill={liquid} />
      <rect x={x - 25} y={540} width={50} height={34} rx={3} fill="#ffffff" stroke="#cbd5e1" />
      <text x={x} y={554} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#003260">
        {label[0]}
      </text>
      <text x={x} y={567} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#003260">
        {label[1]}
      </text>
    </g>
  );
}

function Pipette() {
  return (
    <g data-testid="pipette" aria-hidden="true">
      {/* A 25.00 mL volumetric pipette resting on the front of the bench */}
      <rect x={780} y={595} width={198} height={3.5} rx={1.7} fill="rgba(232, 240, 247, 0.9)" stroke="#9fb3c4" strokeWidth={0.5} />
      <ellipse cx={892} cy={596.8} rx={34} ry={7.5} fill="rgba(240, 245, 250, 0.97)" stroke="#9fb3c4" strokeWidth={0.8} />
      <line x1={826} y1={592.5} x2={826} y2={601} stroke="#1f2937" strokeWidth={0.9} />
      <text x={892} y={599.6} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="#003260">
        25.00 mL
      </text>
    </g>
  );
}
