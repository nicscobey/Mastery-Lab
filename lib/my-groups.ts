// A student's own groups and teams: shapes and words. Pure.

export type MyGroup = {
  setId: string;
  name: string;
  courseId: string;
  course: string;
  pickUntil: string | null;
  /** Teams they can still pick. */
  picking: boolean;
  /** The group they're in. */
  group: string | null;
  others: string[];
};

export type TeamsToPick = {
  setId: string;
  name: string;
  courseId: string;
  course: string;
  teacher: string;
  max: number;
  until: string;
  open: boolean;
  /** The team they're on. */
  mine: string | null;
  teams: { id: string; name: string; members: string[] }[];
};

export const spotsLeft = (members: number, max: number) => (members >= max ? "Full" : `${max - members} ${max - members === 1 ? "spot" : "spots"} left`);
