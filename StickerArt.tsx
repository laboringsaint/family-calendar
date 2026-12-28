import { Angel, Gia, Isaac, Portrait } from "./FamilyHeads";
import { memo } from "react";
const cream = "#fff3d9",
  pink = "#ff94b6",
  red = "#ff8276",
  yellow = "#ffdb74",
  mint = "#83e1bf",
  blue = "#86cffa",
  purple = "#c7a6ff",
  ink = "#292935",
  orange = "#ffac62";
const rainbow = [pink, yellow, mint, blue, purple, red];
function Face({ x = 40, y = 43 }: { x?: number; y?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={ink} fill={ink}>
      <g className="blink">
        <circle cx="-10" r="1.8" />
        <circle cx="10" r="1.8" />
      </g>
      <path fill="none" d="M-4 3q4 6 8 0" />
      <path stroke="#e46680" strokeWidth="3.4" d="M-16 4h3M13 4h3" />
    </g>
  );
}
function Stars({ color = yellow }: { color?: string }) {
  return (
    <g className="twinkle" fill={color} stroke="none">
      <path d="M13 8l2 7 6 2-6 2-2 7-2-7-6-2 6-2ZM65 3l2 6 6 2-6 2-2 6-2-6-6-2ZM69 50l2 6 5 2-5 2-2 6-2-6-5-2 5-2Z" />
    </g>
  );
}
function Confetti() {
  return (
    <g className="twinkle">
      {rainbow.map((c, i) => (
        <path
          key={c}
          transform={`rotate(${i * 60 + 16} 40 40)`}
          stroke={c}
          strokeWidth="4"
          d="M37 9l5 -4"
        />
      ))}
    </g>
  );
}
function Heart({
  x = 40,
  y = 40,
  s = 1,
  color = pink,
}: {
  x?: number;
  y?: number;
  s?: number;
  color?: string;
}) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      fill={color}
      d="M0 26C-45 -3 -21 -35 0 -16C21 -35 45 -3 0 26Z"
    />
  );
}
function Emoji({ mood }: { mood: string }) {
  return (
    <>
      <circle fill={yellow} cx="40" cy="40" r="29" />
      <path d="M20 29Q24 21 31 20" />
      {mood === "love" ? (
        <g className="pulse">
          <Heart x={28} y={35} s={0.37} color="#ec5679" />
          <Heart x={52} y={35} s={0.37} color="#ec5679" />
        </g>
      ) : mood === "cool" ? (
        <g fill={ink} stroke={ink}>
          <path d="M12 29h56M16 30q3 25 21 6v-6M43 30v6q18 19 21-6Z" />
          <path stroke={cream} d="M22 36l3-3M49 36l3-3" />
        </g>
      ) : (
        <g stroke={ink} strokeWidth="3.4" className="blink">
          <path d="M24 37q4-10 9 0M47 37q4-10 9 0" />
        </g>
      )}
      <path fill={ink} stroke={ink} d="M29 47Q40 52 51 47Q40 69 29 47Z" />
      <path stroke={red} strokeWidth="4" d="M19 44h4M57 44h4" />
      <Stars color={cream} />
    </>
  );
}
function Balloon({ x, y, c }: { x: number; y: number; c: string }) {
  return (
    <g>
      <path d={`M${x} ${y + 12} Q${x - 8} 51 40 71`} />
      <ellipse cx={x} cy={y} rx="13" ry="16" fill={c} />
      <path d={`M${x - 8} ${y - 2}q1 -6 6 -8`} />
    </g>
  );
}
function Cake() {
  return (
    <>
      <path fill={orange} d="M13 64V34H67V64Z" />
      <path stroke={cream} strokeWidth="4" d="M9 66h62M14 55h52" />
      <path
        fill={pink}
        d="M12 39V31Q39 25 68 31V40Q63 50 58 40T47 40T35 40T24 40T12 39Z"
      />
      {[24, 40, 56].map((x, i) => (
        <g key={x}>
          <path stroke={rainbow[i + 2]} strokeWidth="5" d={`M${x} 26v-10`} />
          <path
            className="flicker"
            fill={yellow}
            stroke={yellow}
            d={`M${x} 12q-6 -2 0 -10q7 8 0 10Z`}
          />
        </g>
      ))}
      <Confetti />
    </>
  );
}
function Firework({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g className="pop" stroke={color}>
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          transform={`rotate(${i * 40} ${x} ${y})`}
          d={`M${x} ${y - 5}v-8m0 -5v-1`}
        />
      ))}
    </g>
  );
}
function Castle() {
  return (
    <>
      <Firework x={17} y={20} color={yellow} />
      <Firework x={62} y={19} color={pink} />
      <path fill={purple} d="M28 67V27H52V67Z" />
      <path fill={pink} d="M25 28L40 6L55 28Z" />
      {[18, 62].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <path fill={blue} d="M-8 68V44H8V68Z" />
          <path fill={pink} d="M-11 44L0 26L11 44Z" />
          <path d="M0 51v5" />
        </g>
      ))}
      <path fill={ink} d="M33 68V55a7 7 0 0 1 14 0V68Z" />
      <Heart y={36} s={0.19} color={yellow} />
      <path d="M5 69H75" />
    </>
  );
}
function Beach() {
  return (
    <>
      <circle fill={yellow} stroke={yellow} cx="56" cy="27" r="14" />
      <path
        stroke={blue}
        d="M5 60q8 -5 17 0t17 0t17 0t17 0M16 69q8 -5 17 0t17 0t17 0"
      />
      <path fill={yellow} d="M12 58Q30 39 64 58Z" />
      <path fill={orange} d="M38 51Q39 32 26 21Q48 33 46 52Z" />
      <g className="sway" fill={mint}>
        <path d="M28 23Q14 8 4 27Q14 22 27 25Q9 26 14 43Q22 29 29 26Q45 37 52 32Q46 21 33 22Q41 13 51 13Q31 3 28 21Q25 7 12 8Z" />
      </g>
      <Stars />
    </>
  );
}
function Tree() {
  return (
    <>
      <path fill={orange} d="M34 57h12v15H34Z" />
      <path
        fill="#48af87"
        d="M40 8L20 32H29L13 48H24L7 64H73L56 48H67L51 32H60Z"
      />
      <path d="M28 30Q41 40 54 32M20 46Q39 57 60 46" />
      <path
        className="twinkle"
        fill={yellow}
        d="M40 2l4 7 8 1-6 6 1 8-7-4-7 4 1-8-6-6 8-1Z"
      />
      <g fill={red}>
        <circle cx="28" cy="40" r="4" />
        <circle cx="49" cy="53" r="4" />
        <circle cx="47" cy="29" r="3" />
      </g>
    </>
  );
}
function Cup({ c = red }: { c?: string }) {
  return (
    <>
      <path stroke={c} strokeWidth="6" d="M56 33Q82 26 65 50L55 53" />
      <path fill={c} d="M12 28h48L54 61Q36 71 18 61Z" />
      <ellipse cx="36" cy="28" rx="24" ry="5" fill="#754737" />
      <Face x={36} y={45} />
      <path
        className="steam"
        d="M25 20q7 -4 0 -9M37 19q7 -6 0 -14M49 20q7 -5 0 -10"
      />
    </>
  );
}
function Gift() {
  return (
    <>
      <path fill={mint} d="M14 34H66V68H14Z" />
      <path fill={purple} d="M9 25H71V38H9Z" />
      <path fill={yellow} d="M35 25H45V68H35Z" />
      <path
        className="sway"
        fill={pink}
        d="M40 25C-9 25 26 -12 40 25C54 -12 89 25 40 25Z"
      />
      <Confetti />
    </>
  );
}
function Bunny() {
  return (
    <>
      <path
        fill={cream}
        d="M25 33C-2 -9 31 -8 36 28H44C49 -8 82 -9 55 33C89 81 -9 81 25 33Z"
      />
      <path stroke={pink} strokeWidth="6" d="M22 13l6 13M58 13l-6 13" />
      <Face y={42} />
      <path fill={purple} d="M44 65C44 38 70 38 70 65Q58 79 44 65Z" />
      <path stroke={yellow} d="M46 61l6 -4 5 5 6 -5 5 4" />
      <Stars />
    </>
  );
}
function Star() {
  return (
    <>
      <path
        fill={yellow}
        d="M40 6L51 27L74 31L57 48L61 71L40 60L18 71L23 48L6 31L29 27Z"
      />
      <Face y={39} />
      <Stars />
    </>
  );
}
function Movie() {
  return (
    <>
      <path fill={red} d="M13 32h54L59 69H21Z" />
      <path strokeWidth="6" d="M26 33l4 34M40 33v34M54 33l-4 34" />
      <g className="pulse" fill={yellow}>
        <path d="M10 33Q3 15 21 19Q19 5 36 12Q50 2 55 18Q77 14 69 33Z" />
      </g>
      <Face y={23} />
    </>
  );
}
function Pumpkin() {
  return (
    <>
      <path stroke={mint} strokeWidth="7" d="M40 23Q34 9 51 8" />
      <path fill={orange} d="M40 22C-8 1 -4 78 39 65C84 79 89 5 40 22Z" />
      <path
        className="twinkle"
        fill={yellow}
        stroke={ink}
        d="M18 39l9-10 7 11ZM46 40l7-11 9 10ZM20 47l10 3v4l6-1v-3h23Q40 70 20 47Z"
      />
      <Stars />
    </>
  );
}
function Plane() {
  return (
    <>
      <path stroke={blue} strokeDasharray="4 6" d="M5 60Q5 76 36 66" />
      <g className="fly">
        <path
          fill={blue}
          d="M15 44L32 37L11 19L21 14L49 26L65 15Q80 10 70 25L55 39L62 66L53 71L39 48L22 56L12 66L6 63L11 53L5 41Z"
        />
        <path
          stroke={cream}
          strokeWidth="4"
          d="M57 24l6 5M46 35l1 1M38 40l1 1"
        />
      </g>
      <Stars />
    </>
  );
}
function Doctor() {
  return (
    <>
      <path
        fill={mint}
        d="M25 28V16Q40 10 55 16V28H48V21H32V28ZM10 26H70V65H10Z"
      />
      <path fill={red} d="M34 31h12v9h10v11H46v9H34v-9H24V40h10Z" />
      <Stars />
    </>
  );
}
function Tooth() {
  return (
    <>
      <path
        fill="#e3f8ff"
        d="M40 18C13 2 5 27 16 43C20 73 28 79 35 56Q40 40 45 56C52 79 60 73 64 43C75 27 67 2 40 18Z"
      />
      <Face y={31} />
      <Stars />
    </>
  );
}
function NoSchool() {
  return (
    <>
      <path fill={yellow} d="M8 49V23Q8 17 14 17H56V34H70V56H8Z" />
      <path stroke={ink} fill={blue} d="M15 25h11v11H15ZM32 25h11v11H32Z" />
      <circle cx="20" cy="56" r="7" fill={ink} />
      <circle cx="56" cy="56" r="7" fill={ink} />
      <g transform="rotate(-9 43 46)">
        <rect x="22" y="37" width="53" height="27" rx="6" fill="#d15152" />
        <text
          x="48"
          y="58"
          fontFamily="Patrick Hand"
          fontSize="23"
          fill={cream}
          stroke="none"
          textAnchor="middle"
        >
          OFF
        </text>
      </g>
      <Stars />
    </>
  );
}
function DateNight() {
  return (
    <>
      <path
        fill={yellow}
        d="M46 9C16 23 34 61 66 47C41 85 -1 48 16 22Q27 7 46 9Z"
      />
      <g className="pulse">
        <Heart x={53} y={40} s={0.65} />
      </g>
      <Stars />
    </>
  );
}
function School() {
  return (
    <>
      <rect x="29" y="8" width="22" height="21" rx="9" />
      <rect x="14" y="16" width="52" height="54" rx="16" fill={purple} />
      <rect x="22" y="44" width="36" height="19" rx="6" fill={pink} />
      <path d="M23 51h34M48 51v5" />
      <Face y={30} />
      <Stars />
    </>
  );
}
function Car() {
  return (
    <>
      <path fill={red} d="M8 57V38L20 33L28 17H52L62 33L72 39V57Z" />
      <path fill={blue} d="M26 34l6-12h16l7 12Z" />
      <circle cx="22" cy="58" r="8" fill={ink} />
      <circle cx="58" cy="58" r="8" fill={ink} />
      <Face y={43} />
      <Stars />
    </>
  );
}
function Sport() {
  return (
    <>
      <circle cx="40" cy="40" r="28" fill={orange} />
      <path
        stroke={ink}
        d="M12 40H68M40 12V68M21 20Q45 41 21 60M59 20Q35 41 59 60"
      />
      <Stars />
    </>
  );
}
function Music() {
  return (
    <>
      <path stroke={mint} strokeWidth="6" d="M26 56V24L62 14V47M26 33L62 23" />
      <ellipse fill={mint} cx="17" cy="59" rx="11" ry="8" />
      <ellipse fill={pink} cx="53" cy="50" rx="11" ry="8" />
      <Stars />
    </>
  );
}
function Balloons() {
  return (
    <>
      <Balloon x={21} y={33} c={pink} />
      <Balloon x={59} y={33} c={mint} />
      <Balloon x={40} y={21} c={yellow} />
      <Confetti />
    </>
  );
}
function NewYear() {
  return (
    <>
      <Firework x={25} y={28} color={pink} />
      <Firework x={56} y={45} color={blue} />
      <path stroke={yellow} d="M17 72q16-13 8-33M60 72l-4-12" />
      <Stars />
    </>
  );
}
function Thanks() {
  return (
    <>
      <g fill={orange}>
        {[-60, -30, 0, 30, 60].map((a, i) => (
          <ellipse
            key={a}
            transform={`rotate(${a} 40 48)`}
            cx="40"
            cy="27"
            rx="10"
            ry="20"
            fill={[red, orange, yellow, orange, red][i]}
          />
        ))}
      </g>
      <circle cx="40" cy="48" r="21" fill="#c88a5b" />
      <Face y={41} />
      <path fill={yellow} d="M34 51h12l-6 6Z" />
      <path d="M32 68v5M48 68v5" />
    </>
  );
}
function Camping() {
  return (
    <>
      <path fill={mint} d="M6 64L34 17H47L75 64Z" />
      <path fill={yellow} d="M6 64L34 17L61 64Z" />
      <path fill={ink} d="M23 64L34 39L45 64Z" />
      <path d="M34 17V4L51 10L34 14" />
      <Stars />
    </>
  );
}
function Rainbow() {
  return (
    <>
      <g fill="none" strokeWidth="7">
        {[pink, orange, yellow, mint, blue].map((c, i) => (
          <path
            key={c}
            stroke={c}
            d={`M${7 + i * 6} 53a${33 - i * 6} ${33 - i * 6} 0 0 1 ${66 - i * 12} 0`}
          />
        ))}
      </g>
      <path
        fill={cream}
        d="M4 61Q-1 50 10 50Q17 36 25 51Q39 49 35 61ZM45 61Q41 50 55 51Q62 37 70 50Q81 50 76 61Z"
      />
      <Stars />
    </>
  );
}
function Pet() {
  return (
    <>
      <path
        fill={orange}
        d="M15 33L14 9L32 22H48L66 9L65 33Q87 68 40 68Q-7 68 15 33Z"
      />
      <Face y={40} />
      <path stroke={ink} d="M9 46l11 3M60 49l11-3M8 55l12-2M60 53l12 2" />
      <Stars />
    </>
  );
}
function Pizza() {
  return (
    <>
      <path fill={yellow} d="M7 17Q40 4 73 17L40 72Z" />
      <path stroke={orange} strokeWidth="9" d="M10 17Q40 5 70 17" />
      <g fill={red}>
        <circle cx="28" cy="27" r="6" />
        <circle cx="53" cy="27" r="6" />
        <circle cx="40" cy="49" r="6" />
      </g>
      <Stars />
    </>
  );
}
function Sleep() {
  return (
    <>
      <circle cx="35" cy="45" r="26" fill={purple} />
      <path stroke={ink} d="M17 42q5 7 10 0M42 42q5 7 10 0" />
      <ellipse cx="35" cy="54" rx="3" ry="4" fill={ink} stroke={ink} />
      <path
        className="steam"
        stroke={blue}
        d="M41 18h10l-10 10h10M55 5h16L55 20h16"
      />
    </>
  );
}
function Valentine() {
  return (
    <>
      <path fill={pink} d="M9 23H71V65H9Z" />
      <path d="M9 23L40 48L71 23M9 65L31 43M71 65L49 43" />
      <g className="pulse">
        <Heart y={38} s={0.51} color="#e4546c" />
      </g>
      <Stars />
    </>
  );
}
function Love() {
  return (
    <>
      <Heart />
      <Face />
      <Stars />
    </>
  );
}
function Puppy() {
  return (
    <>
      <ellipse cx="40" cy="41" rx="26" ry="25" fill="#efc08b" />
      <path
        fill="#a96b50"
        d="M24 17C-1 13 2 70 17 49L27 18ZM56 17C81 13 78 70 63 49L53 18Z"
      />
      <ellipse cx="40" cy="52" rx="14" ry="10" fill={cream} />
      <path fill={pink} stroke={ink} d="M35 54v7a5 6 0 0 0 10 0v-7Z" />
      <Face y={40} />
      <ellipse cx="40" cy="48" rx="4" ry="3" fill={ink} stroke={ink} />
      <Stars />
    </>
  );
}
function Books() {
  return (
    <>
      <path
        fill={mint}
        d="M5 20Q22 12 40 26Q58 12 75 20V62Q58 54 40 67Q22 54 5 62Z"
      />
      <path
        fill={cream}
        d="M10 15Q25 9 40 23Q55 9 70 15V54Q55 49 40 61Q25 49 10 54Z"
      />
      <path
        stroke={ink}
        d="M40 24V58M16 26l16 3M16 34l16 3M16 42l9 2M48 29l16-3M48 37l16-3M48 45l9-2"
      />
      <path fill={pink} d="M53 13l8-2v20l-4-4-4 5Z" />
      <Stars />
    </>
  );
}
function Laundry() {
  return (
    <>
      <rect x="14" y="7" width="52" height="65" rx="7" fill={blue} />
      <path d="M15 22H65M22 15h10M53 15h4" />
      <circle cx="40" cy="46" r="18" fill="#34547a" />
      <g className="sway">
        <path fill={mint} d="M25 46q6 -8 15 0t15 0a15 15 0 0 1-30 0" />
        <circle cx="41" cy="38" r="4" />
        <circle cx="32" cy="34" r="2" />
      </g>
      <Stars />
    </>
  );
}
function Games() {
  return (
    <>
      <path
        fill={purple}
        d="M23 22H57Q69 21 74 56Q72 73 53 54H27Q8 73 6 56Q11 21 23 22Z"
      />
      <path stroke={ink} strokeWidth="5" d="M16 37h15M23 30v15" />
      <circle cx="57" cy="34" r="4" fill={pink} />
      <circle cx="49" cy="42" r="4" fill={yellow} />
      <Confetti />
    </>
  );
}
function Groceries() {
  return (
    <>
      <path
        stroke={mint}
        strokeWidth="5"
        d="M24 32L13 13M26 31L24 7M26 32L35 13"
      />
      <path fill={orange} d="M38 37L53 10Q64 4 66 15L57 41Z" />
      <path d="M52 14l6 5M47 22l6 5" />
      <path fill={yellow} d="M11 29H69L62 70H18Z" />
      <path d="M30 30V24a10 10 0 0 1 20 0V30" />
      <Face y={48} />
      <Stars />
    </>
  );
}
function Swimming() {
  return (
    <>
      <circle cx="40" cy="39" r="25" fill={yellow} />
      <path
        fill={blue}
        stroke={ink}
        d="M12 34h56M18 31h17v10q-8 8-17-1ZM45 31h17v10q-8 8-17-1Z"
      />
      <path stroke={ink} d="M36 47q4 5 8 0" />
      <g className="sway" stroke={blue} strokeWidth="5">
        <path d="M6 56q9-6 17 0t17 0t17 0t17 0M10 67q8-6 15 0t15 0t15 0t15 0" />
      </g>
      <Stars />
    </>
  );
}
export const sets = {
  Favorites: {
    Happy: () => <Emoji mood="happy" />,
    "Heart eyes": () => <Emoji mood="love" />,
    Cool: () => <Emoji mood="cool" />,
    Love,
    Star,
    Rainbow,
    Sleepy: Sleep,
    Kitty: Pet,
  },
  Family: {
    Kyla: () => <Portrait name="Kyla" />,
    Isaac,
    Kaylyn: () => <Portrait name="Kaylyn" />,
    Kami: () => <Portrait name="Kami" />,
    Amelia: () => <Portrait name="Amelia" />,
    Gia,
    Angel,
  },
  "Big days": {
    Birthday: Cake,
    Balloons,
    Gift,
    "Date night": DateNight,
    "Movie night": Movie,
    "Pizza night": Pizza,
    Music,
    "Coffee date": Cup,
  },
  "Trips & plans": {
    "Disney vacation": Castle,
    Flight: Plane,
    Getaway: Beach,
    "Road trip": Car,
    Camping,
    Doctor,
    Dentist: Tooth,
    "No school": NoSchool,
  },
  Holidays: {
    Christmas: Tree,
    "New Year": NewYear,
    Valentine,
    Easter: Bunny,
    "Fourth of July": () => (
      <>
        <Firework x={24} y={25} color={red} />
        <Firework x={55} y={27} color={blue} />
        <Firework x={40} y={54} color={cream} />
      </>
    ),
    Halloween: Pumpkin,
    Thanksgiving: Thanks,
    "Hot cocoa": () => <Cup c={mint} />,
  },
  Everyday: {
    School,
    Sports: Sport,
    Swimming,
    Library: Books,
    Groceries,
    Laundry,
    "Pet care": Puppy,
    "Game night": Games,
  },
};
const art = new Map(
  Object.values(sets).flatMap((group) => Object.entries(group)),
);
export const StickerArt = memo(function StickerArt({ name }: { name: string }) {
  const Art = art.get(name);
  return Art ? (
    <svg
      className="sticker-art"
      viewBox="0 0 80 80"
      aria-hidden="true"
      fill="none"
      stroke={cream}
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Art />
    </svg>
  ) : null;
});
