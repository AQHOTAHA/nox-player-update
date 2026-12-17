import { useId } from 'react';

interface BloodDripEdgeProps {
  variant?: 'header' | 'card' | 'overlay';
  disabled?: boolean;
  className?: string;
}

export function BloodDripEdge({
  variant = 'header',
  disabled = false,
  className = '',
}: BloodDripEdgeProps) {
  const uid = useId().replace(/:/g, '');
  if (disabled) return null;

  const isHeader = variant === 'header';
  const height = isHeader ? 34 : variant === 'overlay' ? 28 : 22;
  const gradId = `noxDripGrad-${variant}-${uid}`;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 right-0 top-full overflow-visible select-none ${className}`}
      style={{ height: `${height}px` }}
    >
      {/* Viscous organic theme-adaptive drip edge SVG */}
      <svg
        viewBox="0 0 1200 44"
        preserveAspectRatio="none"
        className="w-full h-full block opacity-95"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--nox-accent-raw-secondary)" stopOpacity="0.92" />
            <stop offset="52%" stopColor="var(--nox-accent-primary)" stopOpacity="0.94" />
            <stop offset="100%" stopColor="rgb(var(--nox-tint-rgb))" stopOpacity="0.98" />
          </linearGradient>
        </defs>

        {/* Base thin pooling seam + staggered tendrils */}
        <path
          d="M0,0 L1200,0 L1200,3 C1175,3 1166,18 1160,18 C1154,18 1148,4 1120,4 C1085,4 1074,29 1068,29 C1062,29 1055,3 1020,3 C978,3 972,14 967,14 C962,14 956,2 910,2 C865,2 856,36 849,36 C842,36 835,4 795,4 C745,4 740,21 734,21 C728,21 722,3 680,3 C635,3 628,31 622,31 C616,31 610,3 565,3 C520,3 514,15 509,15 C504,15 498,2 440,2 C398,2 390,38 383,38 C376,38 369,4 328,4 C285,4 278,19 273,19 C268,19 262,3 210,3 C165,3 158,28 152,28 C146,28 140,3 92,3 C58,3 50,15 44,15 C38,15 28,3 0,3 Z"
          fill={`url(#${gradId})`}
          className="nox-blood-tendril"
        />
      </svg>

      {/* Individual falling theme-tinted droplets */}
      {isHeader ? (
        <>
          <span
            className="nox-blood-drop absolute top-3 left-[12.6%]"
            style={{ animationDelay: '0.4s' }}
          >
            <BloodTeardrop size={9} />
          </span>
          <span
            className="nox-blood-drop absolute top-4 left-[31.9%]"
            style={{ animationDelay: '2.1s' }}
          >
            <BloodTeardrop size={10} />
          </span>
          <span
            className="nox-blood-drop-short absolute top-2.5 left-[51.8%]"
            style={{ animationDelay: '3.6s' }}
          >
            <BloodTeardrop size={7} />
          </span>
          <span
            className="nox-blood-drop absolute top-4 left-[70.7%]"
            style={{ animationDelay: '1.3s' }}
          >
            <BloodTeardrop size={9} />
          </span>
          <span
            className="nox-blood-drop-short absolute top-2.5 left-[88.9%]"
            style={{ animationDelay: '4.2s' }}
          >
            <BloodTeardrop size={8} />
          </span>
        </>
      ) : (
        <>
          <span
            className="nox-blood-drop-short absolute top-2 left-[22%]"
            style={{ animationDelay: '0.9s' }}
          >
            <BloodTeardrop size={8} />
          </span>
          <span
            className="nox-blood-drop-short absolute top-2.5 left-[69%]"
            style={{ animationDelay: '2.8s' }}
          >
            <BloodTeardrop size={7} />
          </span>
        </>
      )}
    </div>
  );
}

function BloodTeardrop({ size = 8 }: { size?: number }) {
  const dropUid = useId().replace(/:/g, '');
  const shineId = `noxDropShine-${dropUid}`;
  return (
    <svg
      width={size}
      height={Math.round(size * 1.5)}
      viewBox="0 0 10 15"
      className="block"
      style={{
        filter: 'drop-shadow(0 4px 6px rgba(var(--nox-accent-rgb), 0.72))',
      }}
    >
      <defs>
        <radialGradient id={shineId} cx="35%" cy="62%" r="60%">
          <stop offset="0%" stopColor="var(--nox-accent-raw-secondary)" />
          <stop offset="55%" stopColor="var(--nox-accent-primary)" />
          <stop offset="100%" stopColor="rgb(var(--nox-tint-rgb))" />
        </radialGradient>
      </defs>
      <path
        d="M5 0.5 C6.7 4.8, 9.2 7.8, 9.2 10.6 A4.2 4.2 0 1 1 0.8 10.6 C0.8 7.8, 3.3 4.8, 5 0.5 Z"
        fill={`url(#${shineId})`}
      />
      <ellipse cx="3.6" cy="10.2" rx="0.9" ry="1.6" fill="rgba(255,255,255,0.28)" />
    </svg>
  );
}

