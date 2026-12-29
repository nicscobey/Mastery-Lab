import type { BoneList } from "@/lib/labs/dissection/bones";

/** What the bone list step (bone-list-step.tsx) says to the library's Add, which doesn't load every bone's name. */
export type LibraryBones = { /** The lab can be added. */ ready: boolean; /** Classes that get `list` now: they had none. */ picks: string[]; list: BoneList; /** The list it will use, if it's going in one class. */ uses: string | null; /** What it says each class will use, by class. */ shown: Record<string, string> };
