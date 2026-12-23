/** Whether photos are cut to the sheet of paper (on to start with). The same words on the computer and the phone. */
export function CropChoice({ crop, onChange }: { crop: boolean; onChange: (crop: boolean) => void }) {
  return (
    <div className="mt-3 text-center text-sm text-slate-800">
      <label className="inline-flex items-center gap-2 py-1">
        <input type="checkbox" checked={crop} onChange={(e) => onChange(e.target.checked)} className="size-4" aria-describedby="crop-help" data-testid="crop-photos" />
        Crop photos to the page
      </label>
      <p id="crop-help" className="text-xs text-slate-600">
        Did it cut something off? Turn this off and add the photo again.
      </p>
    </div>
  );
}
