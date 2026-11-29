import { useState } from "react";

const METHOD_COLORS = {
  GET: "#22c55e",
  POST: "#3b82f6",
};

const exampleText = (endpoint) => (endpoint.input == null ? "" : JSON.stringify(endpoint.input, null, 2));

export default function RequestForm({ endpoint, onSubmit, loading }) {
  // App remounts this form per procedure (key), so the input starts from that procedure's example
  const [inputText, setInputText] = useState(() => exampleText(endpoint));

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit(inputText);
  };

  return (
    <div className="request-form">
      <div className="request-header">
        <span
          className="method-tag"
          style={{ background: METHOD_COLORS[endpoint.method] }}
        >
          {endpoint.method}
        </span>
        <code className="request-path">{endpoint.path}</code>
        <span className="field-meta">{endpoint.kind}</span>
        {endpoint.auth && (
          <span className="auth-required">🔒 Auth required</span>
        )}
      </div>
      <p className="endpoint-description">{endpoint.description}</p>

      <form onSubmit={handleSubmit}>
        <div className="fields">
          <div className="field-row">
            <label className="field-label">
              <span className="field-name">Input (JSON)</span>
              <span className="field-meta">
                [{endpoint.method === "GET" ? "?input= query string" : "request body"}
                {endpoint.inferred ? ", example inferred from a call site" : ""}
                {endpoint.input == null ? ", none expected" : ""}]
              </span>
            </label>
            <textarea
              className="field-input field-textarea"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="No input"
              rows={Math.min(12, Math.max(3, inputText.split("\n").length))}
            />
          </div>
        </div>

        <button className="send-btn" type="submit" disabled={loading}>
          {loading ? "Sending…" : `Send ${endpoint.kind}`}
        </button>
      </form>
    </div>
  );
}
