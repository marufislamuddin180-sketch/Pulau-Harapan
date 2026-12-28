/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';

export default function App() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const src = `/wish-island-3d.html${search}`;

  useEffect(() => {
    const focusFrame = () => {
      frameRef.current?.contentWindow?.focus();
    };
    const timer = window.setTimeout(focusFrame, 120);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <main className="fixed inset-0 h-screen w-screen overflow-hidden bg-[#6daec4]">
      <iframe
        ref={frameRef}
        src={src}
        title="Pulau Harapan 3D — Wish Island"
        className="block h-full w-full border-0"
        allow="autoplay"
        onLoad={() => frameRef.current?.contentWindow?.focus()}
      />
    </main>
  );
}
