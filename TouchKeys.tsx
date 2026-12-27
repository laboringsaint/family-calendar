import { useState } from "react";
import { ArrowBigUp, Delete } from "lucide-react";
export function typeKey(
  el: HTMLInputElement | null,
  key: string,
  edit: (text: string) => void,
) {
  if (!el || el.disabled) return;
  el.focus({ preventScroll: true });
  let start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  if (key === "Backspace" && start === end) {
    const previous = Array.from(el.value.slice(0, start)).pop();
    if (!previous) return;
    start -= previous.length;
  }
  const text = key === "Backspace" ? "" : key;
  if (el.value.length - (end - start) + text.length > el.maxLength) return;
  el.setRangeText(text, start, end, "end");
  edit(el.value);
}

export function TouchKeys({
  press,
  disabled,
}: {
  press: (key: string) => void;
  disabled: boolean;
}) {
  const [symbols, setSymbols] = useState(false);
  const [shift, setShift] = useState(false);
  const rows = symbols
    ? ["1234567890", "@#$&-+/:;", "()!%*=~"]
    : ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
  function letter(char: string) {
    const key = shift ? char.toUpperCase() : char;
    return (
      <button
        key={char}
        onClick={() => {
          press(key);
          setShift(false);
        }}
      >
        {key}
      </button>
    );
  }
  return (
    <fieldset
      className="touch-keys"
      aria-label="On-screen keyboard"
      disabled={disabled}
      onPointerDown={(e) => e.preventDefault()}
    >
      {rows.map((row, i) => (
        <div key={i}>
          {i === 2 && !symbols && (
            <button
              aria-label="Shift"
              aria-pressed={shift}
              onClick={() => setShift(!shift)}
            >
              <ArrowBigUp />
            </button>
          )}
          {Array.from(row, letter)}
          {i === 2 && (
            <button aria-label="Backspace" onClick={() => press("Backspace")}>
              <Delete />
            </button>
          )}
        </div>
      ))}
      <div>
        <button
          onClick={() => {
            setSymbols(!symbols);
            setShift(false);
          }}
        >
          {symbols ? "ABC" : "123"}
        </button>
        {letter("'")}
        {letter(",")}
        <button className="space" onClick={() => press(" ")}>
          Space
        </button>
        {letter(".")}
        {letter("?")}
      </div>
    </fieldset>
  );
}
