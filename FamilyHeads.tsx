// Original vector portraits. The board never needs the source photographs.
const dark = "#211821",
  hair = "#30232d",
  shine = "#644454",
  gold = "#ffda72",
  cream = "#fff3d9";

function Eyes({
  lashes = true,
  puppy = false,
}: {
  lashes?: boolean;
  puppy?: boolean;
}) {
  return (
    <g className="blink">
      {[-1, 1].map((side) => (
        <g
          key={side}
          transform={`translate(${40 + side * 10} 42) scale(${side} 1)`}
        >
          <ellipse
            cy=".5"
            rx="4.4"
            ry="5.2"
            fill={puppy ? "#ae713d" : "#fff3df"}
          />
          <ellipse rx="3.7" ry="4.7" fill="#24151b" />
          <circle cx="-1" cy="-1.8" r="1.45" fill="white" />
          <circle cx="1.6" cy="1.9" r=".65" fill="#e9985b" />
          {lashes && (
            <path
              d="M-4 -2Q0 -7 5 -3l2 -2"
              fill="none"
              stroke={dark}
              strokeWidth="2"
            />
          )}
        </g>
      ))}
    </g>
  );
}

function Smile() {
  return (
    <g fill="#662837">
      <path d="M28 53q12 4 24 0c-5 14-19 14-24 0" />
      <path fill="#fff7e9" d="M30 54q10 3 20 0c-3 6-17 6-20 0" />
      <path fill="#f68386" d="M35 61q5-4 10 0-5 4-10 0" />
    </g>
  );
}

const styles = {
  Kyla: {
    skin: "#ad6042",
    outline:
      "M40 8Q51 2 58 11Q68 10 69 23Q78 27 73 38Q80 50 70 56Q73 68 61 65L51 67Q40 77 28 68Q19 72 15 63Q4 64 8 54Q0 48 7 39Q2 30 10 23Q10 14 21 14Q25 5 40 8Z",
  },
  Kaylyn: {
    skin: "#b76a46",
    outline:
      "M39 8Q56 3 66 20Q72 26 70 34Q78 41 73 50Q80 56 74 64Q77 73 64 72Q57 77 48 70L32 70Q22 77 15 71Q3 73 6 63Q0 58 7 50Q1 42 10 35Q7 25 16 17Q20 6 39 8Z",
  },
  Kami: {
    skin: "#bd6844",
    outline:
      "M16 46Q9 24 23 19Q15 10 25 9Q28 1 37 6Q45 0 51 7Q64 6 61 17Q68 23 62 27Q70 34 64 48L59 60Q41 81 21 60Z",
  },
  Amelia: {
    skin: "#b96c48",
    outline:
      "M21 17Q25 4 38 7Q51 1 58 16Q70 20 69 33Q77 37 72 45Q80 52 72 59Q75 71 63 69Q59 77 51 69Q40 76 29 69Q22 77 16 69Q4 72 8 60Q0 54 8 45Q2 37 12 31Q9 22 21 17Z",
  },
};
export function Portrait({ name }: { name: keyof typeof styles }) {
  const { skin, outline } = styles[name];
  const child = name === "Amelia",
    bun = name === "Kami";
  return (
    <>
      <path d={outline} fill={hair} strokeWidth="3.6" />
      <g stroke="none">
        {bun && (
          <path
            fill="#9a5037"
            d="M24 22Q17 12 28 10Q32 3 38 9Q46 3 51 10Q62 9 58 19L53 25Z"
          />
        )}
        <path
          fill={skin}
          d="M19 37C8 33 11 53 21 52C26 76 54 76 59 52C69 53 72 33 61 37Q60 15 40 16Q20 15 19 37"
        />
        <g
          transform={
            child
              ? "translate(-3 1) translate(40 43) scale(1.11 .96) translate(-38 -43)"
              : undefined
          }
        >
          <path fill={skin} d="M19 38Q16 59 30 65Q40 73 51 65Q64 58 61 38Z" />
          {[-1, 1].map((side) => (
            <g
              key={side}
              transform={`translate(${40 + side * 10} 42) scale(${side} 1)`}
            >
              <path
                d="M-5 -9Q1 -13 6 -9"
                fill="none"
                stroke={dark}
                strokeWidth={child ? 1.5 : 2.4}
              />
              <ellipse
                cx="3"
                cy="7"
                rx="5"
                ry="2.6"
                fill="#ff8e80"
                opacity=".53"
              />
            </g>
          ))}
          <Eyes />
          <path
            d="M37 49q3 2 6 0"
            stroke="#79382f"
            fill="none"
            strokeWidth="1.6"
          />
          <Smile />
        </g>
        {name === "Kyla" && (
          <>
            <path
              fill={hair}
              d="M15 39Q9 10 40 11Q65 8 64 39Q54 19 43 17Q35 28 15 39"
            />
            <g stroke={shine} strokeWidth="2.4" fill="none">
              <path d="M38 11Q34 21 21 23T12 36Q6 40 11 48M28 13Q24 18 17 18L12 24M41 16Q35 27 24 30M48 12Q51 19 57 19T65 29T70 41Q66 47 70 51M55 12Q58 15 62 15" />
            </g>
            {[16, 64].map((x) => (
              <ellipse
                key={x}
                cx={x}
                cy="56"
                rx="4.4"
                ry="7.4"
                stroke={gold}
                fill="none"
                strokeWidth="2.5"
              />
            ))}
          </>
        )}
        {name === "Kaylyn" && (
          <>
            <path
              fill={hair}
              d="M15 49Q13 10 39 10Q69 10 64 52Q60 33 52 29Q43 24 39 16Q35 26 27 29Q18 32 15 49"
            />
            {[-1, 1].map((side) => (
              <g
                key={side}
                transform={`translate(40 0) scale(${side} 1)`}
                stroke={shine}
                fill="none"
                strokeWidth="2.3"
              >
                <path d="M4 12C10 24 23 18 23 31S35 39 30 49S39 60 28 67M12 13Q24 15 26 26M23 45Q29 48 24 56T22 68" />
              </g>
            ))}
          </>
        )}
        {bun && (
          <>
            <path
              fill={hair}
              d="M16 38Q11 20 38 17Q64 18 65 39L54 29Q48 21 37 25Q25 22 16 38"
            />
            <path
              fill="none"
              stroke="#da8754"
              strokeWidth="2"
              d="M26 16q-4-5 4-5t2 5M40 12q6-9 9 0t6-1"
            />
            <path stroke={shine} fill="none" d="M21 27l8-7m0 4 5-5m21 6-7-6" />
            {[16, 64].map((x) => (
              <ellipse
                key={x}
                cx={x}
                cy="55"
                rx="3.3"
                ry="4.7"
                stroke={gold}
                fill="none"
                strokeWidth="2"
              />
            ))}
          </>
        )}
        {child && (
          <>
            {[-1, 1].map((side) => (
              <g key={side} transform={`translate(40 0) scale(${side} 1)`}>
                <path fill={hair} d="M0 14Q30 10 25 43Q19 25 11 26Z" />
                <path
                  d="M10 18Q24 19 25 36T28 63"
                  stroke={dark}
                  strokeWidth="9"
                  fill="none"
                />
                <path
                  d="M13 19Q25 24 25 38T28 63"
                  stroke={shine}
                  strokeDasharray="2 5"
                  strokeWidth="4"
                  fill="none"
                />
                <path
                  fill="#ea365a"
                  stroke={cream}
                  strokeWidth="1.8"
                  d="M0 16Q20 0 19 17T0 21Z"
                />
                <circle fill="white" cx="12" cy="14" r="1.7" />
                <circle fill="white" cx="15" cy="21" r="1.6" />
              </g>
            ))}
            <circle cx="40" cy="19" r="5.5" fill="#ff6682" />
          </>
        )}
      </g>
    </>
  );
}

