import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearStoredSerialToken,
  getSerialTokenSnapshot,
  readStoredSerialToken,
  resetSerialTokenStore,
  saveStoredSerialToken,
  subscribeSerialToken,
} from "./serialTokenStorage";

class MemoryStorage {
  private values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

describe("serialTokenStorage", () => {
  let storage: MemoryStorage;
  let windowListeners: Record<string, (event: StorageEvent) => void>;

  beforeEach(() => {
    storage = new MemoryStorage();
    windowListeners = {};
    resetSerialTokenStore();
    vi.stubGlobal("window", {
      localStorage: storage,
      addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        windowListeners[type] = listener;
      },
      removeEventListener: (type: string) => {
        delete windowListeners[type];
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persiste el token entre lecturas", () => {
    saveStoredSerialToken("token-local-123456");
    expect(readStoredSerialToken()).toBe("token-local-123456");
  });

  it("recorta espacios y elimina el token con cadena vacía", () => {
    saveStoredSerialToken("  token-con-espacios  ");
    expect(readStoredSerialToken()).toBe("token-con-espacios");

    clearStoredSerialToken();
    expect(readStoredSerialToken()).toBe("");
  });

  it("devuelve vacío durante SSR (sin window)", () => {
    vi.stubGlobal("window", undefined);
    expect(readStoredSerialToken()).toBe("");
    expect(getSerialTokenSnapshot()).toBe("");
    expect(() => saveStoredSerialToken("token-local-123456")).not.toThrow();
  });

  it("no lanza si el navegador bloquea el storage", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("Storage bloqueado");
      },
    });

    expect(() => saveStoredSerialToken("token-local-123456")).not.toThrow();
    expect(readStoredSerialToken()).toBe("");
  });

  it("notifica a los suscriptores y sincroniza cambios de otros tabs", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSerialToken(listener);

    saveStoredSerialToken("token-inicial");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getSerialTokenSnapshot()).toBe("token-inicial");

    windowListeners.storage({
      key: "ndt_serial_ws_token",
      newValue: "token-de-otro-tab",
    } as StorageEvent);
    expect(getSerialTokenSnapshot()).toBe("token-de-otro-tab");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    saveStoredSerialToken("token-final");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
