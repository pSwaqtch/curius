/** Minimal Chrome contract consumed by the workspace; unrelated extension APIs stay private. */
interface ChromeStorageArea {
  get(key: string, callback: (data: Record<string, unknown>) => void): void;
  set(data: Record<string, unknown>, callback: () => void): void;
}
interface ChromeStorageChanges {
  addListener(listener: (changes: Record<string, {newValue?: unknown}>, area: string) => void): void;
}
declare const chrome: {
  storage: {
    local: ChromeStorageArea;
    onChanged: ChromeStorageChanges;
  };
  runtime: {
    lastError?: { message?: string };
  };
};
