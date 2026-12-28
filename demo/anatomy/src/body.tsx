import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { turnByHand, turnWithTable } from "@/app/ui/labs/shell/hologram/turntable";
import { lookOf, type Look, type Model, type Part } from "./model";

/** Blue for blood low in oxygen, as in a textbook: the veins, and the arteries to the lungs. */
const tint = (p: Part) => (p.sys === "heart" && !p.key && (/\bvein\b|vena cava|azygos/i.test(p.name) !== /pulmonary/i.test(p.name)) ? "#4c7dff" : undefined);

/** A model in the light, turning with the table. A click on a part picks it; a drag on it turns the table. */
export function Body({ model, look, onPick, onHover, at = [0, 0, 0], scale = 1, middle = 0, children }: {
  model: Model;
  look: (p: Part) => Look;
  onPick?: (p: Part) => void;
  onHover?: (p: Part | null) => void;
  at?: [number, number, number];
  scale?: number;
  /** The height on the model that sits at `at`, and that it turns and tilts round. */
  middle?: number;
  children?: React.ReactNode;
}) {
  const spin = useRef<THREE.Group>(null);
  useFrame(() => spin.current && turnWithTable(spin.current));
  const shown = useMemo(() => model.parts.map((p) => ({ p, look: look(p) })).filter((x) => x.look !== "hidden"), [model, look]);
  const partOf = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.object.userData.part as Part | undefined) ?? null;
  return (
    <group ref={spin} position={at} scale={scale}>
      <group
        position={[0, -middle, 0]}
        onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); turnByHand(e.nativeEvent); } }}
        onClick={(e) => { e.stopPropagation(); const p = partOf(e); if (p && e.delta <= 5) onPick?.(p); }}
        onPointerMove={(e) => { if (onHover && e.nativeEvent.buttons === 0) { e.stopPropagation(); onHover(partOf(e)); } }}
        onPointerOut={() => onHover?.(null)}
      >
        {shown.map(({ p, look: l }) => {
          const through = l === "ghost" || l === "skin" || l === "gold";
          return <mesh key={p.id} geometry={model.geo.get(p.id)} material={lookOf(l, p.sys, tint(p))} userData={{ part: p }} renderOrder={through ? 3 : 0} raycast={through ? () => null : THREE.Mesh.prototype.raycast} />;
        })}
      </group>
      {children}
    </group>
  );
}
