import { useState, useEffect, useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { api } from "./api";
export function useResource<T>(path: string | null, load?: (path: string) => Promise<T>) {
  const [data, setData] = useState<T | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  useEffect(() => {
    let live = true;
    if (!path) {
      setData(null);
      setLoading(false);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    // A new household/filter must not retain a previous household's financial data.
    setData(null);
    (load ? load(path) : api<T>(path))
      .then((value) => {
        if (live) { setData(value); setLoadedPath(path); }
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [path, version, load]);
  return { data: loadedPath === path ? data : null, loading, error, refresh };
}
