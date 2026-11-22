import { useCallback, useEffect, useState } from 'react';
import { checkOnnxModelAvailability } from '../services/onnxInferenceService';

export interface OfflineAppState {
  isOnline: boolean;
  swActive: boolean;
  modelReadyOffline: boolean;
  customModelName: string | null;
  isDemoMode: boolean;
  refreshCapabilities: () => Promise<void>;
}

export function useOfflineStatus(): OfflineAppState {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [swActive, setSwActive] = useState<boolean>(false);
  const [modelReadyOffline, setModelReadyOffline] = useState<boolean>(false);
  const [customModelName, setCustomModelName] = useState<string | null>(null);

  const inspectCapabilities = useCallback(async () => {
    let hasSw = false;
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        hasSw = Boolean(reg && (reg.active || reg.waiting || reg.installing));
      } catch {
        hasSw = false;
      }
    }

    const onnxStatus = await checkOnnxModelAvailability().catch(() => ({
      available: false,
      customModelName: null,
      labels: [],
    }));

    setSwActive(hasSw);
    setModelReadyOffline(onnxStatus.available);
    setCustomModelName(onnxStatus.customModelName ?? null);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void inspectCapabilities();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void inspectCapabilities();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [inspectCapabilities]);

  return {
    isOnline,
    swActive,
    modelReadyOffline,
    customModelName,
    isDemoMode: true,
    refreshCapabilities: inspectCapabilities,
  };
}
