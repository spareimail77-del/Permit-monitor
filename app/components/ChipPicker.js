"use client";

import { useMemo, useRef, useState } from "react";
import { locKey, suggest } from "../../lib/locationMatch";

// One value, chosen the same way as the Location of the permit form: the person TYPES,
// matching values appear as tiles, and they TAP a tile. With nothing typed, the first tiles
// of the list are shown (the list is already sorted: most used first). The chosen value
// shows as a tag with a cross to change it.
//   options:  the values to offer.
//   allowNew: a typed value that is not in the list gets a "+ Add" tile.
//   onAddNew: optional async (typed) => saved value; it throws an Error to show a message
//             (used to add a place to the Location list). Without it the typed value is
//             simply used, and it becomes a tile for next time because it is then in the data.
// Matching runs in the browser only (lib/locationMatch.js): typing makes no requests.

const SHOWN = 24;

export default function ChipPicker({ id, value, onChange, options, allowNew = false, onAddNew, placeholder, disabled, invalid, idleCount = 12, emptyHint }) {
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState("");
  const inputRef = useRef(null);

  const typed = text.trim().replace(/\s+/g, " ").toUpperCase();
  const chosen = value ? [value] : [];
  const matches = useMemo(
    () => (typed ? suggest(typed, options, chosen, 1000) : options.filter((o) => locKey(o) !== locKey(value))),
    [typed, options, value] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const chips = typed ? matches.slice(0, SHOWN) : matches.slice(0, idleCount);
  const canAddTyped = allowNew && typed && !options.some((o) => locKey(o) === locKey(typed)) && locKey(typed) !== locKey(value);

  function choose(v) {
    if (disabled) return;
    onChange(v);
    setText("");
    setProblem("");
  }

  async function addTyped() {
    if (!canAddTyped || adding) return;
    setProblem("");
    if (!onAddNew) return choose(typed);
    setAdding(true);
    try {
      choose((await onAddNew(typed)) || typed);
    } catch (e) {
      setProblem(e?.message || "Could not add it.");
    }
    setAdding(false);
  }

  function onKeyDown(e) {
    if (e.key === "Enter") {
      e.preventDefault(); // Enter must not save the whole form
      if (typed && chips[0]) choose(chips[0]);
      else if (canAddTyped) addTyped();
    } else if (e.key === "Escape") {
      setText("");
    }
  }

  const hidden = Math.max(0, matches.length - chips.length);

  return (
    <div className={`lp${invalid ? " is-invalid" : ""}`}>
      <div className="lp-box" onClick={() => inputRef.current?.focus()}>
        {value ? (
          <span className="lp-tag">
            {value}
            <button
              type="button"
              className="lp-tag__x"
              onClick={() => {
                onChange("");
                setTimeout(() => inputRef.current?.focus(), 0);
              }}
              disabled={disabled}
              aria-label={`Change ${value}`}
            >
              ×
            </button>
          </span>
        ) : (
          <input
            id={id}
            ref={inputRef}
            className="lp-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setProblem("");
            }}
            onKeyDown={onKeyDown}
            disabled={disabled}
            maxLength={80}
            autoComplete="off"
            placeholder={placeholder || "Type to search, or tap a tile"}
            aria-label={placeholder || "Type to search"}
          />
        )}
      </div>

      {!value && (chips.length > 0 || canAddTyped) && (
        <div className="lp-chips" role="group" aria-label="Choices">
          {chips.map((c, i) => (
            <button key={c} type="button" className={`lp-chip${typed && i === 0 ? " is-top" : ""}`} onClick={() => choose(c)} disabled={disabled}>
              {c}
            </button>
          ))}
          {canAddTyped && (
            <button type="button" className="lp-chip lp-chip--add" onClick={addTyped} disabled={disabled || adding}>
              {adding ? "Adding…" : `+ Add “${typed}”`}
            </button>
          )}
        </div>
      )}
      {!value && hidden > 0 && <p className="pform-hint">{typed ? `${hidden} more: keep typing to narrow them down.` : `${hidden} more: type to search.`}</p>}
      {!value && typed && chips.length > 0 && <p className="pform-hint">Press Enter to pick the first one.</p>}
      {!value && typed && !chips.length && !canAddTyped && <p className="pform-hint">No match. Check the spelling.</p>}
      {!value && !typed && options.length === 0 && emptyHint && <p className="pform-hint">{emptyHint}</p>}
      {problem && <p className="pform-error">{problem}</p>}
    </div>
  );
}
