/** Minimal Chrome contract consumed by the workspace; unrelated extension APIs stay private. */
declare const chrome: {
  storage: {
    local: {
      get(key: string, callback: (data: { jwt?: unknown }) => void): void;
    };
  };
  runtime: {
    lastError?: { message?: string };
  };
};
