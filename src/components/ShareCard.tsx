import { useEffect, useMemo, useRef, useState } from 'react';
import { canvasToPngBlob, drawShareCard, type ShareCardInput } from '../game/shareCard';

export function ShareCard({
  wins,
  losses,
  gradeLabel,
  modeLabel,
  rosterNames,
  chase,
  sharedDraft,
  challengeCode,
}: ShareCardInput) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const roster = rosterNames.join('|');

  const canvas = useMemo(
    () =>
      drawShareCard({
        wins,
        losses,
        gradeLabel,
        modeLabel,
        rosterNames: roster.split('|'),
        chase,
        sharedDraft,
        challengeCode,
      }),
    [wins, losses, gradeLabel, modeLabel, roster, chase, sharedDraft, challengeCode],
  );

  useEffect(() => {
    hostRef.current?.replaceChildren(canvas);
  }, [canvas]);

  const download = async () => {
    const blob = await canvasToPngBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `82-0-${wins}-${losses}.png`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus('Image downloaded.');
  };

  const shareNative = async () => {
    const blob = await canvasToPngBlob(canvas);
    const file = new File([blob], `82-0-${wins}-${losses}.png`, {
      type: 'image/png',
    });
    const text = `82-0 · ${wins}-${losses} · ${gradeLabel}`;
    try {
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: '82-0', text, files: [file] });
        setStatus('Shared.');
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: '82-0', text });
        setStatus('Shared text.');
        return;
      }
      await download();
    } catch {
      setStatus(null);
    }
  };

  return (
    <div>
      <div
        ref={hostRef}
        className="share-card-preview"
        data-testid="share-card"
        role="img"
        aria-label={`Share card: ${wins}-${losses}, ${gradeLabel}`}
      />
      <div className="btn-row" style={{ marginTop: '1rem' }}>
        <button type="button" className="btn btn-primary" onClick={shareNative}>
          Share image
        </button>
        <button type="button" className="btn btn-secondary" onClick={download}>
          Download PNG
        </button>
      </div>
      {status && <p className="toast">{status}</p>}
    </div>
  );
}
