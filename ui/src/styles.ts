/** Scoped styles that follow the host theme tokens; no colours are hard-coded. */
export const styles = `
.ps-panel {display:flex;flex:1;flex-direction:column;height:100%;min-height:0;min-width:0;color:var(--text-primary);font:inherit;container-type:inline-size}
.ps-panel .ps-description {margin:0;color:var(--text-secondary);font-size:12px;line-height:1.65;max-width:76ch}
.ps-panel .ps-hint {margin:6px 0 0;color:var(--text-muted);font-size:12px;line-height:1.65;max-width:76ch}
.ps-section {min-width:0;margin:0 0 22px}
.ps-section-header {display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.ps-section-header > div:first-child {min-width:0}
.ps-section-header h3 {margin:0;font-size:13px;font-weight:600;line-height:1.5}
.ps-summary {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px;margin:0 0 20px;padding:2px 0 18px;border-bottom:1px solid var(--border-default)}
.ps-summary > div {min-width:0}
.ps-summary dt {font-size:11px;color:var(--text-muted);margin-bottom:5px}
.ps-summary dd {margin:0;font-size:14px;font-weight:600;overflow-wrap:anywhere}
.ps-summary code,.ps-meta code {font-family:var(--font-mono);font-size:12px;font-weight:500}
.ps-meta {margin:0;padding:0}
.ps-meta > div {display:grid;grid-template-columns:140px minmax(0,1fr);gap:16px;padding:9px 0;border-bottom:1px solid var(--border-default);font-size:12px}
.ps-meta dt {color:var(--text-muted)}
.ps-meta dd {margin:0;color:var(--text-secondary);overflow-wrap:anywhere}
.ps-list {list-style:none;margin:0;padding:0;border-top:1px solid var(--border-default)}
.ps-list li {display:flex;align-items:center;gap:10px;min-height:40px;padding:6px 0;border-bottom:1px solid var(--border-default);font-size:12px}
.ps-grow {flex:1;min-width:0}
.ps-dot {display:inline-block;flex-shrink:0;width:7px;height:7px;border-radius:50%;background:var(--text-muted)}
.ps-dot.is-ok {background:var(--accent-success)}
.ps-dot.is-warning {background:var(--accent-warning)}
.ps-dot.is-error {background:var(--accent-error)}
.ps-badge {display:inline-flex;align-items:center;gap:5px;padding:2px 6px;border:1px solid var(--border-default);border-radius:var(--radius-sm);font-size:10px;font-weight:500;color:var(--text-secondary);white-space:nowrap}
.ps-badge.is-ok {color:var(--accent-success)}
.ps-badge.is-warning {color:var(--accent-warning)}
.ps-badge.is-error {color:var(--accent-error)}
.ps-row,.ps-actions {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ps-row {margin:12px 0}
.ps-actions {justify-content:space-between;margin-top:20px;padding-top:16px;border-top:1px solid var(--border-default)}
.ps-panel .ps-button,.ps-settings-action {display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:6px 11px;border:1px solid var(--border-default);border-radius:var(--radius-sm);background:var(--bg-input);color:var(--text-primary);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
.ps-panel .ps-button:enabled:hover,.ps-settings-action:hover {background:var(--surface-hover)}
.ps-panel .ps-button:disabled {opacity:.5;cursor:default}
.ps-panel .ps-button-primary {background:var(--accent-primary);border-color:transparent;color:var(--text-inverse)}
.ps-panel .ps-button-primary:enabled:hover {background:var(--accent-primary);filter:brightness(1.08)}
.ps-panel .ps-button-quiet {background:transparent;border-color:transparent;color:var(--text-secondary)}
.ps-panel .ps-link {padding:3px 0;border:0;background:none;color:var(--text-accent);font:inherit;font-size:12px;text-align:left;cursor:pointer}
.ps-panel .ps-link:disabled {opacity:.5;cursor:default}
.ps-panel .ps-button:focus-visible,.ps-panel .ps-link:focus-visible,.ps-panel .ps-field:focus-visible,.ps-settings-action:focus-visible,.ps-choice input:focus-visible {outline:2px solid var(--border-focus);outline-offset:2px}
.ps-panel .ps-label {display:block;margin:0 0 6px;color:var(--text-secondary);font-size:12px;font-weight:500}
.ps-panel .ps-field {display:block;box-sizing:border-box;width:100%;min-height:32px;padding:7px 9px;border:1px solid var(--border-default);border-radius:var(--radius-sm);background:var(--bg-input);color:var(--text-primary);font:inherit;font-size:12px}
.ps-panel .ps-field:disabled {opacity:.6}
.ps-form {display:grid;gap:16px;margin-top:18px}
.ps-columns {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.ps-choices {display:grid;gap:8px;margin:0;padding:0;border:0}
.ps-choices legend {padding:0;margin-bottom:6px;color:var(--text-secondary);font-size:12px;font-weight:500}
.ps-choice {display:flex;align-items:flex-start;gap:9px;padding:9px 11px;border:1px solid var(--border-default);border-radius:var(--radius-sm);font-size:12px;line-height:1.5;cursor:pointer}
.ps-choice input {margin-top:3px;accent-color:var(--accent-primary);flex-shrink:0}
.ps-choice strong {display:block;font-weight:500}
.ps-choice span {color:var(--text-muted)}
.ps-feedback {margin:10px 0;padding:8px 10px;border:1px solid var(--border-default);border-radius:var(--radius-sm);font-size:12px;color:var(--text-secondary);overflow-wrap:anywhere}
.ps-feedback.is-error {border-left:3px solid var(--accent-error);color:var(--accent-error)}
.ps-pending {display:flex;align-items:center;gap:8px}
.ps-pending::before {content:'';width:10px;height:10px;flex-shrink:0;border:2px solid var(--border-default);border-top-color:var(--accent-primary);border-radius:50%;animation:ps-spin .8s linear infinite}
@keyframes ps-spin {to {transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce) {.ps-pending::before {animation:none}}
.ps-account {padding:20px;box-sizing:border-box}
.ps-account h3 {margin:0 0 8px;font-size:14px}
.ps-connected {display:flex;align-items:center;justify-content:space-between;gap:12px;margin:16px 0 0;padding:10px 0;border-top:1px solid var(--border-default);border-bottom:1px solid var(--border-default)}
.ps-warnings {margin:14px 0;padding-left:20px;font-size:12px;line-height:1.6;color:var(--text-secondary)}
.ps-grid {flex:1;min-height:200px;min-width:0}
.ps-lint {padding:12px 0;border-bottom:1px solid var(--border-default);font-size:12px}
.ps-lint-title {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ps-lint p {margin:6px 0 0;color:var(--text-secondary);line-height:1.6;overflow-wrap:anywhere}
.ps-lint code {font-family:var(--font-mono);font-size:11px;color:var(--text-primary);border:1px solid var(--border-default);border-radius:var(--radius-sm);padding:0 4px}
.ps-subtle {display:block;color:var(--text-muted);font-size:11px;margin-top:2px}
.ps-code {margin:8px 0 0;padding:8px 10px;border:1px solid var(--border-default);border-radius:var(--radius-sm);background:var(--bg-input);color:var(--text-primary);font-family:var(--font-mono);font-size:11px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
.ps-notes {margin:0;color:var(--text-secondary);font-size:12px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
.ps-feedback.is-warning {border-left:3px solid var(--accent-warning);color:var(--text-primary)}
.ps-provider-intro {padding:20px 20px 0}
.ps-provider-intro h3 {display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:14px}
@container (max-width:560px) {.ps-columns,.ps-summary {grid-template-columns:minmax(0,1fr)}.ps-meta > div {grid-template-columns:minmax(0,1fr);gap:2px}}
`;
