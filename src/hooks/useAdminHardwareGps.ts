import { useEffect, useState } from 'react';
import { supabase } from '../services/supabase.client';
import type { HardwareGpsPosition } from '../domain/admin-hardware-gps';
export function useAdminHardwareGps(truckIds: string[]) {
  const key = [...new Set(truckIds)].join(',');
  const [state, setState] = useState<{ key: string; positions: HardwareGpsPosition[]; error: string }>({ key: '', positions: [], error: '' });
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      if (!key) { setState({ key, positions: [], error: '' }); return; }
      try {
        const ids = key.split(',');
        const batches = Array.from({ length: Math.ceil(ids.length / 20) }, (_, index) => ids.slice(index * 20, (index + 1) * 20));
        const results = await Promise.all(batches.map(batch => supabase.functions.invoke('admin-hardware-gps', { body: { truckIds: batch } })));
        const invalid = results.some(result => result.error || !Array.isArray(result.data?.positions));
        const data = { positions: results.flatMap(result => result.data?.positions ?? []) };
        const error = invalid;
        if (cancelled) return;
        if (error || !Array.isArray(data?.positions)) throw new Error('Unavailable');
        setState({ key, positions: data.positions as HardwareGpsPosition[], error: '' });
      } catch { if (!cancelled) setState({ key, positions: [], error: 'Hardware GPS unavailable. Showing Driver app GPS where available.' }); }
      if (!cancelled) timer = setTimeout(() => void load(), 8000);
    }
    void load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key]);
  return state.key === key ? state : { positions: [], error: '' };
}
