const TOKEN_STORAGE_KEY = "ndt_serial_ws_token";

type Listener = () => void;

const listeners = new Set<Listener>();
let cachedToken: string | null = null;

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    // Storage bloqueado por el navegador (modo privado, políticas, etc.).
    return null;
  }
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent): void {
  if (event.key !== TOKEN_STORAGE_KEY) return;
  cachedToken = event.newValue ?? "";
  notify();
}

/** Lee el token local guardado en este navegador. En SSR devuelve vacío. */
export function readStoredSerialToken(): string {
  const storage = getStorage();
  if (!storage) return "";
  try {
    return storage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Snapshot estable para useSyncExternalStore. */
export function getSerialTokenSnapshot(): string {
  if (typeof window === "undefined") return "";
  if (cachedToken === null) cachedToken = readStoredSerialToken();
  return cachedToken;
}

/** Suscribe cambios del token, incluidos otros tabs mediante el evento storage. */
export function subscribeSerialToken(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

/** Persiste el token en este navegador; con cadena vacía lo elimina. */
export function saveStoredSerialToken(token: string): void {
  const trimmed = token.trim();
  cachedToken = trimmed;
  const storage = getStorage();
  if (!storage) {
    notify();
    return;
  }
  try {
    if (trimmed) storage.setItem(TOKEN_STORAGE_KEY, trimmed);
    else storage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Si el storage falla, el token sigue vivo en memoria durante la sesión.
  }
  notify();
}

export function clearStoredSerialToken(): void {
  saveStoredSerialToken("");
}

/** Solo para tests: descarta el snapshot cacheado. */
export function resetSerialTokenStore(): void {
  cachedToken = null;
}
