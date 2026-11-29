import React, { Suspense, useRef, useEffect } from 'react';
import Spline from '@splinetool/react-spline';

export default function SplineScene({ scene = 'https://prod.spline.design/W6IaiEvZlAWWeBgH/scene.splinecode', className = '' }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Spline attaches a non-passive wheel listener on canvas/window that calls preventDefault()
    // By capturing wheel events in the capture phase before Spline's listener and stopping immediate propagation,
    // the native page scroll remains completely unobstructed.
    const onWheel = (e) => {
      e.stopImmediatePropagation();
    };

    el.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel, { capture: true });
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden bg-black [touch-action:pan-y] ${className}`}
    >
      <Suspense
        fallback={
          <div className="absolute inset-0 flex items-center justify-center bg-black text-[#8BA3C5] text-sm font-sans">
            <div className="flex items-center gap-3">
              <div className="size-5 border-2 border-[#8BA3C5] border-t-transparent rounded-full animate-spin" />
              <span>Loading 3D Experience...</span>
            </div>
          </div>
        }
      >
        <Spline
          scene={scene}
          style={{ width: '100%', height: '100%' }}
        />
      </Suspense>

      {/* Black cover overlay placed directly on top of the 'Built with Spline' badge */}
      <div
        className="absolute bottom-0 right-0 z-20 pointer-events-auto bg-black"
        style={{
          width: '350px',
          height: '100px',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
