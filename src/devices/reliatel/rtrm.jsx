import {
  INK,
  MONO,
  SOLID,
  THIN,
  Txt,
  term,
} from "../shapes.jsx";

const PALE = "#f2f6f9";

/* ---------------------------------------------------------------- board */

const BOARD = { x: 6, y: 6, w: 708, h: 688 };

const MOUNT_HOLES = [
  [32, 31],
  [688, 31],
  [32, 670],
  [688, 670],
];

/* the seven relay cans across the upper half: outline only */
const RELAYS = [
  [51, 61],
  [120, 59],
  [186, 62],
  [255, 60],
  [321, 61],
  [390, 61],
  [459, 57],
];
const RELAY_Y = 82;
const RELAY_H = 99;

/* the two large electrolytic cans on the left of the board */
const CANS = [
  [83, 292, 68],
  [85, 399, 35],
];

/* ----------------------------------------------------- top edge headers */

const TOP_SHELL_Y = 41;
const TOP_SHELL_H = 40;
const TOP_PIN_CY = 54.5;

const TOP_CONNS = [
  { id: "tc1", nm: "Top connector 1", x: 61, w: 200, n: 10, p0: 70.5, pitch: 20.1 },
  { id: "tc2", nm: "Top connector 2", x: 280, w: 162, n: 8, p0: 289, pitch: 20.2 },
  { id: "tc3", nm: "Top connector 3", x: 463, w: 81, n: 4, p0: 473, pitch: 20.3 },
  { id: "tc4", nm: "Top connector 4", x: 559, w: 101, n: 5, p0: 570, pitch: 19.8 },
];

/* --------------------------------------------------- right edge headers */

const R_SHELL_X = 639;
const R_SHELL_W = 40;
const R_PIN_CX = 663;

const RIGHT_CONNS = [
  { id: "rc1", nm: "Right connector 1", y: 81, h: 79, n: 4, p0: 92, pitch: 19.4 },
  { id: "rc2", nm: "Right connector 2", y: 179, h: 99, n: 5, p0: 190, pitch: 19.5 },
  { id: "rc3", nm: "Right connector 3", y: 290, h: 275, n: 14, p0: 300, pitch: 19.54 },
  { id: "rc4", nm: "Right connector 4", y: 576, h: 41, n: 2, p0: 587, pitch: 19.8 },
];

/* ------------------------------------------- bottom field wiring strips */

const STRIP_PITCH = 25.93;
const STRIP_TOP = 606;
const STRIP_H = 46;
const SCREW_CY = 633;
const SCREW_R = 11;
const STRIP_LABEL_Y = 599;

const NUMBERED = Array.from({ length: 13 }, (_, i) => [`t${i + 1}`, String(i + 1)]);
const NAMED = [
  ["r", "R"],
  ["y1", "Y1"],
  ["w1-d", "W1/D"],
  ["g", "G"],
  ["w2", "W2"],
  ["y2", "Y2"],
  ["x2", "X2"],
  ["t", "T"],
  ["com", "COM"],
];

const numX = (i) => 69.5 + i * STRIP_PITCH;
const namedX = (i) => 416.7 + i * STRIP_PITCH;

const topPinX = (c, i) => c.p0 + i * c.pitch;
const rightPinY = (c, i) => c.p0 + i * c.pitch;

/* --------------------------------------------------------------- pieces */

const PinSquare = ({ x, y }) => (
  <rect {...THIN} fill="#ffffff" x={x - 4} y={y - 4.5} width={8} height={9} />
);

const Screw = ({ x }) => (
  <g>
    <circle {...THIN} fill="#ffffff" cx={x} cy={SCREW_CY} r={SCREW_R} />
    <path
      {...THIN}
      d={`M${x - SCREW_R} ${SCREW_CY} h${SCREW_R * 2} M${x} ${SCREW_CY - SCREW_R} v${SCREW_R * 2}`}
    />
  </g>
);

const SideText = ({ x, y, size, children }) => (
  <g transform={`rotate(-90 ${x} ${y})`}>
    <text
      x={x}
      y={y + size * 0.34}
      textAnchor="middle"
      fontFamily={MONO}
      fontSize={size}
      fontWeight={600}
      fill={INK}
    >
      {children}
    </text>
  </g>
);

/* --------------------------------------------------------------- device */