interface BloodParallaxBackdropProps {
  scrollY: number;
  disabled?: boolean;
  showBloodDrips?: boolean;
}

/**
 * Multi-depth parallax architectural backdrop anchored in the active dark canvas.
 * Renders arterial veins when Drip Edge is active, or subtle theme-tinted
 * atmospheric light conduits when Drip Edge is off.
 */
export function BloodParallaxBackdrop({
  scrollY,
  disabled = false,
  showBloodDrips = true,
}: BloodParallaxBackdropProps) {
  if (disabled) return null;

  const farOffset = -scrollY * 0.16;
  const midOffset = -scrollY * 0.34;

  if (!showBloodDrips) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      >
        <div
          className="absolute inset-x-0 -top-24 h-[140%] opacity-30"
          style={{
            transform: `translate3d(0, ${farOffset.toFixed(1)}px, 0)`,
            willChange: 'transform',
            background:
              'radial-gradient(50% 35% at 22% 18%, rgba(var(--nox-accent-rgb), 0.14) 0%, transparent 72%), radial-gradient(45% 32% at 82% 55%, rgba(var(--nox-secondary-rgb), 0.10) 0%, transparent 75%)',
          }}
        />
        <div
          className="absolute inset-x-0 -top-16 h-[160%] opacity-25"
          style={{
            transform: `translate3d(0, ${midOffset.toFixed(1)}px, 0)`,
            willChange: 'transform',
          }}
        >
          <svg viewBox="0 0 1440 900" preserveAspectRatio="none" className="w-full h-full">
            <line x1="210" y1="0" x2="210" y2="900" stroke="rgba(var(--nox-accent-rgb), 0.2)" strokeWidth="1" />
            <line x1="720" y1="0" x2="720" y2="900" stroke="rgba(var(--nox-secondary-rgb), 0.12)" strokeWidth="1" />
            <line x1="1210" y1="0" x2="1210" y2="900" stroke="rgba(var(--nox-accent-rgb), 0.18)" strokeWidth="1" />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Far Depth Layer: deep theme-tinted arterial silhouettes */}
      <div
        className="absolute inset-x-0 -top-24 h-[140%] opacity-40"
        style={{
          transform: `translate3d(0, ${farOffset.toFixed(1)}px, 0)`,
          willChange: 'transform',
        }}
      >
        <svg viewBox="0 0 1440 900" preserveAspectRatio="none" className="w-full h-full">
          <path
            d="M140,0 L142,310 C142,340 135,355 140,385 C144,355 138,340 138,310 Z M520,0 L523,190 C523,225 517,242 521,270 C526,242 519,225 519,190 Z M990,0 L993,420 C993,458 986,476 991,512 C996,476 989,458 989,420 Z M1290,0 L1292,240 C1292,272 1287,288 1291,316 C1295,288 1290,272 1290,240 Z"
            fill="rgba(var(--nox-tint-rgb), 0.72)"
          />
        </svg>
      </div>

      {/* Mid Depth Layer: accent hairline conduits */}
      <div
        className="absolute inset-x-0 -top-16 h-[160%] opacity-55"
        style={{
          transform: `translate3d(0, ${midOffset.toFixed(1)}px, 0)`,
          willChange: 'transform',
        }}
      >
        <svg viewBox="0 0 1440 900" preserveAspectRatio="none" className="w-full h-full">
          <path
            d="M275,0 L277,155 C277,178 272,190 276,214 C280,190 275,178 275,155 Z M760,0 L762,250 C762,276 756,292 761,322 C765,292 759,276 759,250 Z M1145,0 L1147,185 C1147,210 1142,222 1146,246 C1150,222 1145,210 1145,185 Z"
            fill="rgba(var(--nox-accent-rgb), 0.34)"
          />
        </svg>
      </div>
    </div>
  );
}
