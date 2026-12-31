"use client";

import { WayBack } from "@/app/ui/way";
import type { StudentNote } from "@/lib/student-notes";
import { handInHistory } from "@/lib/grading-together-actions";
import { gradingNowText, scoreHistory, type ScoreLine, type Together } from "@/lib/grading-together";
import { NotesWhileGrading } from "@/app/ui/student-notes";
import { Message } from "@/app/ui/message";
import { useGradingNow } from "@/app/ui/grading-now";
import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ExcuseButton } from "@/app/ui/excuse-work";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { GraderPage } from "@/app/ui/grader/grader-page";
import { GroupScores } from "@/app/ui/grader/group-scores";
import { askConfirm, tell } from "@/app/ui/confirm";
import { useFollow } from "@/app/ui/use-follow";
import { SaveProblem, useSaver, type SaveState } from "@/app/ui/grader/use-saver";
import { OwnScore } from "@/app/ui/rubric/own-score";
import { AllRows, RowsState, ScoreRows } from "@/app/ui/rubric/score-rows";
import { rowPoints, rowsLeft, rowsSum } from "@/lib/rubric";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import {
  COLOR_HEX,
  COLOR_LABELS,
  commentsInOrder,
  fileSize,
  MARK_COLORS,
  markLabel,
  nextPinNumber,
  num,
  parseScore,
  rosterLine,
  shownName,
  stepStudent,
  switchable,
  TOOL_KEYS,
  TOOL_LABELS,
  type Mark,
  type MarkColor,
  type RosterStudent,
  type Tool,
} from "@/lib/grader";
import type { GraderGrade, GraderSetup, GraderStudent, SavedComment } from "@/lib/grader-data";
import { finishScore, mergeScores, openScore, sameScore, takeMerged, type Clash, type Score, type ScoreInput, type ScoreRules } from "@/lib/score-merge";
import {
  loadGraderStudentAction,
  regradeHandIn,
  removeHandInMark,
  removeTeacherComment,
  saveHandInGrade,
  saveHandInMark,
  saveTeacherComment,
  setGroupMemberScore,
  teacherCopyDataAction,
} from "@/lib/grader-actions";
import { drawPage, firstPage, openPdf } from "@/lib/grader-pdf";
import { setWorkExcused } from "@/lib/excuse-actions";
import { setLateWaiver } from "@/lib/late-policy-actions";
import { DOWNLOAD_FAILED, safeFileName, saveFile, teacherCopy } from "@/lib/hand-in/download";

// The grader (docs/hand-in-grader-calendar-design.md, Part 2;
// docs/review/grader.md): one student at a time, the pages in the middle,
// thumbnails on the left, the score on the right. Everything saves as the
// teacher works. J/K switch students (the next one is loaded ahead of time),
// C places a comment, 1–9 pick a level in the first rubric row without a score.

const TOOLS: Tool[] = ["select", "comment", "highlight", "draw", "text", "box", "check", "cross"];
const ZOOMS = [1, 1.25, 1.5, 2];
type Rotation = 0 | 90 | 180 | 270;
/** What the score panel holds, to save. `take`: puts in what someone else changed. */
type Typed = { input: ScoreInput; rules: ScoreRules; take: (sent: ScoreInput, merged: ScoreInput, rules: ScoreRules) => void };
type Undo = { before: Mark | null; after: Mark | null };

/** The roster in its periods; one group with no name when it's a single period. */
function byPeriod(roster: RosterStudent[]): [string | undefined, RosterStudent[]][] {
  const groups = new Map<string | undefined, RosterStudent[]>();
  for (const s of roster) groups.set(s.period, [...(groups.get(s.period) ?? []), s]);
  return [...groups];
}