const device = {
  type: "reliatel-rtrm",
  name: "ReliaTel Refrigeration Module (RTRM)",
  category: "ReliaTel Boards",
  w: 720,
  h: 700,
  defaultLabel: "RTRM",
  labelPos: "below",
  ownTerminalLabels: true,
  terminals: [
    ...TOP_CONNS.flatMap((c) =>
      Array.from({ length: c.n }, (_, i) =>
        term(`${c.id}-${i + 1}`, String(i + 1), topPinX(c, i), TOP_PIN_CY, `${c.nm} pin ${i + 1}`, "up"),
      ),
    ),
    ...RIGHT_CONNS.flatMap((c) =>
      Array.from({ length: c.n }, (_, i) =>
        term(`${c.id}-${i + 1}`, String(i + 1), R_PIN_CX, rightPinY(c, i), `${c.nm} pin ${i + 1}`, "right"),
      ),
    ),
    ...NUMBERED.map(([id, label], i) =>
      term(id, label, numX(i), SCREW_CY, `Numbered strip screw ${label}`, "down"),
    ),
    ...NAMED.map(([id, label], i) =>
      term(id, label, namedX(i), SCREW_CY, `Thermostat strip screw ${label}`, "down"),
    ),
  ],
  draw: () => (
    <g>
      {/* board outline */}
      <rect {...SOLID} x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={6} />

      {/* corner mounting holes */}
      {MOUNT_HOLES.map(([x, y]) => (
        <g key={`m${x}-${y}`}>
          <circle {...THIN} cx={x} cy={y} r={12} />
          <circle {...THIN} cx={x} cy={y} r={7} />
        </g>
      ))}

      {/* printed label areas */}
      <rect {...THIN} fill={PALE} x={84} y={11} width={197} height={16} />
      <Txt x={182.5} y={23} size={10}>
        VENDOR PART NUMBER - AREA A
      </Txt>
      <rect {...THIN} fill={PALE} x={14} y={81} width={25} height={150} />
      <SideText x={26.5} y={156} size={10}>
        BAR CODE LABEL - AREA B
      </SideText>
      <rect {...THIN} fill={PALE} x={14} y={406} width={25} height={202} />
      <SideText x={26.5} y={507} size={10}>
        BOARD BUILD NUMBER - AREA C
      </SideText>

      {/* relays */}
      {RELAYS.map(([x, w]) => (
        <rect {...THIN} fill="#ffffff" key={`rl${x}`} x={x} y={RELAY_Y} width={w} height={RELAY_H} />
      ))}

      {/* large electrolytic cans */}
      {CANS.map(([cx, cy, r]) => (
        <g key={`c${cx}-${cy}`}>
          <circle {...THIN} fill="#ffffff" cx={cx} cy={cy} r={r} />
          <circle {...THIN} cx={cx} cy={cy} r={r - 5} />
        </g>
      ))}

      {/* top edge connectors */}
      {TOP_CONNS.map((c) => (
        <g key={c.id}>
          <rect {...SOLID} x={c.x} y={TOP_SHELL_Y} width={c.w} height={TOP_SHELL_H} />
          {Array.from({ length: c.n }, (_, i) => (
            <PinSquare key={`${c.id}p${i}`} x={topPinX(c, i)} y={TOP_PIN_CY} />
          ))}
          <Txt x={c.x - 7} y={TOP_PIN_CY + 3.5} size={9}>
            1
          </Txt>
        </g>
      ))}

      {/* right edge connectors */}
      {RIGHT_CONNS.map((c) => (
        <g key={c.id}>
          <rect {...SOLID} x={R_SHELL_X} y={c.y} width={R_SHELL_W} height={c.h} />
          {Array.from({ length: c.n }, (_, i) => (
            <PinSquare key={`${c.id}p${i}`} x={R_PIN_CX} y={rightPinY(c, i)} />
          ))}
          <Txt x={691} y={c.y + 14} size={9}>
            1
          </Txt>
        </g>
      ))}

      {/* bottom terminal strips */}
      <rect {...SOLID} x={55} y={STRIP_TOP} width={339} height={STRIP_H} />
      <rect {...SOLID} x={404} y={STRIP_TOP} width={234} height={STRIP_H} />
      {NUMBERED.map(([id, label], i) => (
        <g key={id}>
          <Txt x={numX(i)} y={STRIP_LABEL_Y} size={9}>
            {label}
          </Txt>
          <Screw x={numX(i)} />
        </g>
      ))}
      {NAMED.map(([id, label], i) => (
        <g key={id}>
          <Txt x={namedX(i)} y={STRIP_LABEL_Y} size={9}>
            {label}
          </Txt>
          <Screw x={namedX(i)} />
        </g>
      ))}
    </g>
  ),
};

export const reliatelRtrm = device;
