/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import {
  supabaseConfigError,
  testSupabaseConnection,
  type SupabaseConnectionCheck,
} from './lib/supabaseClient';

export default function App() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const src = `/wish-island-3d.html${search}`;
  const [connCheck, setConnCheck] = useState<SupabaseConnectionCheck | null>(
    supabaseConfigError
      ? { ok: false, message: supabaseConfigError, code: 'ENV_NOT_CONFIGURED', isConfigError: true }
      : null
  );
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    const focusFrame = () => {
      frameRef.current?.contentWindow?.focus();
    };
    const timer = window.setTimeout(focusFrame, 120);

    let active = true;
    void testSupabaseConnection().then((result) => {
      if (active) setConnCheck(result);
    });

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const showErrorBanner = Boolean(connCheck && !connCheck.ok && !bannerDismissed);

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

      {showErrorBanner && connCheck && (
        <div
          role="alert"
          className="fixed bottom-3 left-1/2 z-50 flex max-w-[min(92vw,36rem)] -translate-x-1/2 items-start gap-3 rounded-xl border border-amber-200/80 bg-[#fffaf0]/95 px-4 py-2.5 text-xs text-amber-950 shadow-lg"
        >
          <div className="min-w-0 flex-1 leading-relaxed">
            <strong className="font-semibold">
              {connCheck.isConfigError
                ? 'Konfigurasi Supabase belum lengkap'
                : 'Koneksi Supabase gagal'}
            </strong>
            <p className="mt-0.5 break-words text-amber-900/90">{connCheck.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Tutup pemberitahuan"
            className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-200/60"
          >
            Tutup
          </button>
        </div>
      )}
    </main>
  );
}