export function Grader({
  courseId,
  activityId,
  resultsHref,
  className,
  setup,
  first,
  savedComments: initialComments,
  together,
  notes,
  hideNamesDefault,
}: {
  courseId: string;
  activityId: string;
  resultsHref: string;
  /** The class's name. */
  className: string;
  setup: GraderSetup;
  first: GraderStudent | null;
  savedComments: SavedComment[];
  /** More than one person grades this class. */
  together: Together | null;
  /** My notes to see while I grade, by student. */
  notes: Record<string, StudentNote[]>;
  hideNamesDefault: boolean;
}) {
  const { handIn } = setup;
  const [roster, setRoster] = useState<RosterStudent[]>(setup.roster);
  // Every period together: each student has their own period's assignment.
  const assignmentOf = useCallback((studentId: string) => setup.roster.find((s) => s.studentId === studentId)?.assignmentId ?? setup.assignmentId, [setup]);
  const [work, setWork] = useState<GraderStudent | null>(first);
  const [marks, setMarks] = useState<Mark[]>(first?.marks ?? []);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hide, setHide] = useState(hideNamesDefault);
  const [tool, setTool] = useState<Tool>("select");
  const [color, setColor] = useState<MarkColor>("red");
  const [zoom, setZoom] = useState(1);
  const [turns, setTurns] = useState<Record<number, Rotation>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo[]>([]);
  // The score panel starts from what's saved again each time this goes up.
  const [loads, setLoads] = useState(0);
  const [comments, setComments] = useState<SavedComment[]>(initialComments);
  const { state: saveState, saver } = useSaver();
  // Back on a page that was left: the list as it is now.
  useFollow(setup.roster, setRoster, saveState.kind !== "saved");
  // By hand-in version: the score as it was opened (or last saved) here, and what the panel holds now.
  const opened = useRef(new Map<string, { at: string | null; input: ScoreInput }>());
  const typed = useRef(new Map<string, Typed>());
  // Sent since then without an answer: any of these may be saved.
  const unanswered = useRef(new Map<string, ScoreInput[]>());
  // Loaded students; a copy older than 45 minutes loads again (its file links last an hour).
  const cache = useRef(new Map<string, { at: number; p: Promise<GraderStudent | null> }>());
  const switchedAt = useRef<number | null>(null);
  const [timing, setTiming] = useState<{ first: number | null; switch: number | null }>({ first: null, switch: null });

  // The middle column's width, for drawing pages.
  const middle = useRef<HTMLDivElement>(null);
  const [colWidth, setColWidth] = useState(0);
  useEffect(() => {
    const el = middle.current;
    if (!el) return;
    const measure = () => setColWidth(Math.max(240, Math.floor(el.clientWidth - 32)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pageWidth = Math.round(colWidth * zoom);

  const shownVersion = useRef<string | null>(null);
  useEffect(() => {
    shownVersion.current = work?.version.id ?? null;
  }, [work?.version.id]);
  const docKey = work ? work.version.id : "";
  const [doc, setDoc] = useState<{ key: string; doc: PDFDocumentProxy } | null>(null);
  const [pdfFailed, setPdfFailed] = useState(false);
  useEffect(() => {
    if (!work?.pdfUrl) return;
    let live = true;
    openPdf(work.version.id, work.pdfUrl).then(
      (d) => {
        if (live) {
          setDoc({ key: work.version.id, doc: d });
          setPdfFailed(false);
        }
      },
      () => {
        if (live) setPdfFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [work?.version.id, work?.pdfUrl]);

  const current = work?.studentId ?? null;
  const others = useGradingNow(activityId, current, together !== null);
  // The address names the student shown, so a reload stays on them.
  useEffect(() => {
    if (!first) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("student") === first.studentId) return;
    url.searchParams.set("student", first.studentId);
    window.history.replaceState(window.history.state, "", url);
  }, [first]);
  const name = (id: string) => shownName(roster, id, hide);

  // Load a student's work once; later asks get the same promise (preloading).
  const fetchStudent = useCallback(
    (studentId: string, versionId?: string) => {
      const key = versionId ? `${studentId}:${versionId}` : studentId;
      const had = cache.current.get(key);
      if (had && Date.now() - had.at < 45 * 60_000) return had.p;
      const p = loadGraderStudentAction(assignmentOf(studentId), studentId, versionId);
      p.then(
        (w) => w && opened.current.delete(w.version.id),
        () => cache.current.delete(key),
      );
      cache.current.set(key, { at: Date.now(), p });
      return p;
    },
    [assignmentOf],
  );

  // Preload the next student: their work, their PDF and page 1 at this width.
  useEffect(() => {
    if (!current || pageWidth <= 0) return;
    const next = stepStudent(roster, current, 1, others);
    if (!next) return;
    const t = setTimeout(() => {
      void fetchStudent(next.studentId).then((w) => {
        if (w?.pdfUrl) void firstPage(w.version.id, w.pdfUrl, pageWidth).catch(() => {});
      });
    }, 150);
    return () => clearTimeout(t);
  }, [current, roster, others, pageWidth, fetchStudent]);

  const show = useCallback(
    async (studentId: string, versionId?: string) => {
      saver.flush();
      switchedAt.current = performance.now();
      setTiming((t) => ({ ...t, switch: null }));
      setLoading(true);
      setLoadError(null);
      try {
        const w = await fetchStudent(studentId, versionId);
        if (!w) {
          setLoadError("This student hasn't handed anything in.");
          return;
        }
        // The cache keeps the first load; marks and the score may have changed since.
        setWork(w);
        setMarks(w.marks);
        setSelected(null);
        setUndo([]);
        setTurns({});
        const url = new URL(window.location.href);
        url.searchParams.set("student", studentId);
        if (versionId && versionId !== w.versions[0].id) url.searchParams.set("version", versionId);
        else url.searchParams.delete("version");
        window.history.replaceState(window.history.state, "", url);
      } catch {
        setLoadError("This student's work didn't load. Check your connection and try again.");
      } finally {
        setLoading(false);
      }
    },
    [fetchStudent, saver],
  );

  // A student's cached copy follows what's saved, so coming back shows it.
  const remember = useCallback(
    (change: Partial<GraderStudent>) => {
      if (!work) return;
      const next = { ...work, ...change };
      setWork(next);
      const isNewest = work.version.id === work.versions[0].id;
      const key = isNewest ? work.studentId : `${work.studentId}:${work.version.id}`;
      cache.current.set(key, { at: cache.current.get(key)?.at ?? Date.now(), p: Promise.resolve(next) });
    },
    [work],
  );
  useEffect(() => {
    if (!work) return;
    const isNewest = work.version.id === work.versions[0].id;
    const key = isNewest ? work.studentId : `${work.studentId}:${work.version.id}`;
    cache.current.set(key, { at: cache.current.get(key)?.at ?? Date.now(), p: Promise.resolve({ ...work, marks }) });
  }, [marks, work]);

  // Next.js keeps this page as it was when it's left. Coming back shows the
  // student as they're graded now, not as they were then.
  const left = useRef(false);
  const comeBack = useEffectEvent(async () => {
    if (!work || !(await saver.settled())) return;
    const newest = work.version.id === work.versions[0].id;
    cache.current.clear();
    const now = await fetchStudent(work.studentId, newest ? undefined : work.version.id).catch(() => null);
    if (!now || saver.busy) return;
    setWork((w) => (w?.studentId === now.studentId ? now : w));
    setMarks(now.marks);
    setLoads((n) => n + 1);
  });
  useEffect(() => {
    if (left.current) void comeBack();
    return () => {
      left.current = true;
    };
  }, []);

  const step = useCallback(
    (by: 1 | -1) => {
      if (!current) return;
      const s = stepStudent(roster, current, by, others);
      if (s) void show(s.studentId);
    },
    [current, roster, others, show],
  );

  // ---- Marks ----
  const versionId = work?.version.id ?? null;
  const sendMark = useCallback(
    (m: Mark) => {
      if (!versionId) return;
      const vid = versionId;
      saver.save(
        `mark:${m.id}`,
        async () => {
          const r = await saveHandInMark(vid, { id: m.id, page: m.page, kind: m.kind, color: m.color, shape: m.shape, body: m.body, number: m.number });
          if (!r.ok) throw new SaveProblem(r.error);
        },
        m.kind === "comment" || m.kind === "text" ? 400 : 0,
      );
    },
    [saver, versionId],
  );
  const dropMark = useCallback(
    (id: string) => {
      saver.save(`mark:${id}`, async () => {
        const r = await removeHandInMark(id);
        if (!r.ok) throw new SaveProblem(r.error);
      });
    },
    [saver],
  );

  const apply = useCallback(
    (change: Undo, record = true) => {
      setMarks((ms) => {
        const without = change.before ? ms.filter((m) => m.id !== change.before!.id) : ms;
        const rest = change.after ? without.filter((m) => m.id !== change.after!.id) : without;
        return change.after ? [...rest, change.after] : rest;
      });
      if (change.after) sendMark(change.after);
      else if (change.before) dropMark(change.before.id);
      if (record) setUndo((u) => [...u.slice(-49), change]);
    },
    [dropMark, sendMark],
  );

  const create = (m: Omit<Mark, "id" | "number">) => {
    const mark: Mark = { ...m, id: crypto.randomUUID(), number: m.kind === "comment" ? nextPinNumber(marks) : null };
    apply({ before: null, after: mark });
    if (m.kind === "comment" || m.kind === "text") {
      setSelected(mark.id);
      // Type the words next: the comment's box on the right.
      requestAnimationFrame(() => document.getElementById(`mark-body-${mark.id}`)?.focus());
    }
  };
  const remove = (id: string) => {
    const m = marks.find((x) => x.id === id);
    if (!m) return;
    apply({ before: m, after: null });
    if (selected === id) setSelected(null);
  };
  const moveMark = (id: string, shape: Mark["shape"]) => {
    const m = marks.find((x) => x.id === id);
    if (m) apply({ before: m, after: { ...m, shape } });
  };
  // Typing: saves as it goes; one undo step per edit (when the box is left).
  const editStart = useRef<Map<string, Mark>>(new Map());
  const editBody = (id: string, body: string) => {
    const m = marks.find((x) => x.id === id);
    if (!m) return;
    if (!editStart.current.has(id)) editStart.current.set(id, m);
    const after = { ...m, body };
    setMarks((ms) => ms.map((x) => (x.id === id ? after : x)));
    sendMark(after);
  };
  const editEnd = (id: string) => {
    const before = editStart.current.get(id);
    editStart.current.delete(id);
    const after = marks.find((x) => x.id === id);
    if (before && after && before.body !== after.body) setUndo((u) => [...u.slice(-49), { before, after }]);
  };
  const undoLast = useCallback(() => {
    setUndo((u) => {
      const last = u[u.length - 1];
      if (!last) return u;
      apply({ before: last.after, after: last.before }, false);
      return u.slice(0, -1);
    });
  }, [apply]);

  // ---- Score ----
  const startOver = async (change: () => Promise<{ ok: boolean; error?: string }>): Promise<string | null> => {
    if (!work) return null;
    if (!(await saver.settled())) return "Some changes aren't saved yet. Wait for “Saved”, then try again.";
    const r = await change();
    if (!r.ok) return r.error ?? "That didn't work. Try again.";
    const newest = work.version.id === work.versions[0].id;
    cache.current.delete(newest ? work.studentId : `${work.studentId}:${work.version.id}`);
    await show(work.studentId, newest ? undefined : work.version.id);
    setLoads((n) => n + 1);
    return null;
  };
  /** A score in `vid`, saved so that only what was changed here goes over what's there. Null: the newer one was kept. */
  const saveScore = async (vid: string, root: string, whose: string): Promise<{ next: Score; done: boolean } | null> => {
    for (let tries = 0; tries < 5; tries++) {
      const sent = typed.current.get(vid)!;
      const was = opened.current.get(vid)!;
      const next = finishScore(sent.rules, sent.input);
      const before = unanswered.current.get(vid) ?? [];
      unanswered.current.set(vid, [...before.slice(-9), sent.input]);
      const r = await saveHandInGrade(vid, next.points, next.comments, next.total, next.note, { root, at: was.at });
      if (!r.ok) throw new SaveProblem(r.error);
      unanswered.current.delete(vid);
      if (!("changed" in r.value)) {
        opened.current.set(vid, { at: r.value.updatedAt, input: sent.input });
        return { next, done: r.value.gradedAt !== null && !r.value.waiting };
      }
      // Someone else saved this score since it was opened here.
      const grade = r.value.changed;
      const now = openScore(grade, handIn);
      if (now.input.points.length !== sent.input.points.length || now.by.kept !== sent.rules.kept || now.rules.again !== sent.rules.again) {
        void tell(`${whose} is graded with a changed rubric now, so your last change wasn’t saved. The newest score is on the screen.`);
        return null;
      }
      // Or this window did, and its answer got lost: then what's typed here since is just the newest.
      const own = before.some((input) => sameScore(now.rules, input, now.input));
      const { merged, clash } = mergeScores(own ? now.input : was.input, sent.input, now.input);
      if (clash.length && !(await askConfirm({ message: `${clashText(clash, whose)} It was changed in another window, or by another teacher, after you opened it here.`, action: "Save mine over it", stay: "Keep the newer one", danger: true }))) return null;
      opened.current.set(vid, { at: grade?.updatedAt ?? null, input: now.input });
      const rules = { ...sent.rules, older: now.rules.older };
      const here = typed.current.get(vid)!;
      typed.current.set(vid, { ...here, rules, input: takeMerged(here.input, sent.input, merged) });
      here.take(sent.input, merged, rules);
      const after = finishScore(rules, merged);
      setWork((w) => (w?.version.id === vid ? { ...w, grade: gradeAfter(grade, after) } : w));
    }
    throw new SaveProblem("Couldn't save. Trying again.");
  };
  const sendScore: ScoreSave = (now, delay) => {
    if (!work) return;
    const vid = work.version.id;
    const student = work.studentId;
    const root = work.root;
    const newest = work.version.id === work.versions[0].id;
    const was = work.grade;
    const whose = `${name(student)}’s work`;
    const next = finishScore(now.rules, now.input);
    if (!opened.current.has(vid)) opened.current.set(vid, { at: was?.updatedAt ?? null, input: openScore(was, handIn).input });
    typed.current.set(vid, now);
    saver.save(
      `grade:${vid}`,
      async () => {
        const saved = await saveScore(vid, root, whose);
        if (!saved) {
          // The newer score was kept: this student opens again with it.
          cache.current.delete(newest ? student : `${student}:${vid}`);
          opened.current.delete(vid);
          if (shownVersion.current !== vid) return;
          await show(student, newest ? undefined : vid);
          setLoads((n) => n + 1);
          return;
        }
        const { done } = saved;
        if (newest) setRoster((r) => r.map((s) => (s.studentId === student ? { ...s, graded: done } : s)));
        // The kept score is gone, so this student has the new rubric now.
        if (was?.kept && !was.regrade && !saved.next.done) void startOver(async () => ({ ok: true }));
        // Graded again: a student's own score has moved to what the work is worth now.
        if (was?.regrade && done && work.group?.members.some((m) => m.own !== null)) void startOver(async () => ({ ok: true }));
      },
      delay,
    );
    remember({ grade: gradeAfter(was, next) });
  };

  // ---- One student in a group ----
  const saveOwn = (id: string, own: number | null) => {
    if (!work?.group) return;
    const vid = work.version.id;
    saver.save(
      `member:${vid}:${id}`,
      async () => {
        const r = await setGroupMemberScore(vid, id, own);
        if (!r.ok) throw new SaveProblem(r.error);
      },
      own === null ? 0 : 600,
    );
    remember({ group: { ...work.group, members: work.group.members.map((m) => (m.id === id ? { ...m, own } : m)) } });
  };
  const takeOut = async (id: string, out: boolean): Promise<string | null> => {
    if (!work?.group) return null;
    const { group, studentId } = work;
    try {
      const r = await setWorkExcused(courseId, activityId, id, out, true);
      if (r.error) return r.error;
    } catch {
      return "Couldn't save. Check your connection and try again.";
    }
    const members = group.members.map((m) => (m.id === id ? { ...m, out } : m));
    remember({ group: { ...group, members } });
    setRoster((r) => r.map((s) => (s.studentId === studentId ? { ...s, excused: members.every((m) => m.out) } : s)));
    return null;
  };

  // ---- Saved comments ----
  const selectedMark = marks.find((m) => m.id === selected) ?? null;
  const [commentError, setCommentError] = useState<string | null>(null);
  const [, startComment] = useTransition();
  const keepComment = (body: string) =>
    startComment(async () => {
      const text = body.trim();
      if (!text) return;
      const r = await saveTeacherComment(text);
      if (!r.ok) {
        setCommentError(r.error);
        return;
      }
      setCommentError(null);
      setComments((cs) => (cs.some((c) => c.id === r.value) ? cs : [...cs, { id: r.value, body: text }]));
    });
  const forgetComment = (id: string) =>
    startComment(async () => {
      const r = await removeTeacherComment(id);
      if (!r.ok) setCommentError(r.error);
      else setComments((cs) => cs.filter((c) => c.id !== id));
    });
  const addSavedComment = (body: string) => {
    if (selectedMark && (selectedMark.kind === "comment" || selectedMark.kind === "text")) {
      const text = selectedMark.body ? `${selectedMark.body} ${body}` : body;
      const before = selectedMark;
      editBody(selectedMark.id, text);
      editStart.current.delete(selectedMark.id);
      setUndo((u) => [...u.slice(-49), { before, after: { ...before, body: text } }]);
    } else {
      setCommentError("Place a comment on the page first (C, then click), then choose a saved comment.");
    }
  };

  // ---- Keys ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = isTyping(e.target);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        undoLast();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "j") step(1);
      else if (k === "k") step(-1);
      else if (k === "escape") {
        setTool("select");
        setSelected(null);
      } else if ((k === "delete" || k === "backspace") && selected) remove(selected);
      else if (/^[1-9]$/.test(k)) return; // the score panel's
      else {
        const hit = (Object.entries(TOOL_KEYS) as [Tool, string][]).find(([, key]) => key.toLowerCase() === k);
        if (hit) setTool(hit[0]);
        else return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Remember Hide names on this computer.
  const toggleHide = () => {
    const next = !hide;
    setHide(next);
    document.cookie = `grader_hide_names=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  };

  const onDrawn = (n: number) => {
    if (n !== 1) return;
    const now = performance.now();
    const since = switchedAt.current;
    switchedAt.current = null;
    setTiming((t) => ({
      first: t.first ?? Math.round(now),
      switch: since !== null ? Math.round(now - since) : t.switch,
    }));
  };

  const list = switchable(roster);
  const next = current ? stepStudent(roster, current, 1, others) : null;
  const pagesOf = work ? (work.pdfUrl ? work.pageCount : work.pageUrls.length) : 0;

  if (list.length === 0 || !work) {
    return (
      <div className="space-y-4 py-10 text-center" data-testid="grader-empty">
        <TopLinks resultsHref={resultsHref} title={handIn.title} courseId={courseId} className={className} />
        <p className="text-slate-700">No one in {setup.periodLabel} has handed this in yet.</p>
        <Link href={resultsHref} className={secondaryButtonClass}>
          Back to Results
        </Link>
      </div>
    );
  }

  const graded = roster.find((s) => s.studentId === current)?.graded ?? false;
  const pins = commentsInOrder(marks);
  const otherMarks = marks.filter((m) => m.kind !== "comment");

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[600px] flex-col lg:h-dvh" data-testid="grader" data-first-page-ms={timing.first ?? ""} data-switch-ms={timing.switch ?? ""}>
      {/* Top bar */}
      <div className="bar flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sideways:pl-14">
        <TopLinks resultsHref={resultsHref} title={handIn.title} courseId={courseId} className={className} />
        <div className="flex items-center gap-1" role="group" aria-label="Student">
          <button type="button" className={iconButton} onClick={() => step(-1)} disabled={list.length < 2} aria-label="Previous student (K)" title="Previous student (K)" data-testid="grader-prev">
            ‹
          </button>
          <label className="sr-only" htmlFor="grader-student">
            Student
          </label>
          <select
            id="grader-student"
            value={current ?? ""}
            onChange={(e) => void show(e.target.value)}
            className={`${inputClass} mt-0 w-56`}
            data-testid="grader-student"
          >
            {byPeriod(roster).map(([period, students]) => {
              const options = students.map((s) => (
                <option key={s.studentId} value={s.studentId} disabled={!s.versionId}>
                  {name(s.studentId)}
                  {s.excused ? " (excused)" : !s.versionId ? " (not handed in)" : s.graded ? " ✓" : ""}
                  {s.studentId in others ? ` (${gradingNowText(others[s.studentId])})` : ""}
                </option>
              ));
              return period ? (
                <optgroup key={period} label={period}>
                  {options}
                </optgroup>
              ) : (
                options
              );
            })}
          </select>
          <button type="button" className={iconButton} onClick={() => step(1)} disabled={list.length < 2} aria-label="Next student (J)" title="Next student (J)" data-testid="grader-next">
            ›
          </button>
        </div>
        <p className="text-sm text-slate-700" data-testid="grader-count">
          {[roster.find((s) => s.studentId === current)?.period, rosterLine(roster, current!)].filter(Boolean).join(" · ")}
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={hide} onChange={toggleHide} className="size-4" data-testid="grader-hide-names" />
          Hide names
        </label>
        <SaveStatus state={saveState} />
      </div>

      {/* Tools */}
      <div className="flex flex-wrap items-center gap-2 border-b border-itemline bg-gray px-4 py-1.5" role="toolbar" aria-label="Markup tools">
        {TOOLS.map((t) => (
          <button
            key={t}
            type="button"
            className={`btn btn-small ${tool === t ? "btn-main" : "btn-plain"}`}
            aria-pressed={tool === t}
            title={TOOL_KEYS[t] ? `${TOOL_LABELS[t]} (${TOOL_KEYS[t]})` : TOOL_LABELS[t]}
            onClick={() => setTool(t)}
            data-testid={`tool-${t}`}
          >
            {TOOL_LABELS[t]}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-300" aria-hidden />
        <div className="flex items-center gap-1" role="group" aria-label="Color">
          {MARK_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`size-6 rounded-full ring-offset-2 ${color === c ? "ring-2 ring-slate-800" : ""}`}
              style={{ backgroundColor: COLOR_HEX[c] }}
              aria-pressed={color === c}
              aria-label={COLOR_LABELS[c]}
              title={COLOR_LABELS[c]}
              onClick={() => setColor(c)}
              data-testid={`color-${c}`}
            />
          ))}
        </div>
        <span className="mx-1 h-5 w-px bg-slate-300" aria-hidden />
        <button type="button" className="btn btn-small btn-plain" onClick={undoLast} disabled={undo.length === 0} data-testid="grader-undo">
          Undo
        </button>
        <span className="mx-1 h-5 w-px bg-slate-300" aria-hidden />
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" className={iconButton} aria-label="Zoom out" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])} disabled={zoom === ZOOMS[0]}>
            −
          </button>
          <span className="w-12 text-center text-sm tabular-nums text-slate-700" data-testid="grader-zoom">
            {Math.round(zoom * 100)}%
          </span>
          <button type="button" className={iconButton} aria-label="Zoom in" onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])} disabled={zoom === ZOOMS[ZOOMS.length - 1]}>
            +
          </button>
        </div>
        <p className="ml-auto hidden text-xs text-slate-500 xl:block">J/K student · C comment · 1–9 rubric row · Del remove · Ctrl+Z undo</p>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Thumbnails */}
        <nav aria-label="Pages" className="hidden w-28 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50 p-2 lg:block" data-testid="grader-thumbs">
          <ol className="space-y-2">
            {Array.from({ length: pagesOf }, (_, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="w-full rounded border border-slate-300 bg-white p-1 text-xs font-medium text-slate-700 hover:border-brand-400"
                  onClick={() => document.querySelector(`[data-testid="grader-page"][data-page="${i + 1}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  aria-label={`Go to page ${i + 1}`}
                >
                  <Thumb
                    key={`${docKey}:${i}`}
                    doc={doc && doc.key === docKey ? doc.doc : null}
                    number={i + 1}
                    imageUrl={work.pdfUrl ? null : (work.pageUrls[i] ?? null)}
                    ready={timing.first !== null && !loading}
                  />
                  <span className="mt-1 block">
                    {i + 1}
                    {marks.some((m) => m.page === i + 1) && <span className="text-slate-500"> · {marks.filter((m) => m.page === i + 1).length}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        {/* The pages */}
        <div ref={middle} className="min-h-0 flex-1 overflow-auto bg-slate-100 p-4" aria-busy={loading} data-testid="grader-pages">
          {loadError && (
            <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {loadError}
            </p>
          )}
          {pdfFailed && (
            <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              The PDF didn&rsquo;t load. Check your connection, then reload the page.
            </p>
          )}
          {!work.pdfUrl && work.pageUrls.length > 0 && (
            <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">The PDF is still being made; these are the photos, in order.</p>
          )}
          <div className="space-y-4" role="document" aria-label={`${name(work.studentId)}'s work`}>
            {colWidth > 0 &&
              Array.from({ length: pagesOf }, (_, i) => {
                const n = i + 1;
                const turn = turns[n] ?? 0;
                return (
                  <section key={`${docKey}:${n}`} aria-label={`Page ${n}`} className="space-y-1">
                    <div className="mx-auto flex items-center justify-between text-xs text-slate-600" style={{ width: pageWidth }}>
                      <span>Page {n}</span>
                      <button
                        type="button"
                        className="rounded px-2 py-0.5 font-medium text-brand-700 hover:bg-white"
                        onClick={() => setTurns((t) => ({ ...t, [n]: (((turn + 90) % 360) as Rotation) }))}
                        aria-label={`Turn page ${n} (view only)`}
                        data-testid="grader-rotate"
                      >
                        ↻ Turn
                      </button>
                    </div>
                    <GraderPage
                      number={n}
                      docKey={docKey}
                      doc={doc && doc.key === docKey ? doc.doc : null}
                      imageUrl={work.pdfUrl ? null : (work.pageUrls[i] ?? null)}
                      width={pageWidth}
                      rotation={turn}
                      marks={marks.filter((m) => m.page === n)}
                      tool={tool}
                      color={color}
                      selectedId={selected}
                      eager={n === 1}
                      onDrawn={onDrawn}
                      onCreate={create}
                      onSelect={setSelected}
                      onMove={moveMark}
                    />
                  </section>
                );
              })}
          </div>
        </div>

        {/* Score panel */}
        <aside className="w-full shrink-0 space-y-5 overflow-y-auto border-l border-slate-200 bg-white p-4 lg:w-96" aria-label="Score and comments" data-testid="grader-panel">
          {current && current in others && (
            <Message kind="info" testId="grading-now">
              <p>
                <span className="font-semibold">{gradingNowText(others[current])}.</span> Grade it too only if you mean to. Next student skips anyone another teacher has open.
              </p>
            </Message>
          )}
          <NotesWhileGrading key={`notes:${work.studentId}`} courseId={courseId} name={hide ? null : (roster.find((s) => s.studentId === work.studentId)?.name ?? null)} notes={notes[work.studentId]} />
          <ScorePanel
            key={`${work.version.id}:${loads}`}
            work={work}
            handIn={handIn}
            graded={graded}
            courseId={courseId}
            assignmentId={assignmentOf(work.studentId)}
            excuse={{ activityId, title: handIn.title, name: name(work.studentId) }}
            hide={hide}
            onOwn={saveOwn}
            onOut={takeOut}
            save={sendScore}
            startOver={async (change) => {
              const problem = await startOver(change);
              // Graded again, or kept after all: the count of work left changes.
              if (!problem && work.version.id === work.versions[0].id) setRoster((r) => r.map((s) => (s.studentId === work.studentId ? { ...s, graded: !(work.grade?.kept && !work.grade.regrade) } : s)));
              return problem;
            }}
            reload={(excused) => {
              if (excused !== undefined) setRoster((r) => r.map((s) => (s.studentId === work.studentId ? { ...s, excused } : s)));
              cache.current.delete(work.studentId);
              void show(work.studentId, work.version.id === work.versions[0].id ? undefined : work.version.id);
            }}
          />
          <section className="space-y-2" aria-labelledby="comments-heading">
            <h2 id="comments-heading" className="text-base font-semibold text-slate-900">
              Comments <span className="font-normal text-slate-500">({pins.length})</span>
            </h2>
            {pins.length === 0 && <p className="text-sm text-slate-600">Press C, then click on the page to place a numbered comment.</p>}
            <ol className="space-y-3" data-testid="grader-comments">
              {pins.map((m) => (
                <li key={m.id} className={`space-y-1 rounded-lg border p-2 ${selected === m.id ? "border-amber-400 bg-amber-50" : "border-slate-200"}`} data-testid="grader-comment">
                  <div className="flex items-center justify-between gap-2">
                    <button type="button" className="flex items-center gap-2 text-sm font-medium text-slate-800" onClick={() => setSelected(m.id)}>
                      <span className="flex size-6 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: COLOR_HEX[m.color] }}>
                        {m.number}
                      </span>
                      Page {m.page}
                    </button>
                    <button type="button" className="text-xs font-medium text-red-700 hover:underline" onClick={() => remove(m.id)} aria-label={`Remove comment ${m.number}`}>
                      Remove
                    </button>
                  </div>
                  <label htmlFor={`mark-body-${m.id}`} className="sr-only">
                    Comment {m.number}
                  </label>
                  <textarea
                    id={`mark-body-${m.id}`}
                    value={m.body}
                    onFocus={() => setSelected(m.id)}
                    onChange={(e) => editBody(m.id, e.target.value)}
                    onBlur={() => editEnd(m.id)}
                    rows={2}
                    maxLength={2000}
                    className={`${inputClass} mt-0`}
                    data-testid="grader-comment-body"
                  />
                  {m.body.trim() && !comments.some((c) => c.body === m.body.trim()) && (
                    <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => keepComment(m.body)} data-testid="save-comment">
                      + Save this comment
                    </button>
                  )}
                </li>
              ))}
            </ol>
            {comments.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-600">Saved comments{selectedMark?.kind === "comment" ? ` (adds to comment ${selectedMark.number})` : ""}</p>
                <ul className="flex flex-wrap gap-1.5" data-testid="saved-comments">
                  {comments.map((c) => (
                    <li key={c.id} className="flex items-center rounded-full border border-slate-300 bg-slate-50 text-xs">
                      <button type="button" className="max-w-56 truncate py-1 pr-1 pl-2.5 text-slate-800 hover:text-brand-700" onClick={() => addSavedComment(c.body)} title={c.body} data-testid="saved-comment">
                        {c.body}
                      </button>
                      <button type="button" className="px-1.5 py-1 text-slate-400 hover:text-red-700" aria-label={`Forget the saved comment: ${c.body}`} onClick={() => forgetComment(c.id)}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {commentError && (
              <p role="alert" className="text-sm text-red-700">
                {commentError}
              </p>
            )}
          </section>

          {otherMarks.length > 0 && (
            <section className="space-y-1" aria-labelledby="marks-heading">
              <h2 id="marks-heading" className="text-sm font-semibold text-slate-900">
                Other marks ({otherMarks.length})
              </h2>
              <ul className="space-y-1" data-testid="grader-marks">
                {otherMarks.map((m) => (
                  <li key={m.id} className={`flex items-center justify-between gap-2 rounded px-1 text-sm ${selected === m.id ? "bg-amber-50" : ""}`}>
                    <button type="button" className="truncate text-left text-slate-800" onClick={() => setSelected(m.id)}>
                      <span className="mr-1.5 inline-block size-2.5 rounded-full" style={{ backgroundColor: COLOR_HEX[m.color] }} aria-hidden />
                      {markLabel(m)}
                    </button>
                    {m.kind === "text" && selected === m.id ? null : (
                      <button type="button" className="text-xs font-medium text-red-700 hover:underline" onClick={() => remove(m.id)} aria-label={`Remove ${markLabel(m)}`}>
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {selectedMark?.kind === "text" && (
                <div className="space-y-1">
                  <label htmlFor={`mark-body-${selectedMark.id}`} className="text-xs font-medium text-slate-700">
                    Text on page {selectedMark.page}
                  </label>
                  <textarea
                    id={`mark-body-${selectedMark.id}`}
                    value={selectedMark.body}
                    onChange={(e) => editBody(selectedMark.id, e.target.value)}
                    onBlur={() => editEnd(selectedMark.id)}
                    rows={2}
                    maxLength={2000}
                    className={`${inputClass} mt-0`}
                    data-testid="grader-text-body"
                  />
                  <button type="button" className="text-xs font-medium text-red-700 hover:underline" onClick={() => remove(selectedMark.id)}>
                    Remove this text
                  </button>
                </div>
              )}
            </section>
          )}

          {together && <ScoreHistory key={`history:${work.version.id}`} versionId={work.version.id} outOf={work.grade?.kept?.outOf ?? handIn.points} me={together.me} saved={saveState} handedInAt={work.version.handedInAt} name={name(work.studentId)} />}

          <section className="space-y-1 text-sm text-slate-700" aria-labelledby="work-heading" data-testid="grader-work">
            <h2 id="work-heading" className="text-sm font-semibold text-slate-900">
              On this work
            </h2>
            <p>
              {pins.length} {pins.length === 1 ? "comment" : "comments"} · {pagesOf} {pagesOf === 1 ? "page" : "pages"} · {fileSize(work.fileBytes)}
            </p>
            <p>
              Handed in <LocalTime value={work.version.handedInAt} />
              {work.version.late && <span className="font-medium text-amber-800"> · late</span>}
            </p>
            {work.versions.length > 1 && (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Versions">
                <span>Version:</span>
                {work.versions.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`rounded px-2 py-0.5 text-xs font-medium ${v.id === work.version.id ? "bg-slate-800 text-white" : "text-brand-700 hover:bg-brand-50"}`}
                    aria-pressed={v.id === work.version.id}
                    onClick={() => void show(work.studentId, v.id === work.versions[0].id ? undefined : v.id)}
                    data-testid="grader-version"
                  >
                    {v.version}
                    {v.id === work.versions[0].id ? " (newest)" : ""}
                  </button>
                ))}
              </div>
            )}
          </section>

          {work.pdfUrl && (
            <GraderDownload
              key={`download:${work.version.id}`}
              run={async () => {
                if (!(await saver.settled())) throw new Error("unsaved");
                const real = roster.find((s) => s.studentId === work.studentId)?.name ?? null;
                const data = await teacherCopyDataAction(work.version.id);
                if (!data) throw new Error("load");
                const bytes = await teacherCopy(data, {
                  version: work.version.version,
                  pdfUrl: work.pdfUrl!,
                  title: setup.handIn.title,
                  points: setup.handIn.points,
                  rubric: setup.handIn.rubric?.rubric ?? null,
                  studentName: real,
                });
                saveFile(bytes, `${safeFileName(`${real ?? "Student"} - ${setup.handIn.title}`)}.pdf`, "application/pdf");
              }}
            />
          )}

          {work.originals.length > 0 && (
            <div className="space-y-1" data-testid="grader-originals">
              {work.originals.map((f) => (
                <a key={f.url} href={f.url} download={f.name} className={`${secondaryButtonClass} w-full justify-center`}>
                  <span className="truncate">Download {f.name}</span>
                </a>
              ))}
              <p className="text-xs text-slate-600">The Word file these pages were made from. Your comments aren&rsquo;t in it.</p>
            </div>
          )}

          {next && (
            <button type="button" className={`${primaryButtonClass} w-full justify-center`} onClick={() => step(1)} data-testid="grader-next-student">
              Next {next.group ? "group" : "student"}: {name(next.studentId)}
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Every change to this score, and who made it, once it's opened. */
function ScoreHistory({ versionId, outOf, me, saved, handedInAt, name }: { versionId: string; outOf: number; me: string; saved: SaveState; handedInAt: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<ScoreLine[] | null | "failed">(null);
  // Again after each save.
  const settled = saved.kind !== "saving";
  useEffect(() => {
    if (!open || !settled) return;
    let live = true;
    handInHistory(versionId).then(
      (l) => live && setLines(l ?? "failed"),
      () => live && setLines("failed"),
    );
    return () => {
      live = false;
    };
  }, [open, settled, versionId]);
  return (
    <details className="text-sm" onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="score-history">
      <summary className="cursor-pointer font-semibold text-slate-900">Every change, and who made it</summary>
      {lines === "failed" ? (
        <p role="alert" className="mt-2 text-red-800">
          The history didn&rsquo;t load. Close this and open it again.
        </p>
      ) : lines === null ? (
        <p className="mt-2 text-slate-600">Loading…</p>
      ) : (
        <ol className="mt-1 divide-y divide-slate-200">
          {scoreHistory(lines, outOf, me).map((l, i) => (
            <li key={i} className="py-2">
              <span className="font-semibold">{l.who}</span> {l.did}
              <span className="block text-slate-600">
                <LocalTime value={l.at} />
              </span>
            </li>
          ))}
          <li className="py-2">
            <span className="font-semibold">{name}</span> handed it in
            <span className="block text-slate-600">
              <LocalTime value={handedInAt} />
            </span>
          </li>
        </ol>
      )}
    </details>
  );
}

/** "Download with comments": the saved marks and score drawn into a copy of the PDF. */
function GraderDownload({ run }: { run: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <button
        type="button"
        className={`${secondaryButtonClass} w-full justify-center`}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          run().then(
            () => setBusy(false),
            (e: unknown) => {
              setError(e instanceof Error && e.message === "unsaved" ? "Some changes aren't saved yet. Wait for “Saved”, then try again." : DOWNLOAD_FAILED);
              setBusy(false);
            },
          );
        }}
        data-testid="grader-download"
      >
        {busy ? "Preparing…" : "Download with comments"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** Keys are for typing in a text box or a list, not for shortcuts (a checkbox or a button doesn't count). */
function isTyping(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null;
  if (!t) return false;
  if (t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable) return true;
  if (t.tagName !== "INPUT") return false;
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes((t as HTMLInputElement).type);
}

const iconButton = "icon-button text-xl leading-none";

/** The way back, what's being graded, and its class: this page has no tabs to say it. */
function TopLinks({ resultsHref, title, courseId, className }: { resultsHref: string; title: string; courseId: string; className: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      <WayBack href={resultsHref} label="Results" testId="grader-back" />
      <h1 className="truncate text-lg font-bold">Grading {title}</h1>
      <span className="truncate text-sm" data-testid="grader-class" data-class-id={courseId} data-class-name={className}>
        {className}
      </span>
    </div>
  );
}

function SaveStatus({ state }: { state: SaveState }) {
  return (
    <p role="status" aria-live="polite" className="ml-auto text-sm" data-testid="grader-save" data-state={state.kind}>
      {state.kind === "saved" ? (
        <span className="text-emerald-700">✓ Saved</span>
      ) : state.kind === "saving" ? (
        <span className="text-slate-600">Saving…</span>
      ) : (
        <span className="text-red-700">{state.message}</span>
      )}
    </p>
  );
}

/** Late: when, the points off with the class's policy, and waiving them. */
function LateLine({
  work,
  courseId,
  assignmentId,
  onChange,
}: {
  work: GraderStudent;
  courseId: string;
  assignmentId: string;
  onChange: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!work.version.late || work.excused) return null;
  return (
    <div className="space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="grader-late">
      <p>
        Handed in late{work.dueAt ? <> (due <LocalTime value={work.dueAt} />)</> : null}.
        {work.policyOn && work.version.id === work.versions[0].id && work.gradePct !== null && (
          <> {work.lateWaived ? "Late deduction waived." : work.lateDeduction > 0 ? ` Late −${num(work.lateDeduction)}% → ${num(work.gradePct)}% in Grades.` : ""}</>
        )}
      </p>
      {work.policyOn && (
        <button
          type="button"
          disabled={pending} aria-busy={pending}
          className="text-xs font-medium text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-500"
          onClick={() =>
            start(async () => {
              // A group's is one hand-in: everyone's, or nobody's.
              for (const id of work.group?.members.map((m) => m.id) ?? [work.studentId]) {
                const r = await setLateWaiver(courseId, "handin", assignmentId, id, !work.lateWaived);
                if (r.error) {
                  setError(r.error);
                  return;
                }
              }
              setError(null);
              onChange();
            })
          }
        >
          {pending ? "Saving…" : work.lateWaived ? "Take the late points off again" : `Waive late deduction${work.group ? " for everyone in the group" : ""}`}
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

type ScoreSave = (now: Typed, delay: number) => void;

/** A grade on the screen once `next` is saved. */
function gradeAfter(was: GraderGrade | null, next: Score): GraderGrade {
  const updatedAt = was?.updatedAt ?? null;
  // Until it's finished, the earlier score is still the one that counts.
  if (was?.regrade && !next.done) return { ...was, note: next.note, regrade: { points: next.points, comments: next.comments, own_total: next.own } };
  return {
    points: next.points,
    comments: next.comments,
    total: next.done ? next.total : null,
    own: next.own,
    note: next.note,
    gradedAt: was?.gradedAt ?? null,
    updatedAt,
    kept: was?.regrade || !next.done ? null : (was?.kept ?? null),
    regrade: null,
  };
}

/** What the teacher is asked about when both changed the same thing. */
function clashText(clash: Clash[], whose: string): string {
  const what = clash.includes("score") ? "score" : clash.includes("note") ? "note" : "rubric comments";
  return `Save over the newer ${what} on ${whose}?`;
}

/** The score for the version shown: a rubric's rows (number keys work), or one box; then the note. Starts from what's saved. */
function ScorePanel({
  work,
  handIn,
  graded,
  courseId,
  assignmentId,
  excuse,
  hide,
  onOwn,
  onOut,
  save,
  reload,
  startOver,
}: {
  work: GraderStudent;
  handIn: GraderSetup["handIn"];
  graded: boolean;
  courseId: string;
  assignmentId: string;
  excuse: { activityId: string; title: string; name: string };
  hide: boolean;
  /** One student in a group: their own score, and "wasn't there". */
  onOwn: (id: string, own: number | null) => void;
  onOut: (id: string, out: boolean) => Promise<string | null>;
  save: ScoreSave;
  /** Loads the student again; excused: when that's what changed. */
  reload: (excused?: boolean) => void;
  /** Changes which rubric this student is scored with, then opens them again. */
  startOver: (change: () => Promise<{ ok: boolean; error?: string }>) => Promise<string | null>;
}) {
  const [start] = useState(() => openScore(work.grade, handIn));
  const { by } = start;
  const { rubric, setsScore, outOf } = by;
  const [points, setPoints] = useState(start.input.points);
  const [comments, setComments] = useState(start.input.comments);
  const again = work.grade?.regrade != null;
  const byRubric = rubric !== null && setsScore;
  // The teacher's own total: the score itself without a rubric that sets it, else what they gave instead of the rubric's.
  const [typed, setTyped] = useState(start.input.typed);
  // A total typed over unfinished rows before every row was needed keeps counting, until it's taken back or the rows are done.
  const [older, setOlder] = useState(start.rules.older);
  const [totalText, setTotalText] = useState(() => (typed === null ? "" : num(typed)));
  const [note, setNote] = useState(start.input.note);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showSelf, setShowSelf] = useState(false);
  const [switching, startSwitch] = useTransition();
  // Off until the page is ready: anything typed before that would vanish, unsaved.
  const ready = useInBrowser();
  const self = rubric && !by.kept && work.selfScore ? rowPoints(rubric, work.selfScore) : null;

  const send = (part: Partial<ScoreInput>, delay: number) => {
    const input = { points, comments, typed, note, ...part };
    const rules = { rubric, setsScore, older, again, kept: by.kept };
    if (older && (input.typed === null || (rubric !== null && rowsLeft(rubric, input.points) === 0))) setOlder(false);
    save({ input, rules, take }, delay);
  };
  // Someone else changed this score since it was opened: what they changed shows, and what's typed here stays.
  const take: Typed["take"] = (sent, merged, rules) => {
    setPoints((v) => v.map((p, i) => (p === sent.points[i] ? merged.points[i] : p)));
    setComments((v) => v.map((c, i) => (c === sent.comments[i] ? merged.comments[i] : c)));
    setNote((v) => (v === sent.note ? merged.note : v));
    setOlder(rules.older);
    if (merged.typed === sent.typed) return;
    setTyped((v) => (v === sent.typed ? merged.typed : v));
    setTotalText((v) => (v === (sent.typed === null ? "" : num(sent.typed)) ? (merged.typed === null ? "" : num(merged.typed)) : v));
  };
  const setRows = (next: (number | null)[]) => {
    setPoints(next);
    send({ points: next }, 0);
  };
  const setComment = (i: number, text: string) => {
    const next = comments.map((c, j) => (j === i ? text : c));
    setComments(next);
    send({ comments: next }, 600);
  };
  const typeTotal = (text: string) => {
    setTotalText(text);
    const r = parseScore(text, outOf);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(null);
    setTyped(r.value);
    send({ typed: r.value }, 600);
  };
  const change = (withNew: boolean) =>
    startSwitch(async () => {
      setError(await startOver(() => regradeHandIn(work.version.id, withNew)));
    });
  const sum = rowsSum(points);
  const every = rubric !== null && rowsLeft(rubric, points) === 0;
  const final = typed !== null && (every || older) ? typed : sum;
  const group = work.group;
  const first = group ? group.name : excuse.name.split(" ")[0];
  const box = (label: string) => (
    <div className="flex items-center gap-2">
      <label htmlFor="grader-total" className="text-sm font-medium text-slate-800">
        {label}
      </label>
      <input
        id="grader-total"
        type="text"
        inputMode="decimal"
        value={totalText}
        onChange={(e) => typeTotal(e.target.value)}
        className={`${inputClass} mt-0 w-24 text-right tabular-nums`}
        aria-describedby="grader-total-of"
        aria-invalid={error ? true : undefined}
        data-testid="grader-total"
      />
      <span id="grader-total-of" className="text-sm whitespace-nowrap text-slate-700">
        / {num(outOf)}
      </span>
    </div>
  );

  return (
    <fieldset disabled={!ready || switching} className="min-w-0">
      <section className="space-y-3" aria-labelledby="score-heading">
        <div className="flex items-baseline justify-between gap-3">
          <div className="min-w-0">
            <h2 id="score-heading" className="text-base font-semibold text-slate-900">
              {rubric ? rubric.name || "Rubric" : group ? "Group’s score" : "Score"}
            </h2>
            {group && <p className="text-sm text-slate-600">{hide ? "One hand-in for the group" : `Handed in by ${group.by}`}</p>}
          </div>
          <span className={`shrink-0 text-xs font-medium ${graded ? "text-emerald-700" : "text-slate-500"}`} data-testid="grader-graded">
            {graded ? "✓ Graded" : "Not graded yet"}
          </span>
        </div>
        {by.kept && handIn.rubric && (
          <div className="message message-info flex-wrap" data-testid="kept-rubric">
            <p className="min-w-0 flex-1">You changed the rubric after this was graded. {group ? "This group" : "This student"} kept their score, out of {num(outOf)}.</p>
            <button type="button" className={smallSecondaryButtonClass} onClick={() => change(true)}>
              Use the new rubric
            </button>
          </div>
        )}
        {again && (
          <div className="message message-info flex-wrap" data-testid="grading-again">
            <p className="min-w-0 flex-1">
              Grading again with the new rubric.
              {work.grade?.total != null && ` Until every row is scored, the earlier score stands: ${num(work.grade.total)} of ${num(work.grade.kept?.outOf ?? outOf)}.`}
            </p>
            <button type="button" className={smallSecondaryButtonClass} onClick={() => change(false)}>
              Keep the earlier score
            </button>
          </div>
        )}
        {rubric && (
          <div className="overflow-hidden rounded-lg border border-itemline">
            <div className="space-y-2 border-b border-itemline bg-white px-4 py-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                {setsScore ? (
                  <p className="text-3xl font-semibold tabular-nums" data-testid="grader-rows-total">
                    {final === null ? "–" : num(final)} <span className="text-base font-medium text-slate-600">of {num(outOf)}</span>
                  </p>
                ) : (
                  <p className="text-sm text-slate-700">For feedback. {rubric.scoring === "points" ? "You type the score below." : "A score is up to you, below."}</p>
                )}
                <RowsState rubric={rubric} points={points} />
              </div>
              <div className="flex flex-wrap gap-2">
                <AllRows rubric={rubric} points={points} onAll={setRows} />
                {rubric.rows.some((r) => r.desc || r.levels.some((l) => l.desc)) && (
                  <button type="button" className={smallSecondaryButtonClass} aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>
                    {showAll ? "Hide descriptions" : "Show descriptions"}
                  </button>
                )}
                {self && (
                  <button type="button" className={smallSecondaryButtonClass} aria-pressed={showSelf} onClick={() => setShowSelf(!showSelf)}>
                    {showSelf ? "Hide" : "Show"} {first}&rsquo;s own scores
                  </button>
                )}
                {setsScore && (
                  <OwnScore
                    who={`${first}’s`}
                    gives={every ? sum : null}
                    outOf={outOf}
                    most={Math.max(outOf, sum ?? 0)}
                    own={typed}
                    counts={older}
                    seenBy="Students and observers"
                    onOwn={(v, wait) => {
                      setTyped(v);
                      send({ typed: v }, wait ? 600 : 0);
                    }}
                  />
                )}
              </div>
            </div>
            <ScoreRows
              rubric={rubric}
              points={points}
              comments={comments}
              onPoints={(i, v) => setRows(points.map((p, j) => (j === i ? v : p)))}
              onComment={setComment}
              keys={ready && !switching}
              descriptions={showAll}
              self={showSelf && self ? { name: first, points: self } : null}
            />
            {rubric.rows.some((r) => r.kind === "levels") && <p className="border-t border-itemline px-4 py-2 text-sm text-slate-600">One click a row. Number keys work too.</p>}
          </div>
        )}
        {!rubric ? box("Points") : !setsScore && box("Score")}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {group && (
          <GroupScores
            members={group.members}
            nameOf={(m) => (hide ? `Student ${group.members.indexOf(m) + 1}` : m.name)}
            total={byRubric ? (every || older ? final : null) : typed}
            most={Math.max(outOf, (byRubric ? final : typed) ?? 0)}
            outOf={outOf}
            onOwn={onOwn}
            onOut={onOut}
          />
        )}
        <LateLine work={work} courseId={courseId} assignmentId={assignmentId} onChange={() => reload()} />
        {!group && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700" data-testid="grader-excuse">
          <span>{work.excused ? "Excused: this doesn't count toward their grade, whatever you score it." : ""}</span>
          <ExcuseButton courseId={courseId} {...excuse} studentId={work.studentId} excused={work.excused} onDone={reload} />
        </div>}
        <div>
          <label htmlFor="grader-note" className="text-sm font-medium text-slate-800">
            Note to the {group ? "group" : "student"}
          </label>
          <textarea
            id="grader-note"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              send({ note: e.target.value }, 600);
            }}
            rows={3}
            maxLength={5000}
            className={inputClass}
            data-testid="grader-note"
          />
        </div>
      </section>
    </fieldset>
  );
}

/** A small picture of a page, drawn once the page on screen is (so it never slows that down). */
function Thumb({ doc, number, imageUrl, ready }: { doc: PDFDocumentProxy | null; number: number; imageUrl: string | null; ready: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!doc || !ready || !canvas.current) return;
    const c = canvas.current;
    const t = setTimeout(() => void drawPage(doc, number, c, 88).catch(() => {}), 50 * number);
    return () => clearTimeout(t);
  }, [doc, number, ready]);
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- a signed link to the student's own photo
    return <img src={imageUrl} alt="" className="block aspect-[8.5/11] w-full bg-slate-100 object-contain" loading="lazy" />;
  }
  return <canvas ref={canvas} aria-hidden className="block aspect-[8.5/11] w-full bg-slate-100" />;
}
