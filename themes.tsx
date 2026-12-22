import { useRef } from "react";
import { Palette, X, Check } from "lucide-react";
const choices = [
  "Classic",
  "Spring",
  "Summer",
  "Autumn",
  "Winter",
  "Christmas",
  "Kyla’s Bash",
] as const;
type Theme = (typeof choices)[number];

function Sprig() {
  return (
    <svg
      className="sprig"
      viewBox="0 0 145 75"
      fill="none"
      strokeLinecap="round"
      strokeWidth="2"
    >
      <g stroke="#93c9ae" transform="rotate(12 70 37)">
        <path d="M21 42Q64 23 122 46" />
        {[36, 54, 73, 92].map((x, i) => (
          <g
            key={x}
            transform={`translate(${x} ${34 + Math.abs(i - 1) * 2}) rotate(${i * 8 - 9})`}
          >
            <path
              d="M0 0Q-16 -2 -23 -17Q-8 -16 0 0L-17 -13M5 0Q-8 0 -16 19Q0 16 5 0L-10 14"
              fill="#79c6a533"
            />
          </g>
        ))}
      </g>
      <g fill="#f89080">
        {[
          [108, 38],
          [119, 34],
          [116, 46],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="5" />
        ))}
      </g>
      <path stroke="#ffdb74" d="M8 42v12m-6 -6h12M137 16v8m-4 -4h8" />
    </svg>
  );
}
function Blossom({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g
      transform={`translate(${x} ${y})`}
      stroke={color}
      fill={color}
      fillOpacity=".18"
    >
      {[0, 72, 144, 216, 288].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle})`}
          d="M0 -3 C-16 -12 -5 -23 0 -16 C7 -23 14 -11 0 -3Z"
        />
      ))}
      <circle r="4" fill="#ffe18b" stroke="#ffe18b" fillOpacity=".95" />
    </g>
  );
}
function Snow({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(14) scale(${r})`}>
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <path
          key={a}
          transform={`rotate(${a})`}
          d="M0 0V-23M-6 -18L0 -12L6 -18M-4 -9L0 -5L4 -9"
        />
      ))}
    </g>
  );
}
function Christmas() {
  return (
    <>
      <path stroke="#ffdf88" d="M8 13Q70 46 137 9" />
      {["#ff8282", "#ffde82", "#95e0bc", "#ff858b", "#ffe08c", "#82ddba"].map(
        (color, i) => (
          <g
            key={i}
            transform={`translate(${16 + i * 22} ${[17, 24, 28, 28, 23, 15][i]})`}
            stroke={color}
          >
            <path d="M0 0v6" />
            <ellipse cy="9" rx="2.5" ry="4" fill={color} />
          </g>
        ),
      )}
      {[0, 1, 2].map((i) => (
        <g
          key={i}
          transform={`translate(${[37, 106, 72][i]} 68) scale(${i === 2 ? 1 : 0.64})`}
        >
          <path
            stroke="#a0e5b3"
            fill="#1b513d"
            d="M0 -51L-14 -31L-8 -32L-21 -16L-13 -18L-28 0Q0 -4 28 0L13 -18L21 -16L8 -32L14 -31Z"
          />
          <path
            stroke="#ffedc2"
            d="M-11 -33Q-2 -29 10 -36M-17 -18Q-5 -14 16 -21M0 -1v6"
          />
          <path
            fill="#ffdf78"
            stroke="#ffdf78"
            d="M0 -64L2 -58L9 -58L4 -54L6 -48L0 -52L-6 -48L-4 -54L-9 -58L-2 -58Z"
          />
          <path
            stroke="#ff797e"
            strokeWidth="5"
            d="M-9 -10h.2M6 -24h.2M11 -7h.2"
          />
        </g>
      ))}
    </>
  );
}
const partyColors = ["#ff8fc8", "#78e7de", "#ffdc73", "#c5a0ff"];
function Party({ cake }: { cake: boolean }) {
  return (
    <>
      {partyColors.map((color, i) => (
        <g
          key={i}
          stroke={color}
          strokeWidth="3"
          transform={`rotate(${i * 90} 72 37)`}
        >
          <path
            d={
              i % 2
                ? "M50 -15l5 -7M84 -13l-3 -6"
                : "M21 18l7 6M111 13l4 -7M12 46q11 -10 15 0t11 -1"
            }
          />
        </g>
      ))}
      {cake ? (
        <g>
          <path
            stroke="#ffd877"
            d="M34 65Q71 69 111 65M43 64V36Q75 30 102 36V64M43 54Q75 59 102 54"
            fill="#ffb96933"
          />
          <path
            stroke="#ff9ccf"
            fill="#ff83ba80"
            d="M42 36Q72 27 103 36V42Q99 47 96 42T86 45T76 42T66 45T56 42T42 44Z"
          />
          {[56, 72, 88].map((x, i) => (
            <g key={x} transform={`translate(${x} 30)`}>
              <path stroke={partyColors[i]} strokeWidth="4" d="M0 0v-12" />
              <path
                fill="#ffdf76"
                stroke="#ffe5a1"
                d="M0 -16Q-6 -19 1 -26Q6 -18 0 -16Z"
              />
            </g>
          ))}
        </g>
      ) : (
        <>
          <path
            stroke="#fae7cf"
            d="M49 46Q55 46 73 64Q74 51 71 33M73 64Q88 58 99 42M65 59q-14 8 8 5q19 -11 12 1l-12 -1l4 9"
          />
          {[0, 1, 2].map((i) => (
            <g
              key={i}
              transform={`translate(${[48, 98, 72][i]} ${[30, 27, 18][i]}) rotate(${[-21, 22, 4][i]})`}
              stroke={partyColors[i]}
              fill={partyColors[i]}
              fillOpacity=".5"
            >
              <path d="M0 17C-15 15 -24 -15 0 -16C24 -15 15 15 0 17L-3 21H3Z" />
              <path stroke="white" d="M-9 -4q1 -6 6 -7" />
            </g>
          ))}
        </>
      )}
    </>
  );
}
export function Flourish({
  theme,
  right = false,
}: {
  theme: Theme;
  right?: boolean;
}) {
  if (theme === "Classic") return <Sprig />;
  return (
    <svg
      aria-hidden="true"
      className="sprig"
      viewBox="0 0 145 75"
      fill="none"
      stroke="var(--accent)"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {theme === "Kyla’s Bash" && <Party cake={right} />}
      {theme === "Christmas" && <Christmas />}
      {theme === "Spring" && (
        <>
          <path
            stroke="#a6db94"
            d="M12 51Q68 61 124 22M40 53L39 34M79 44L92 24M63 50Q53 26 44 31Q48 47 63 50M83 43Q100 40 104 54Q89 56 83 43M111 31Q110 16 126 10Q125 25 111 31"
            fill="#9acc7626"
          />
          <Blossom x={34} y={31} color="#ffafc8" />
          <Blossom x={85} y={25} color="#fff2ce" />
          <Blossom x={116} y={46} color="#e0b0ff" />
        </>
      )}
      {theme === "Summer" && (
        <>
          <g stroke="#ffda72">
            <circle cx="73" cy="33" r="18" fill="#ffcd5526" />
            {Array.from({ length: 14 }, (_, i) => (
              <path
                key={i}
                transform={`rotate(${(i * 360) / 14} 73 33)`}
                d="M73 10L74 3"
              />
            ))}
          </g>
          {[47, 56, 65].map((y, i) => (
            <path
              key={y}
              stroke={i === 1 ? "#8adbd8" : "#8bcff4"}
              transform={`translate(${i * 4} ${y})`}
              d="M9 0q10 -8 20 0t20 0t20 0t20 0t20 0t20 0"
            />
          ))}
          <path
            d="M10 21q6 -4 11 2q3 -7 10 -7M107 15q7 -1 10 5q5 -7 12 -5"
            stroke="#ffedce"
          />
        </>
      )}
      {theme === "Autumn" && (
        <>
          <path d="M11 50Q70 61 126 20" stroke="#dcad70" />
          {["#ffbd63", "#ed815b", "#f6cc72"].map((color, i) => (
            <g
              key={i}
              transform={`translate(${36 + i * 36} ${[42, 39, 27][i]}) rotate(${[-30, 23, 44][i]})`}
              stroke={color}
              fill={color}
              fillOpacity=".18"
            >
              <path d="M0 12L-15 11L-12 6L-22 -3L-13 -4L-14 -11L-5 -6L0 -24L6 -7L15 -13L13 -4L22 -4L12 6L15 10Z" />
              <path d="M0 19V-14M0 6L-12 -1M0 6L11 -1" />
            </g>
          ))}
        </>
      )}
      {theme === "Winter" && (
        <>
          <Snow x={28} y={40} r={0.67} />
          <Snow x={72} y={33} r={1.22} />
          <Snow x={119} y={42} r={0.78} />
          <path
            stroke="#fafafa"
            d="M12 12v8m-4 -4h8M98 50v12m-6 -6h12M120 8v8m-4 -4h8M48 57v7m-4 -4h8"
          />
        </>
      )}
    </svg>
  );
}

export function currentTheme() {
  const saved = localStorage.getItem("board-theme");
  return choices.find((name) => name === saved) ?? "Classic";
}
export function ThemePicker({
  theme,
  choose,
}: {
  theme: Theme;
  choose: (name: Theme) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="theme-toggle"
        aria-label="Choose theme"
        onClick={() => dialog.current?.showModal()}
      >
        <Palette /> Theme
      </button>
      <dialog
        className="themes"
        aria-labelledby="theme-heading"
        ref={dialog}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <h2 id="theme-heading">Choose a theme</h2>
          <button
            className="close-theme"
            aria-label="Close themes"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
          <div className="choices">
            {choices.map((name) => (
              <button
                key={name}
                data-theme={name}
                aria-label={name}
                aria-pressed={theme === name}
                onClick={() => {
                  choose(name);
                  dialog.current?.close();
                  localStorage.setItem("board-theme", name);
                }}
              >
                <Flourish theme={name} />
                {name}
                {theme === name && <Check />}
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
