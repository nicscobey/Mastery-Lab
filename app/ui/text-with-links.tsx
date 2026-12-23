/** Plain words whose web addresses can be clicked. */
export function TextWithLinks({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="font-medium break-words text-brand-700 underline">
        {part}
      </a>
    ) : (
      part
    ),
  );
}