export function Gia() {
  const skin = "#aa603d";
  return (
    <g transform="rotate(-4 40 40)">
      <path
        fill="#201821"
        strokeWidth="3.6"
        d="M13 37C10 19 21 5 39 6Q65 4 67 36Q73 42 69 48Q76 55 71 60Q75 69 66 69Q62 76 51 69Q39 79 28 69Q17 75 14 69Q4 69 9 60Q4 55 10 48Q6 42 13 37Z"
      />
      <g stroke="none">
        <path
          fill={skin}
          d="M18 38C9 33 9 51 19 51C21 60 31 71 40 71S59 60 61 51C71 51 71 33 62 38Q62 17 40 12Q18 17 18 38"
        />
        <path
          fill="#d98551"
          opacity=".4"
          d="M23 33Q25 19 40 15Q55 19 56 33Q40 25 23 33"
        />
        {[-1, 1].map((side) => (
          <g key={side} transform={`translate(40 0) scale(${side} 1)`}>
            <path fill="#45232a" d="M4 33Q12 27 18 34Q12 31 5 35Z" />
            <ellipse
              cx="13"
              cy="46"
              rx="5.5"
              ry="3"
              fill="#ec8866"
              opacity=".55"
            />
            <path
              fill="none"
              stroke="#76382b"
              strokeWidth="1.4"
              d="M11 50q4 2 3 6"
            />
            <ellipse
              cx="25"
              cy="52"
              rx="1.8"
              ry="3"
              fill="none"
              stroke={gold}
              strokeWidth="1.8"
            />
            <path
              stroke="#503947"
              fill="none"
              strokeWidth="2"
              d="M4 9Q21 10 24 29M11 10Q24 12 26 31M28 49q-3 6 0 10t-1 7M24 56q-3 4 0 10"
            />
          </g>
        ))}
        <g className="blink">
          {[-1, 1].map((side) => (
            <g key={side} transform={`translate(40 0) scale(${side} 1)`}>
              <path fill="#fff3df" d="M4 41Q9 34 16 39Q11 45 4 41" />
              <circle cx="10" cy="40" r="3.25" fill="#30191d" />
              <circle cx="9" cy="38.8" r="1.15" fill="white" />
              <path fill={dark} d="M4 41Q7 35 14 38L17 37L15 40Q10 37 4 41" />
            </g>
          ))}
        </g>
        <path
          fill="#713429"
          d="M35 47Q36 46 38 47Q40 48 42 47Q44 46 45 47Q40 51 35 47"
        />
        <path fill="#e79a68" d="M38 45Q40 42 42 45Z" />
        <path fill="#59202a" d="M26 52Q39 55 54 51C51 65 30 66 26 52" />
        <path fill="#fff5dd" d="M29 53Q40 55 51 52Q50 59 40 59Q31 59 29 53" />
        <path fill="#e37676" d="M28 56Q40 65 52 55Q40 70 28 56" />
        {[-1, 1].map((side) => (
          <g
            key={side}
            transform={`translate(40 0) scale(${side} 1)`}
            fill="none"
          >
            <path
              stroke={dark}
              strokeWidth="3.6"
              d="M6 10Q19 14 20 33T19 50Q16 54 20 57T19 63"
            />
            <path
              stroke="#674853"
              strokeWidth="2"
              strokeDasharray="1 3.5"
              d="M6 10Q19 14 20 33T19 50Q16 54 20 57"
            />
            <path stroke={dark} strokeWidth="1.5" d="M19 62q-3 2 0 4t-2 3" />
          </g>
        ))}
      </g>
    </g>
  );
}

