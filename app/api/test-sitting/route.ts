import { NextResponse, type NextRequest } from "next/server";
import { keptAnswers, saveTestAnswer, saveTestBlanksAnswer, saveTestChoicesAnswer, saveTestGivenAnswer, saveTestNumberAnswer, submitTestAttempt, testHeartbeat } from "@/lib/test-sitting-actions";
import type { SittingCall } from "@/lib/test-sitting-send";

// A student's answers, signs of life and Submit, during a quiz or test. A Route Handler, not
// Server Actions: those go one at a time, so one that never comes back would
// hold up every answer after it, and they can't be given up on. The checks are
// the actions' own (and the database's).

export async function POST(request: NextRequest) {
  let c: SittingCall;
  try {
    c = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  if (typeof c !== "object" || c === null) return NextResponse.json({ error: "invalid" }, { status: 400 });
  switch (c.do) {
    case "submit":
      return NextResponse.json(await submitTestAttempt(c.attemptId));
    case "beat":
      return NextResponse.json(await testHeartbeat(c.attemptId));
    case "kept":
      return NextResponse.json(await keptAnswers(c.attemptId, c.answers));
    case "choice":
      return NextResponse.json(await saveTestAnswer(c.attemptId, c.questionId, c.choice, c.flagged, c.at));
    case "choices":
      return NextResponse.json(await saveTestChoicesAnswer(c.attemptId, c.questionId, c.ticks, c.flagged, c.at));
    case "blanks":
      return NextResponse.json(await saveTestBlanksAnswer(c.attemptId, c.questionId, c.fills, c.flagged, c.at));
    case "given":
      return NextResponse.json(await saveTestGivenAnswer(c.attemptId, c.questionId, c.given, c.flagged, c.at));
    case "number":
      if ((c.typed !== null && typeof c.typed !== "string") || (c.unit !== null && typeof c.unit !== "string")) break;
      return NextResponse.json(await saveTestNumberAnswer(c.attemptId, c.questionId, c.typed, c.unit, c.flagged, c.at));
  }
  return NextResponse.json({ error: "invalid" }, { status: 400 });
}
