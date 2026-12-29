import React from 'react';
import type { RankId } from '@kammelhom/engine';
import { RankBadge, rankPicture } from './RankBadge';

export type RankWay = 'up' | 'down' | 'first';

/** The badge leaves the ground this long before its sound, and hits it on the sound's last note (`first`: on the big chord). */
export const RANK_TURN: Record<RankWay, { lead: number; hit: number }> = {
  up: { lead: 380, hit: 270 },
  down: { lead: 200, hit: 320 },
  first: { lead: 0, hit: 660 },
};

const FILL = 'block w-full h-full';

/** A badge as it is in the air: `face` without the shadow painted in its picture and `rim` its plain metal. */
type Cut = { face: string; rim: string };
const cuts = new Map<RankId, Cut | null>();

/** Cuts the badge out of its picture, before it is needed. */
export async function cutBadge(rank: RankId | null) {
  if (!rank || cuts.has(rank)) return;
  cuts.set(rank, null);
  try {
    const img = new Image();
    img.src = rankPicture(rank);
    await img.decode();
    const size = img.naturalWidth;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    // A data: address, because the site's own rules refuse blob: pictures
    const save = async () => {
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok));
      const cut = new Image();
      cut.src = await new Promise<string>((ok, bad) => {
        const reader = new FileReader();
        reader.onload = () => ok(reader.result as string);
        reader.onerror = bad;
        reader.readAsDataURL(blob!);
      });
      await cut.decode();
      return cut.src;
    };
    pen.drawImage(img, 0, 0);
    const picture = pen.getImageData(0, 0, size, size);
    const px = picture.data;
    // The outermost metal, inside its black outline, gives the colour of the rim
    let [r, g, b, n] = [0, 0, 0, 0];
    for (let i = 0, inside = 0; i < px.length; i += 4) {
      if (i % (size * 4) === 0) inside = 0;
      // The painted shadow is see-through, the badge is not
      px[i + 3] = (px[i + 3] - 215) * 6.4;
      if (px[i + 3] < 255 || inside > 13 || (px[i] < 70 && px[i + 1] < 70 && px[i + 2] < 70)) continue;
      inside++;
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
      n++;
    }
    pen.putImageData(picture, 0, 0);
    const face = await save();
    pen.globalCompositeOperation = 'source-in';
    const metal = pen.createLinearGradient(0, 0, 0, size);
    for (const [at, light] of [[0, 1.15], [1, 0.4]]) metal.addColorStop(at, `rgb(${[r, g, b].map((c) => Math.min(255, Math.round((c / n) * light)))})`);
    pen.fillStyle = metal;
    pen.fillRect(0, 0, size, size);
    cuts.set(rank, { face, rim: await save() });
  } catch {
    // Without it the picture itself flies
  }
}

/** One side of the metal: its face with the light on it, and the thickness below it. */
const Side: React.FC<{ rank: RankId | null; side: 'old' | 'new' }> = ({ rank, side }) => {
  const cut = rank && cuts.get(rank);
  const face = cut ? cut.face : rankPicture(rank);
  return (
    <>
      {(cut ? [5, 4, 3, 2, 1, 0] : [0]).map((below) => (
        <b key={below} data-side={side} style={{ '--below': below } as React.CSSProperties}>
          <img src={below ? cut!.rim : face} alt="" draggable={false} decoding="sync" />
          {!below && <img src={face} alt="" className="rank-lit" decoding="sync" />}
          {!below && <img src={face} alt="" className="rank-dim" decoding="sync" />}
        </b>
      ))}
    </>
  );
};

/** Scraps of leather, felt and linen that jump off the ground and fall back, no two the same. */
const Scraps: React.FC<{ count: number; reach: number }> = ({ count, reach }) => (
  <>
    {Array.from({ length: count }, (_, i) => {
      const some = (n: number) => (Math.sin(i * 12.99 + n * 78.23) * 43758.5) % 1; // -1 to 1, the same every time
      const angle = ((i + some(1) * 0.35) / count) * 2 * Math.PI;
      const far = reach * (0.82 + some(2) * 0.24);
      return (
        <s
          key={i}
          style={
            {
              '--x': `${Math.sin(angle) * far * 1.15}px`,
              '--y': `${-Math.cos(angle) * far * 0.8}px`,
              '--size': `${reach * (0.13 + some(3) * 0.045)}px`,
              '--axis': `${some(4)}, ${some(5)}, 1`,
              '--spin': `${some(6) > 0 ? 400 : -400}deg`,
            } as React.CSSProperties
          }
        />
      );
    })}
  </>
);

/**
 * The badge changes: up it is tossed like a coin and lands as the new one, down it falls over on to its other side,
 * and the first one of a season drops on its empty place. `late` starts it that many ms into the way.
 */
export const RankTurn: React.FC<{ from: RankId | null; to: RankId | null; way: RankWay; place: number; large: boolean; late: number; className: string }> = ({
  from,
  to,
  way,
  place,
  large,
  late,
  className,
}) => {
  const { lead, hit } = RANK_TURN[way];
  const flight = lead + hit;
  /** About as large as the badge. */
  const px = way === 'first' && large ? 220 : large ? 128 : 80;
  return (
    <div
      className={`rank-turn ${className}`}
      data-way={way}
      data-large={large || undefined}
      style={{ '--flight': `${flight}ms`, '--late': `${-late}ms`, '--hit': `${flight - late}ms` } as React.CSSProperties}
    >
      {way !== 'down' && <i className="rank-glow" aria-hidden="true" />}
      <i className="rank-puff" aria-hidden="true" />
      {way !== 'down' && <Scraps count={8 + place} reach={px * (way === 'first' ? 1.05 : 1.4)} />}
      {way === 'first' && (
        <span className="rank-empty">
          <RankBadge rank={null} className={FILL} />
        </span>
      )}
      <i className="rank-shade" aria-hidden="true" />
      <div className="rank-fly">
        <div className="rank-air" aria-hidden="true">
          <div className="rank-spin">
            {way !== 'first' && <Side rank={from} side="old" />}
            <Side rank={to} side="new" />
          </div>
        </div>
        <div className="rank-down">
          <RankBadge rank={to} className={FILL} />
        </div>
        {way === 'down' ? (
          <span className="rank-dark"><RankBadge rank={to} className={FILL} /></span>
        ) : (
          <span className="rank-glint"><span><RankBadge rank={to} className={FILL} /></span></span>
        )}
      </div>
    </div>
  );
};
