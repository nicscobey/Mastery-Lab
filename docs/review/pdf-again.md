# A PDF shows when its page is opened again (`claude/pdf-again`)

On main 07e1f1ff. No database change. Not live.

Next keeps a page that was left by a link and shows it again when it's reopened. `app/ui/hand-in/pdf-pages.tsx` closed
its PDF on leaving but went on holding it, so the page opened again said "This page didn't load" until a reload. It now
lets the closed PDF go and opens it anew. The same part shows:

- a student's hand-in, before it's scored (and while its PDF is still being made);
- the files students add to a quiz or test, on the student's result, the paper, and Grade answers.

A scored hand-in and the grader open their PDFs in another way (`lib/grader-pdf.ts`), which didn't have this.

**For later work:** what a page closes when it's left must also be let go of (state set back), or it's used again closed.

## Hand test

1. As a made-up student, open a hand-in you've handed in that isn't scored yet. The pages show.
2. Press the link back to Unit work, then open the same hand-in again. The pages show again, with no reload.
3. As a teacher, open the paper of a quiz with a file handed in, go Back, and press View paper again.

## Checked

- Two tests: `56-grader-student` 7 (both engines) and the end of `82-file-answers` 3 (Chromium). Both fail without the fix.
- Leaving four times before the PDF had opened, photos in a draft, and a playing video: all right when opened again.
- Not run: the full suite.
