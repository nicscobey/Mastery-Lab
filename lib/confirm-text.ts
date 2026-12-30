// The words of an "are you sure?" pop-up, from the one sentence or two the
// app has always asked with: the question becomes the title, the rest the
// body, and the button names the action.

export type ConfirmWords = { title: string; body: string };

/** "Archive Moles? Students stop seeing it." -> title "Archive Moles?", body "Students stop seeing it." */
export function confirmWords(message: string, action: string): ConfirmWords {
  const text = message.trim();
  const verb = action.split(" ")[0];
  const starts = (sentence: string) => sentence.toLowerCase().startsWith(verb.toLowerCase());
  // The question first, then what happens. A full stop inside a name ("Dr. Ito") doesn't split it.
  // Nor does a question mark inside a name in quotes, when the question's own comes later.
  const first = /^((?:“[^”]*”|[^“])+?\?)\s+(?=[A-Z0-9“‘"'])([^]+)$/.exec(text) ?? /^([^]+?\?[”"’']?)\s+(?=[A-Z0-9“‘"'])([^]+)$/.exec(text);
  if (first && (starts(text) || !/[.!]\s/.test(first[1]))) return { title: first[1], body: first[2] };
  // What happens, the question, and more: "3 students have started this. Hide it anyway? Their work is kept."
  const middle = /^([^]+?[.!])\s+([^.!?]+\?)(?:\s+([^]+))?$/.exec(text);
  if (middle && (starts(middle[2]) || !middle[3])) return { title: middle[2], body: [middle[1], middle[3]].filter(Boolean).join(" ") };
  if (text.endsWith("?")) return { title: text, body: "" };
  // No question in it: the action asks.
  return { title: `${action.replace(/…$/, "")}?`, body: text };
}
