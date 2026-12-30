# Does Find lose what you type? (`claude/find-keeps-words`)

Not found. Nothing in the app changed; two tests did. No database change.

## What happened

On GitHub, `97-library` test 6 failed once in WebKit (Safari's engine) and
passed when run again. Find was open on Materials and its box was empty,
though the test had just put "gas laws" in it.

## What the recording shows

- The page had finished loading. Find was open, and the cursor stayed in the
  box the whole time.
- Find's first list ("What was changed last") arrived in the same few
  thousandths of a second as the words.
- The words don't show in any picture, and Find never searched for them. As far as the
  recording shows, the box never got them.

The test puts all its words in at once, in a way no person does. It looks like
the test tool's words were dropped there. That's the likeliest reading, not a
proven one: it never happened again here.

## What was tried, and lost nothing

- The test's own steps, about 700 times in WebKit on a busy computer.
- The words, or single letters, sent as the list arrives: 313 times in WebKit.
- A slow connection and a slowed page coming back from the library, in
  Chromium and WebKit.
- Typing before a freshly loaded page is ready, and at the moment it gets
  ready, in both.

## What changed

- `97-library` test 6 waits for Find's first list before it types.
- `85-early-typing` has a new test: a person types letter by letter while that
  list is held back, and it arrives between two letters. Every letter stays,
  and the search runs. It fails if the list's arrival empties the box (tried).

If the box is ever empty again, look at the new test first: if that one fails,
it's the app.

## Hand test

Nothing to try: the app is the same.
