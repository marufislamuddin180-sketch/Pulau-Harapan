/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import {
  supabaseConfigError,
  supabasePublicConfig,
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

  const sendConfigToFrame = useCallback(() => {
    if (!supabasePublicConfig || typeof window === 'undefined') return;
    const targetWindow = frameRef.current?.contentWindow;
    if (!targetWindow) return;
    targetWindow.postMessage(
      {
        type: 'wish-island:supabase-config',
        url: supabasePublicConfig.url,
        publishableKey: supabasePublicConfig.publishableKey,
      },
      window.location.origin
    );
  }, []);

  useEffect(() => {
    const focusFrame = () => {
      frameRef.current?.contentWindow?.focus();
    };
    const timer = window.setTimeout(focusFrame, 120);

    const handleFrameMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      if (
        event.data &&
        typeof event.data === 'object' &&
        event.data.type === 'wish-island:request-config'
      ) {
        sendConfigToFrame();
      }
    };
    window.addEventListener('message', handleFrameMessage);

    let active = true;
    void testSupabaseConnection().then((result) => {
      if (active) setConnCheck(result);
    });

    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('message', handleFrameMessage);
    };
  }, [sendConfigToFrame]);

  const showErrorBanner = Boolean(connCheck && !connCheck.ok && !bannerDismissed);

  return (
    <main className="fixed inset-0 h-screen w-screen overflow-hidden bg-[#6daec4]">
      <iframe
        ref={frameRef}
        src={src}
        title="Pulau Harapan 3D — Wish Island"
        className="block h-full w-full border-0"
        allow="autoplay"
        onLoad={() => {
          sendConfigToFrame();
          frameRef.current?.contentWindow?.focus();
        }}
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
      <Analytics />
    </main>
  );
}