export function Isaac() {
  return (
    <>
      <path
        fill="#99543c"
        strokeWidth="3.6"
        d="M13 39Q5 5 38 6Q70 3 68 38Q78 42 66 52Q65 75 40 74Q14 76 14 51Q3 41 13 39Z"
      />
      <g stroke="none">
        <path
          fill="#75c7ff"
          d="M12 37Q7 8 39 7Q65 4 68 33L60 25L51 15Q39 6 25 25L18 32Z"
        />
        <path stroke="#c2ebff" strokeWidth="2" d="M15 27Q20 12 34 11" />
        <path d="M24 23L58 20" stroke={dark} strokeWidth="6" />
        <path d="M40 22L62 19" stroke="#669ee1" strokeWidth="7" />
        <path d="M41 20L61 18" stroke="#a1ddff" strokeWidth="2" />
        <path
          fill={dark}
          d="M14 39Q19 57 29 50Q40 43 51 50Q62 56 66 38Q71 75 40 74Q9 74 14 39Z"
        />
        <path
          stroke="#38232a"
          strokeWidth="3.5"
          d="M23 32q5-3 11-1m12 0q6-2 11 1"
        />
        <g transform="translate(0 -3)">
          <Eyes lashes={false} />
        </g>
        <path stroke="#6e362d" d="M36 46q4 2 8 0" />
        <Smile />
        <path
          stroke="#54424a"
          strokeWidth="2"
          d="M20 56l3 5m2-3 2 5m27-1 3-5m2 4 2-5M36 68l3 2"
        />
      </g>
    </>
  );
}

export function Angel() {
  return (
    <>
      <path
        strokeWidth="3.6"
        fill="#282935"
        d="M20 18Q39 4 60 18Q69 17 77 35L71 54Q67 63 60 54Q56 69 40 69Q24 69 20 54Q13 63 9 54L3 35Q11 17 20 18Z"
      />
      <g stroke="none">
        <path
          fill="#171923"
          d="M20 18Q23 48 15 56L10 52L5 35Q10 23 20 18M60 18Q56 47 65 56L70 52L75 35Q68 21 60 18"
        />
        <path
          stroke="#515568"
          d="M10 35Q12 28 16 26M64 26L70 35M28 21Q36 16 43 17"
        />
        <g transform="translate(0 -5)">
          <Eyes puppy lashes={false} />
        </g>
        <path stroke="#777886" d="M24 29l6-2m20 0 6 2" />
        <path
          fill="#ff8c9b"
          stroke={cream}
          strokeWidth="2"
          d="M32 54H48V65C48 77 32 77 32 65Z"
        />
        <path stroke="#cd546c" strokeWidth="1.6" d="M40 58v8" />
        <path fill="#484959" d="M40 42C19 38 20 69 40 57C60 69 61 38 40 42" />
        <path fill="#101119" d="M31 46C31 41 49 41 49 46Q40 60 31 46" />
        <path stroke="#989dab" strokeWidth="2" d="M35 46l4-1" />
        <path
          stroke="#161620"
          fill="none"
          strokeWidth="2"
          d="M40 52v4q-5 6-12 1M40 56q5 6 12 1"
        />
      </g>
    </>
  );
}
