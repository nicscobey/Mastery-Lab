/** What accepting an answer (or taking it back) did, in words: "9 scores went up by 1 point." */
export function acceptedLine({ students, points, byHand }: { students: number; points: number | null; byHand: number }, on: boolean): string {
  const by = points === null ? "" : ` by ${points} ${points === 1 ? "point" : "points"}`;
  const moved =
    students === 0
      ? on
        ? "Accepted. No scores changed."
        : "Taken back. No scores changed."
      : `${students} ${students === 1 ? "score" : "scores"} went ${on ? "up" : "back down"}${by}.`;
  return byHand === 0 ? moved : `${moved} ${byHand} you set by hand ${byHand === 1 ? "stays" : "stay"} the same.`;
}
