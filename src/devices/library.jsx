// The device library: every part you can place on the canvas.
//
// Each device is drawn in its own coordinate box (0,0 to w,h). Fields:
//   type              stable id saved in diagrams (never rename one that has shipped)
//   name, category    shown in the palette
//   defaultLabel      label given to a newly placed device
//   labelPos          "below" (under the device) or "inside" (centered on it)
//   labelX, labelDy, labelSize   tweak where/how big an "inside" label sits
//   ownTerminalLabels the drawing already prints terminal names, so the
//                     canvas does not add its own small labels
//   defaultTerminalDir which way wires leave terminals that have no dir
//   obstacle: false   wires may route straight over it (labels, arrows)
//   wiresPassThrough  wires may cross it at their ends (duct sections)
//   paletteText       extra text drawn in the palette preview
//   terminals         wiring points, see term() in shapes.jsx
//   draw()            returns the SVG drawing

import { INK, LINE, SOLID, THIN, Txt, term } from "./shapes.jsx";
import { reliatelVav } from "./reliatel/vav.jsx";
import { reliatelRtom } from "./reliatel/rtom.jsx";
import { reliatelRtrm } from "./reliatel/rtrm.jsx";

export const CATEGORIES = [
  "All",
  "Pelican",
  "ReliaTel Boards",
  "Air & Duct",
  "Electrical",
  "Controls",
  "Sensors",
  "Valves",
  "Labels",
];

const Z824_BOTTOM = [
  ["y", "Y"],
  ["w", "W"],
  ["g", "G"],
  ["w2", "W2"],
  ["y2", "Y2"],
  ["g2", "G2"],
  ["w3", "W3"],
  ["y3", "Y3"],
  ["c", "C"],
  ["r", "R"],
  ["d", "D"],
  ["s1", "S1"],
  ["s2", "S2"],
  ["c2", "C"],
  ["a1", "A1"],
  ["c3", "C"],
  ["a2", "A2"],
  ["a3", "A3"],
  ["a4", "A4"],
];

const Z824_SENSORS = [
  ["t1a", "T1"],
  ["t1b", "T1"],
  ["t2a", "T2"],
  ["t2b", "T2"],
  ["t3a", "T3"],
  ["t3b", "T3"],
];

const z824BottomX = (t) => 30 + t * 24;

const z824SensorY = (t) => 40 + t * 26;

const TC_LEFT = [
  ["r", "R"],
  ["d", "D"],
  ["c", "C"],
];

const TC_RIGHT = [
  ["dh", "Dh"],
  ["hu", "Hu"],
  ["y2", "Y2"],
  ["w2", "W2"],
  ["g", "G"],
  ["w", "W"],
  ["y", "Y"],
];

const tcLeftY = (t) => 132 + t * 24;

const tcRightY = (t) => 78 + t * 22;

function pelicanTC(model, subtitle, variant, hasHumidity) {
  let rightTerms = hasHumidity ? TC_RIGHT : TC_RIGHT.slice(2),
    rightOffset = hasHumidity ? 0 : 2;
  return {
    type: `pelican-${model.toLowerCase()}`,
    name: `${model} Thermostat (${variant})`,
    category: "Pelican",
    w: 288,
    h: 272,
    defaultLabel: `${model} Thermostat (${variant})`,
    labelPos: "below",
    ownTerminalLabels: true,
    terminals: [
      ...TC_LEFT.map(([u, c], r) => term(u, c, 64, tcLeftY(r), undefined, "left")),
      ...rightTerms.map(([u, c], r) => term(u, c, 224, tcRightY(r + rightOffset), undefined, "right")),
    ],
    draw: () => (
      <g>
        <path {...SOLID} d="M188 36 L214 6 Q222 0 232 4 L244 12 L242 36 Z" />
        <rect {...SOLID} x={10} y={18} width={268} height={246} rx={14} />
        <circle {...THIN} cx={224} cy={12} r={5} />
        <rect
          x={98}
          y={58}
          width={92}
          height={158}
          rx={12}
          fill="#f2f6f9"
          stroke={INK}
          strokeWidth={1.2}
        />
        <Txt x={52} y={48} size={19}>
          {model}
        </Txt>
        <Txt x={52} y={64} size={8.5}>
          {subtitle}
        </Txt>
        <ellipse {...THIN} cx={144} cy={40} rx={8} ry={13} />
        <ellipse {...THIN} cx={144} cy={238} rx={16} ry={10} />
        <circle {...THIN} cx={36} cy={216} r={11} />
        <circle {...THIN} cx={36} cy={242} r={11} />
        <rect {...SOLID} strokeWidth={1.4} x={50} y={118} width={28} height={76} rx={4} />
        {TC_LEFT.map(([u, c], r) => (
          <g key={u}>
            <circle {...THIN} cx={64} cy={tcLeftY(r)} r={7.5} />
            <Txt x={34} y={tcLeftY(r) - 3} size={15}>
              {c}
            </Txt>
          </g>
        ))}
        <rect
          {...SOLID}
          strokeWidth={1.4}
          x={210}
          y={tcRightY(rightOffset) - 14}
          width={28}
          height={rightTerms.length * 22 + 6}
          rx={4}
        />
        {rightTerms.map(([u, c], r) => (
          <g key={u}>
            <circle {...THIN} cx={224} cy={tcRightY(r + rightOffset)} r={7.5} />
            <Txt x={250} y={tcRightY(r + rightOffset) - 3} size={15}>
              {c}
            </Txt>
          </g>
        ))}
        <path {...THIN} d={`M264 ${tcRightY(2) - 10} H272 V${tcRightY(6) + 10} H264`} strokeDasharray="4 3" />
        <rect {...SOLID} strokeWidth={1.4} x={198} y={228} width={54} height={20} rx={3} />
        {[210, 225, 240].map((u) => (
          <g key={u}>
            <circle {...THIN} cx={u} cy={238} r={6} />
            <path {...THIN} d={`M${u} 248 V254`} />
            <rect {...THIN} x={u - 3} y={254} width={6} height={6} />
          </g>
        ))}
      </g>
    ),
  };
}

const PEARL_LEFT_TOP = [
  ["a1", "A1"],
  ["a2", "A2"],
  ["c-left", "C", "C (left strip)"],
  ["e", "E"],
  ["s1", "S1"],
  ["s2", "S2"],
];

const PEARL_LEFT_BOTTOM = [
  ["t1a", "T1", "T1 (upper)"],
  ["t1b", "T1", "T1 (lower)"],
  ["t2a", "T2", "T2 (upper)"],
  ["t2b", "T2", "T2 (lower)"],
  ["t3a", "T3", "T3 (upper)"],
  ["t3b", "T3", "T3 (lower)"],
];

const PEARL_RIGHT_TOP = [
  ["d-upper", "D", "D (upper right)"],
  ["c-upper", "C", "C (upper right)"],
  ["r-upper", "R", "R (upper right)"],
];

const PEARL_MIDDLE = [
  ["d-middle", "D", "D (middle)"],
  ["c-middle", "C", "C (middle)"],
  ["r-middle", "R", "R (middle)"],
];

const PEARL_RIGHT_BOTTOM = [
  ["y", "Y"],
  ["w", "W"],
  ["g", "G"],
  ["w2", "W2"],
  ["y2", "Y2"],
];

const pearlTopY = (t) => 120 + t * 24;

const pearlLeftBottomY = (t) => 324 + t * 24;

const pearlRightBottomY = (t) => 272 + t * 24;

const pearlMiddleX = (t) => 228 + t * 24;

const TWM_TOP = [
  ["d", "D"],
  ["c", "C"],
  ["r", "R"],
];

const TWM_RIGHT = [
  ["y", "Y"],
  ["w", "W"],
  ["g", "G"],
  ["w2", "W2"],
  ["y2", "Y2"],
];

const twmTopX = (t) => 42 + t * 38;

const twmRightY = (t) => 112 + t * 28;

export const DEVICES = [
  {
    type: "supply-fan",
    name: "Supply Fan",
    category: "Air & Duct",
    w: 116,
    h: 92,
    defaultLabel: "Supply Fan",
    labelPos: "below",
    terminals: [term("l1", "L1", 30, 92), term("l2", "L2", 50, 92), term("spd", "SPD", 70, 92)],
    draw: () => (
      <g>
        <path {...SOLID} d="M48 8 a36 36 0 1 0 30 52 L112 60 L112 30 L76 30 a36 36 0 0 0 -28 -22 Z" />
        <circle {...LINE} cx={48} cy={44} r={24} />
        <path {...THIN} d="M48 44 q14 -4 18 -16 M48 44 q4 14 -6 22 M48 44 q-16 -8 -22 2" />
        <circle {...SOLID} cx={48} cy={44} r={5} />
        <path {...LINE} d="M86 45 h16 M96 39 l7 6 -7 6" />
        <path {...THIN} d="M30 80 v12 M50 80 v12 M70 74 v18" />
      </g>
    ),
  },
  {
    type: "exhaust-fan",
    name: "Exhaust Fan",
    category: "Air & Duct",
    w: 92,
    h: 92,
    defaultLabel: "Exhaust Fan",
    labelPos: "below",
    terminals: [term("l", "L", 34, 92), term("n", "N", 58, 92)],
    draw: () => (
      <g>
        <circle {...SOLID} cx={46} cy={42} r={38} />
        <path
          {...SOLID}
          d="M46 42 q-4 -26 12 -30 q10 14 -12 30 M46 42 q26 -4 30 12 q-14 10 -30 -12 M46 42 q4 26 -12 30 q-10 -14 12 -30 M46 42 q-26 4 -30 -12 q14 -10 30 12 Z"
        />
        <circle {...SOLID} cx={46} cy={42} r={6} />
        <path {...THIN} d="M34 79 v13 M58 79 v13" />
      </g>
    ),
  },
  {
    type: "vav-box",
    name: "VAV Box",
    category: "Air & Duct",
    w: 116,
    h: 88,
    defaultLabel: "VAV",
    labelPos: "inside",
    labelDy: 5,
    terminals: [term("pwr", "24V", 78, 0), term("com", "COM", 94, 0), term("sig", "SIG", 110, 0)],
    draw: () => (
      <g>
        <path {...SOLID} d="M4 26 h26 l14 12 v34 H4 Z" />
        <rect {...SOLID} x={44} y={26} width={68} height={46} />
        <path {...THIN} d="M52 62 L104 34" />
        <circle {...SOLID} cx={78} cy={48} r={4} />
        <rect {...SOLID} x={70} y={8} width={42} height={18} />
        <path {...THIN} d="M78 8 V0 M94 8 V0 M110 8 V0" />
        <path {...LINE} d="M78 72 v16" />
      </g>
    ),
  },
  {
    type: "damper",
    name: "Damper + Actuator",
    category: "Air & Duct",
    w: 104,
    h: 76,
    defaultLabel: "Damper",
    labelPos: "below",
    terminals: [term("open", "OPEN", 104, 18), term("close", "CLOSE", 104, 38), term("com", "COM", 104, 58)],
    draw: () => (
      <g>
        <rect {...SOLID} x={4} y={8} width={62} height={60} />
        <path {...THIN} d="M10 22 L60 12 M10 42 L60 32 M10 62 L60 52" />
        <rect {...SOLID} x={66} y={18} width={26} height={40} />
        <circle {...LINE} cx={79} cy={38} r={8} />
        <path {...THIN} d="M92 18 h12 M92 38 h12 M92 58 h12" />
      </g>
    ),
  },
  {
    type: "filter",
    name: "Filter",
    category: "Air & Duct",
    w: 64,
    h: 92,
    defaultLabel: "Filter",
    labelPos: "below",
    terminals: [],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={6} width={48} height={80} />
        <path
          {...THIN}
          d="M14 12 l10 12 -10 12 10 12 -10 12 10 12 -10 8 M32 12 l10 12 -10 12 10 12 -10 12 10 12 -10 8 M50 12 l-8 12 8 12 -8 12 8 12 -8 12 8 8"
        />
      </g>
    ),
  },
  {
    type: "cooling-coil",
    name: "Cooling Coil",
    category: "Air & Duct",
    w: 84,
    h: 92,
    defaultLabel: "DX Coil",
    labelPos: "below",
    terminals: [term("txv", "TXV", 24, 92), term("suc", "SUC", 60, 92)],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={6} width={68} height={68} />
        <path {...THIN} d="M14 68 L70 12 M14 52 L54 12 M30 68 L70 28" />
        <path {...LINE} d="M24 74 v18 M60 74 v18" />
        <Txt x={42} y={46} size={12}>
          DX
        </Txt>
      </g>
    ),
  },
  {
    type: "heating-coil",
    name: "Heating Coil",
    category: "Air & Duct",
    w: 84,
    h: 92,
    defaultLabel: "Heating Coil",
    labelPos: "below",
    terminals: [term("in", "IN", 24, 92), term("out", "OUT", 60, 92)],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={6} width={68} height={68} />
        <path
          {...THIN}
          d="M16 22 q6 -8 13 0 q6 8 13 0 q6 -8 13 0 q6 8 13 0 M16 40 q6 -8 13 0 q6 8 13 0 q6 -8 13 0 q6 8 13 0 M16 58 q6 -8 13 0 q6 8 13 0 q6 -8 13 0 q6 8 13 0"
        />
        <path {...LINE} d="M24 74 v18 M60 74 v18" />
      </g>
    ),
  },
  {
    type: "duct",
    name: "Duct Section",
    category: "Air & Duct",
    w: 150,
    h: 58,
    defaultLabel: "",
    labelPos: "inside",
    labelDy: 5,
    wiresPassThrough: true,
    terminals: [],
    draw: () => (
      <g>
        <path {...LINE} d="M2 8 h146 M2 50 h146" />
        <path {...THIN} d="M60 29 h26 M78 22 l9 7 -9 7" />
      </g>
    ),
  },
  {
    type: "pump",
    name: "Pump",
    category: "Air & Duct",
    w: 100,
    h: 84,
    defaultLabel: "Pump",
    labelPos: "below",
    terminals: [term("l", "L", 26, 84), term("n", "N", 46, 84)],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={22} width={34} height={40} />
        <path {...THIN} d="M14 30 v24 M22 30 v24 M30 30 v24" />
        <circle {...SOLID} cx={68} cy={42} r={26} />
        <path {...SOLID} d="M68 42 L52 58 a26 26 0 0 0 32 0 Z" />
        <path {...LINE} d="M68 16 V4 M94 42 h6" />
        <path {...THIN} d="M26 62 v22 M46 62 v22" />
      </g>
    ),
  },
  {
    type: "compressor",
    name: "Compressor",
    category: "Air & Duct",
    w: 84,
    h: 92,
    defaultLabel: "Compressor",
    labelPos: "below",
    terminals: [term("t1", "T1", 24, 92), term("t2", "T2", 42, 92), term("c", "C", 60, 92)],
    draw: () => (
      <g>
        <path {...SOLID} d="M14 78 V38 a28 28 0 0 1 56 0 V78 Z" />
        <path {...THIN} d="M14 60 h56" />
        <Txt x={42} y={50} size={13}>
          M
        </Txt>
        <path {...THIN} d="M24 78 v14 M42 78 v14 M60 78 v14" />
      </g>
    ),
  },
  {
    type: "relay",
    name: "Relay",
    category: "Electrical",
    w: 148,
    h: 124,
    defaultLabel: "Relay",
    labelPos: "below",
    ownTerminalLabels: true,
    terminals: [
      term("24v", "24V", 6, 48, "24V (coil)"),
      term("coil-c", "C", 6, 98, "C (coil)"),
      term("nc", "NC", 142, 44),
      term("contact-c", "C", 142, 71, "C (contact)"),
      term("no", "NO", 142, 98),
    ],
    draw: () => (
      <g>
        <Txt x={74} y={16} size={17}>
          RLY
        </Txt>
        <rect {...SOLID} x={6} y={24} width={136} height={94} />
        <path {...LINE} d="M6 48 H52 M52 98 H6" />
        <path
          {...LINE}
          d="M52 48 a6.25 6.25 0 0 1 0 12.5 a6.25 6.25 0 0 1 0 12.5 a6.25 6.25 0 0 1 0 12.5 a6.25 6.25 0 0 1 0 12.5"
        />
        <Txt x={27} y={41} size={13}>
          24V
        </Txt>
        <Txt x={27} y={91} size={13}>
          C
        </Txt>
        <path {...LINE} d="M142 44 H104 V52 M142 98 H104 V90 M142 71 H110" />
        <path {...LINE} d="M90 52 H118 M90 90 H118" />
        <path {...LINE} d="M110 71 L98 52" />
        <circle {...SOLID} cx={110} cy={71} r={3.5} />
        <Txt x={124} y={38} size={13}>
          NC
        </Txt>
        <Txt x={124} y={65} size={13}>
          C
        </Txt>
        <Txt x={124} y={92} size={13}>
          NO
        </Txt>
      </g>
    ),
  },
  {
    type: "contactor",
    name: "Contactor",
    category: "Electrical",
    w: 104,
    h: 108,
    defaultLabel: "Contactor",
    labelPos: "below",
    terminals: [
      term("l1", "L1", 26, 0),
      term("l2", "L2", 52, 0),
      term("l3", "L3", 78, 0),
      term("t1", "T1", 26, 108),
      term("t2", "T2", 52, 108),
      term("t3", "T3", 78, 108),
      term("a1", "A1", 0, 88),
      term("a2", "A2", 104, 88),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={10} y={14} width={84} height={80} />
        <path {...THIN} d="M26 14 v18 M52 14 v18 M78 14 v18 M26 94 V76 M52 94 V76 M78 94 V76" />
        <path {...LINE} d="M26 44 L26 64 M52 44 L52 64 M78 44 L78 64" />
        <path {...THIN} d="M18 44 h16 M44 44 h16 M70 44 h16 M18 64 h16 M44 64 h16 M70 64 h16" />
        <path {...THIN} d="M10 88 h18 M76 88 h18" />
        <rect {...SOLID} x={34} y={80} width={36} height={14} />
      </g>
    ),
  },
  {
    type: "transformer",
    name: "Transformer 24V",
    category: "Electrical",
    w: 96,
    h: 96,
    defaultLabel: "24V XFMR",
    labelPos: "below",
    terminals: [
      term("h1", "120V", 28, 0),
      term("h2", "N", 68, 0),
      term("r", "R", 28, 96),
      term("c", "C", 68, 96),
    ],
    draw: () => (
      <g>
        <path {...THIN} d="M28 0 v16 M68 0 v16 M28 96 V80 M68 96 V80" />
        <path {...LINE} d="M28 16 v10 a10 10 0 0 1 20 0 a10 10 0 0 1 20 0 v-10" />
        <path {...LINE} d="M28 80 v-10 a10 10 0 0 1 20 0 a10 10 0 0 1 20 0 v10" />
        <path {...THIN} d="M24 42 h48 M24 54 h48" />
      </g>
    ),
  },
  {
    type: "breaker",
    name: "Breaker",
    category: "Electrical",
    w: 62,
    h: 96,
    defaultLabel: "Breaker",
    labelPos: "below",
    terminals: [term("in", "IN", 31, 0), term("out", "OUT", 31, 96)],
    draw: () => (
      <g>
        <rect {...SOLID} x={10} y={14} width={42} height={68} />
        <path {...THIN} d="M31 14 V0 M31 82 v14" />
        <path {...LINE} d="M31 30 L44 52" />
        <circle {...SOLID} cx={31} cy={30} r={3.5} />
        <circle {...SOLID} cx={31} cy={66} r={3.5} />
        <path {...THIN} d="M31 66 v-8" />
      </g>
    ),
  },
  {
    type: "fuse",
    name: "Fuse",
    category: "Electrical",
    w: 92,
    h: 44,
    defaultLabel: "Fuse",
    labelPos: "below",
    terminals: [term("a", "A", 0, 22), term("b", "B", 92, 22)],
    draw: () => (
      <g>
        <path {...LINE} d="M0 22 h22 M70 22 h22" />
        <rect {...SOLID} x={22} y={10} width={48} height={24} />
        <path {...THIN} d="M22 22 q12 -10 24 0 q12 10 24 0" />
      </g>
    ),
  },
  {
    type: "disconnect",
    name: "Disconnect",
    category: "Electrical",
    w: 76,
    h: 100,
    defaultLabel: "Disconnect",
    labelPos: "below",
    terminals: [
      term("l1", "L1", 24, 0),
      term("l2", "L2", 52, 0),
      term("t1", "T1", 24, 100),
      term("t2", "T2", 52, 100),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={14} width={60} height={72} />
        <path {...THIN} d="M24 14 V0 M52 14 V0 M24 86 v14 M52 86 v14" />
        <path {...LINE} d="M24 32 L24 56 M52 32 L52 56" />
        <path {...THIN} d="M16 32 h16 M44 32 h16 M16 56 h16 M44 56 h16" />
        <rect {...SOLID} x={62} y={38} width={10} height={24} />
      </g>
    ),
  },
  {
    type: "terminal-block",
    name: "Terminal Block",
    category: "Electrical",
    w: 118,
    h: 56,
    defaultLabel: "Terminals",
    labelPos: "below",
    terminals: [
      term("1", "1", 20, 0),
      term("2", "2", 46, 0),
      term("3", "3", 72, 0),
      term("4", "4", 98, 0),
      term("1b", "1", 20, 56),
      term("2b", "2", 46, 56),
      term("3b", "3", 72, 56),
      term("4b", "4", 98, 56),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={6} y={12} width={106} height={32} />
        <path {...THIN} d="M33 12 v32 M59 12 v32 M85 12 v32" />
        {[20, 46, 72, 98].map((t) => (
          <g key={t}>
            <circle {...LINE} cx={t} cy={28} r={6} />
            <path {...THIN} d={`M${t} 12 V0 M${t} 44 v12`} />
          </g>
        ))}
      </g>
    ),
  },
  {
    type: "power",
    name: "120V Power",
    category: "Electrical",
    w: 84,
    h: 84,
    defaultLabel: "120V",
    labelPos: "below",
    terminals: [term("l", "L", 22, 84), term("n", "N", 42, 84), term("g", "G", 62, 84)],
    draw: () => (
      <g>
        <circle {...SOLID} cx={42} cy={34} r={28} />
        <path {...LINE} d="M24 34 q9 -16 18 0 q9 16 18 0" />
        <path {...THIN} d="M22 58 v26 M42 62 v22 M62 58 v26" />
      </g>
    ),
  },
  {
    type: "ground",
    name: "Ground",
    category: "Electrical",
    w: 54,
    h: 64,
    defaultLabel: "GND",
    labelPos: "below",
    terminals: [term("g", "G", 27, 0)],
    draw: () => (
      <g>
        <path {...LINE} d="M27 0 v30 M7 30 h40 M14 40 h26 M20 50 h14" />
      </g>
    ),
  },
  {
    type: "switch",
    name: "Switch",
    category: "Electrical",
    w: 84,
    h: 56,
    defaultLabel: "Switch",
    labelPos: "below",
    terminals: [term("a", "A", 0, 36), term("b", "B", 84, 36)],
    draw: () => (
      <g>
        <path {...LINE} d="M0 36 h24 M60 36 h24" />
        <circle {...SOLID} cx={28} cy={36} r={4} />
        <circle {...SOLID} cx={56} cy={36} r={4} />
        <path {...LINE} d="M28 36 L52 14" />
      </g>
    ),
  },
  {
    type: "zone-controller",
    name: "Zone Controller (Z8/24)",
    category: "Pelican",
    w: 560,
    h: 240,
    defaultLabel: "Z8/24",
    labelPos: "inside",
    labelX: 189,
    labelDy: -36,
    labelSize: 20,
    ownTerminalLabels: true,
    terminals: [
      ...Z824_BOTTOM.map(([t, e], a) => term(t, e, z824BottomX(a), 240)),
      ...Z824_SENSORS.map(([t, e], a) => term(t, e, 507, z824SensorY(a))),
      term("high", "HIGH", 500, 240),
      term("low", "LOW", 538, 240),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={4} y={4} width={552} height={228} rx={10} />
        <rect {...SOLID} strokeWidth={1.4} x={28} y={22} width={322} height={124} />
        {[
          [52, 46, 10],
          [326, 46, 10],
          [52, 122, 12],
          [326, 122, 12],
        ].map(([t, e, a]) => (
          <g key={`${t}-${e}`}>
            <circle {...THIN} cx={t} cy={e} r={a} />
            <circle {...THIN} cx={t} cy={e} r={2.5} />
          </g>
        ))}
        <text
          x={189}
          y={48}
          textAnchor="middle"
          fontFamily="ui-monospace, Menlo, monospace"
          fontSize={11}
          fontWeight={600}
          letterSpacing={2}
          fill={INK}
        >
          ZONE CONTROLLER
        </text>
        {[
          [18, 18],
          [538, 18],
        ].map(([t, e]) => (
          <g key={t}>
            <circle {...THIN} cx={t} cy={e} r={6} />
            <path {...THIN} d={`M${t - 4} ${e} h8 M${t} ${e - 4} v8`} />
          </g>
        ))}
        <rect {...SOLID} strokeWidth={1.4} x={492} y={22} width={30} height={160} />
        {Z824_SENSORS.map(([t], e) => (
          <circle {...THIN} cx={507} cy={z824SensorY(e)} r={6} key={t} />
        ))}
        <Txt x={474} y={57} size={13}>
          T1
        </Txt>
        <Txt x={474} y={109} size={13}>
          T2
        </Txt>
        <Txt x={474} y={161} size={13}>
          T3
        </Txt>
        <rect {...SOLID} strokeWidth={1.4} x={18} y={210} width={192} height={22} />
        <rect {...SOLID} strokeWidth={1.4} x={214} y={210} width={68} height={22} />
        <rect {...SOLID} strokeWidth={1.4} x={286} y={210} width={188} height={22} />
        {Z824_BOTTOM.map(([t, e], a) => (
          <g key={t}>
            <Txt x={z824BottomX(a)} y={202} size={11}>
              {e}
            </Txt>
            <circle {...THIN} cx={z824BottomX(a)} cy={221} r={6} />
            <path {...THIN} d={`M${z824BottomX(a)} 227 V240`} />
          </g>
        ))}
        {[
          [500, "HIGH"],
          [538, "LOW"],
        ].map(([t, e]) => (
          <g key={e}>
            <Txt x={t} y={202} size={10}>
              {e}
            </Txt>
            <path {...SOLID} strokeWidth={1.4} d={`M${t - 7} 210 h14 v7 l-3.5 5 v10 h-7 v-10 l-3.5 -5 Z`} />
            <path {...THIN} d={`M${t} 232 V240`} />
          </g>
        ))}
      </g>
    ),
  },
  {
    type: "ahu-controller",
    name: "AHU Controller",
    category: "Controls",
    w: 136,
    h: 104,
    defaultLabel: "AHU Controller",
    labelPos: "inside",
    terminals: [
      term("r", "R", 20, 104),
      term("c", "C", 44, 104),
      term("fan", "FAN", 68, 104),
      term("cool", "COOL", 92, 104),
      term("heat", "HEAT", 116, 104),
      term("net", "NET", 136, 44),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={4} y={4} width={124} height={84} rx={6} />
        <rect {...LINE} x={14} y={14} width={64} height={30} rx={3} />
        <path {...THIN} d="M22 24 h48 M22 34 h32" />
        {[92, 110].map((t) => (
          <circle {...SOLID} cx={t} cy={22} r={4} key={t} />
        ))}
        <path {...THIN} d="M20 88 v16 M44 88 v16 M68 88 v16 M92 88 v16 M116 88 v16 M128 44 h8" />
      </g>
    ),
  },
  {
    type: "vav-controller",
    name: "VAV Controller",
    category: "Controls",
    w: 124,
    h: 96,
    defaultLabel: "VAV Controller",
    labelPos: "inside",
    terminals: [
      term("pwr", "24V", 24, 96),
      term("com", "COM", 52, 96),
      term("sig", "SIG", 80, 96),
      term("dmp", "DMP", 108, 96),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={4} y={4} width={116} height={76} rx={6} />
        <circle {...LINE} cx={30} cy={30} r={12} />
        <path {...THIN} d="M30 30 L38 22" />
        <path {...THIN} d="M54 22 h52 M54 34 h52 M54 46 h34" />
        <path {...THIN} d="M24 80 v16 M52 80 v16 M80 80 v16 M108 80 v16" />
      </g>
    ),
  },
  {
    type: "thermostat",
    name: "Thermostat",
    category: "Controls",
    w: 96,
    h: 112,
    defaultLabel: "Thermostat",
    labelPos: "below",
    terminals: [
      term("r", "R", 16, 112),
      term("c", "C", 36, 112),
      term("y", "Y", 56, 112),
      term("g", "G", 76, 112),
      term("w", "W", 92, 84),
    ],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={4} width={80} height={92} rx={12} />
        <circle {...LINE} cx={48} cy={44} r={26} />
        <path {...THIN} d="M48 44 L48 26 M34 60 a20 20 0 0 0 28 0" />
        <Txt x={48} y={52} size={13}>
          72°
        </Txt>
        <path {...THIN} d="M16 96 v16 M36 96 v16 M56 96 v16 M76 96 v16 M88 84 h4" />
      </g>
    ),
  },
  {
    type: "timer",
    name: "Time Clock",
    category: "Controls",
    w: 88,
    h: 96,
    defaultLabel: "Time Clock",
    labelPos: "below",
    terminals: [term("l", "L", 24, 96), term("n", "N", 44, 96), term("out", "OUT", 64, 96)],
    draw: () => (
      <g>
        <circle {...SOLID} cx={44} cy={40} r={34} />
        <path {...THIN} d="M44 12 v6 M44 62 v6 M16 40 h6 M66 40 h6" />
        <path {...LINE} d="M44 40 L44 20 M44 40 L58 48" />
        <path {...THIN} d="M24 70 v26 M44 74 v22 M64 70 v26" />
      </g>
    ),
  },
  {
    type: "pelican-ta1",
    name: "TA1 Temp & Alarm Sensor",
    category: "Pelican",
    w: 184,
    h: 220,
    defaultLabel: "TA1 Sensor",
    labelPos: "below",
    ownTerminalLabels: true,
    defaultTerminalDir: "right",
    terminals: [
      term("d", "D", 139, 96),
      term("c", "C", 139, 116),
      term("r", "R", 139, 136),
      term("t", "T", 139, 156, "T (upper)"),
      term("t2", "T", 139, 176, "T (lower)"),
    ],
    draw: () => (
      <g>
        <text
          x={92}
          y={24}
          textAnchor="middle"
          fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
          fontSize={21}
          fontWeight={600}
          fill={INK}
        >
          Pelican TA1
        </text>
        <rect {...SOLID} x={8} y={34} width={168} height={176} rx={12} />
        <rect x={20} y={46} width={50} height={56} rx={6} fill="#eef3f7" stroke={INK} strokeWidth={1.2} />
        <rect
          x={114}
          y={46}
          width={50}
          height={30}
          rx={6}
          fill="#eef3f7"
          stroke={INK}
          strokeWidth={1.2}
        />
        <rect
          x={20}
          y={122}
          width={50}
          height={76}
          rx={6}
          fill="#eef3f7"
          stroke={INK}
          strokeWidth={1.2}
        />
        <circle {...THIN} cx={92} cy={60} r={9} />
        <circle {...THIN} cx={92} cy={186} r={9} />
        <rect {...SOLID} strokeWidth={1.4} x={124} y={84} width={30} height={104} rx={4} />
        {[96, 116, 136, 156, 176].map((t) => (
          <circle {...THIN} cx={139} cy={t} r={8} key={t} />
        ))}
        <Txt x={164} y={94} size={16}>
          D
        </Txt>
        <Txt x={164} y={114} size={16}>
          C
        </Txt>
        <Txt x={164} y={134} size={16}>
          R
        </Txt>
        <path {...THIN} d="M150 149 H155 V183 H150" />
        <Txt x={164} y={172} size={16}>
          T
        </Txt>
      </g>
    ),
  },
  pelicanTC("TC1", "BASE", "Base", false),
  pelicanTC("TC2", "HUMIDITY", "Humidity", true),
  pelicanTC("TC3", "CO₂ SENSOR", "CO2", false),
  pelicanTC("TC4", "HUMIDITY + CO₂", "Humidity + CO2", true),
  {
    type: "pelican-wiring-module",
    name: "Thermostat Wiring Module",
    category: "Pelican",
    w: 224,
    h: 384,
    defaultLabel: "Thermostat Wiring Module",
    labelPos: "below",
    ownTerminalLabels: true,
    terminals: [
      ...TWM_TOP.map(([t, e], a) => term(t, e, twmTopX(a), 40, undefined, "up")),
      ...TWM_RIGHT.map(([t, e], a) => term(t, e, 146, twmRightY(a), undefined, "right")),
    ],
    draw: () => (
      <g>
        <path {...SOLID} d="M156 292 Q204 322 214 350 Q218 374 194 380 Q168 384 148 370 Z" />
        <rect {...SOLID} x={8} y={8} width={168} height={368} rx={18} />
        <circle {...THIN} cx={192} cy={356} r={9} />
        <rect {...SOLID} strokeWidth={1.4} x={24} y={24} width={112} height={32} rx={3} />
        {TWM_TOP.map(([t, e], a) => (
          <g key={t}>
            <circle {...THIN} cx={twmTopX(a)} cy={40} r={8} />
            <Txt x={twmTopX(a)} y={78} size={18}>
              {e}
            </Txt>
          </g>
        ))}
        <rect {...SOLID} strokeWidth={1.4} x={131} y={94} width={30} height={148} rx={3} />
        {TWM_RIGHT.map(([t, e], a) => (
          <g key={t}>
            <circle {...THIN} cx={146} cy={twmRightY(a)} r={8} />
            <Txt x={110} y={twmRightY(a) + 6} size={18}>
              {e}
            </Txt>
          </g>
        ))}
      </g>
    ),
  },
  {
    type: "pelican-pearl",
    name: "Pearl Economizer Controller",
    category: "Pelican",
    w: 400,
    h: 492,
    defaultLabel: "Pearl Economizer Controller",
    labelPos: "below",
    ownTerminalLabels: true,
    terminals: [
      ...PEARL_LEFT_TOP.map(([t, e, a], l) => term(t, e, 31, pearlTopY(l), a, "left")),
      ...PEARL_LEFT_BOTTOM.map(([t, e, a], l) => term(t, e, 31, pearlLeftBottomY(l), a, "left")),
      ...PEARL_RIGHT_TOP.map(([t, e, a], l) => term(t, e, 332, pearlTopY(l), a, "right")),
      ...PEARL_MIDDLE.map(([t, e, a], l) => term(t, e, pearlMiddleX(l), 215, a, "up")),
      ...PEARL_RIGHT_BOTTOM.map(([t, e], a) => term(t, e, 332, pearlRightBottomY(a), undefined, "right")),
    ],
    draw: () => {
      let labelFont = {
          fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
          fontSize: 15,
          fontWeight: 700,
          fill: INK,
        },
        screw = (a, l) => <circle {...SOLID} strokeWidth={1.4} cx={a} cy={l} r={7.5} />;
      return (
        <g>
          <path {...SOLID} d="M340 380 Q380 408 394 440 Q400 466 376 478 Q350 488 330 484 Z" />
          <rect {...SOLID} x={6} y={6} width={348} height={480} rx={16} />
          <circle {...THIN} cx={368} cy={450} r={9} />
          {[80, 180, 300].map((a) => (
            <circle {...THIN} cx={a} cy={30} r={11} key={`top-${a}`} />
          ))}
          {[80, 186].map((a) => (
            <circle {...THIN} cx={a} cy={466} r={11} key={`bottom-${a}`} />
          ))}
          <rect {...SOLID} strokeWidth={1.4} x={28} y={54} width={320} height={398} rx={14} />
          <path
            d="M212 188 H314 L348 222 V378 L316 452 H196 V204 Q196 188 212 188 Z"
            fill="#f2f6f9"
            stroke={INK}
            strokeWidth={1.4}
            strokeLinejoin="round"
          />
          <text
            x={92}
            y={98}
            textAnchor="middle"
            fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
            fontSize={36}
            fontWeight={300}
            fill={INK}
          >
            Pearl
          </text>
          <text {...labelFont} x={144} y={82} fontSize={14} fontWeight={400}>
            Economizer
          </text>
          <text {...labelFont} x={144} y={102} fontSize={14} fontWeight={400}>
            Controller
          </text>
          <path d="M46 292 q6 -16 18 -15 l18 5 -15 3 q1 9 -8 12 q-10 2 -13 -5 Z" fill={INK} />
          <text
            x={122}
            y={290}
            textAnchor="middle"
            fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
            fontSize={16}
            fontWeight={500}
            letterSpacing={3}
            fill={INK}
          >
            PELICAN
          </text>
          <rect {...SOLID} strokeWidth={1.4} x={16} y={106} width={30} height={148} rx={5} />
          {PEARL_LEFT_TOP.map(([a, l], n) => (
            <g key={a}>
              {screw(31, pearlTopY(n))}
              <text {...labelFont} x={54} y={pearlTopY(n) + 5}>
                {l}
              </text>
            </g>
          ))}
          <rect {...SOLID} strokeWidth={1.4} x={16} y={310} width={30} height={148} rx={5} />
          <path {...THIN} d="M16 360 H46 M16 408 H46" />
          {PEARL_LEFT_BOTTOM.map(([a, l], n) => (
            <g key={a}>
              {screw(31, pearlLeftBottomY(n))}
              {n % 2 === 0 && (
                <text {...labelFont} x={54} y={pearlLeftBottomY(n) + 5}>
                  {l}
                </text>
              )}
            </g>
          ))}
          <rect {...SOLID} strokeWidth={1.4} x={317} y={106} width={30} height={76} rx={5} />
          {PEARL_RIGHT_TOP.map(([a, l], n) => (
            <g key={a}>
              {screw(332, pearlTopY(n))}
              <text {...labelFont} x={310} y={pearlTopY(n) + 5} textAnchor="end">
                {l}
              </text>
            </g>
          ))}
          <rect {...SOLID} strokeWidth={1.4} x={214} y={200} width={80} height={30} rx={4} />
          {PEARL_MIDDLE.map(([a, l], n) => (
            <g key={a}>
              {screw(pearlMiddleX(n), 215)}
              <text {...labelFont} x={pearlMiddleX(n)} y={248} textAnchor="middle">
                {l}
              </text>
            </g>
          ))}
          <rect {...SOLID} strokeWidth={1.4} x={317} y={258} width={30} height={124} rx={5} />
          {PEARL_RIGHT_BOTTOM.map(([a, l], n) => (
            <g key={a}>
              {screw(332, pearlRightBottomY(n))}
              <text {...labelFont} x={310} y={pearlRightBottomY(n) + 5} textAnchor="end">
                {l}
              </text>
            </g>
          ))}
        </g>
      );
    },
  },
  reliatelVav,
  reliatelRtom,
  reliatelRtrm,
  {
    type: "static-pressure",
    name: "Static Pressure (SPS)",
    category: "Sensors",
    w: 92,
    h: 92,
    defaultLabel: "SPS",
    labelPos: "below",
    terminals: [term("sig", "SIG", 28, 0), term("com", "COM", 52, 0), term("poly", "POLY", 76, 92)],
    draw: () => (
      <g>
        <rect {...SOLID} x={14} y={16} width={64} height={44} rx={5} />
        <Txt x={46} y={43} size={13}>
          SPS
        </Txt>
        <path {...THIN} d="M28 16 V0 M52 16 V0" />
        <path {...LINE} d="M76 60 v32" strokeDasharray="4 3" />
        <circle {...SOLID} cx={76} cy={66} r={5} />
        <path {...THIN} d="M30 60 v18" />
      </g>
    ),
  },
  {
    type: "duct-temp",
    name: "Duct Temp Sensor",
    category: "Sensors",
    w: 80,
    h: 100,
    defaultLabel: "Duct Temp",
    labelPos: "below",
    terminals: [term("plus", "+", 28, 0), term("minus", "−", 52, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={16} y={14} width={48} height={34} rx={5} />
        <Txt x={40} y={37} size={14}>
          T
        </Txt>
        <path {...THIN} d="M28 14 V0 M52 14 V0" />
        <path {...LINE} d="M40 48 v40" />
        <circle {...SOLID} cx={40} cy={92} r={5} />
      </g>
    ),
  },
  {
    type: "room-temp",
    name: "Room Temp Sensor",
    category: "Sensors",
    w: 72,
    h: 96,
    defaultLabel: "Room Temp",
    labelPos: "below",
    terminals: [term("plus", "+", 24, 96), term("minus", "−", 48, 96)],
    draw: () => (
      <g>
        <rect {...SOLID} x={10} y={6} width={52} height={72} rx={8} />
        <path {...THIN} d="M22 26 h28 M22 38 h28 M22 50 h28" />
        <Txt x={36} y={70} size={12}>
          T
        </Txt>
        <path {...THIN} d="M24 78 v18 M48 78 v18" />
      </g>
    ),
  },
  {
    type: "humidity",
    name: "Humidity Sensor",
    category: "Sensors",
    w: 72,
    h: 96,
    defaultLabel: "Humidity",
    labelPos: "below",
    terminals: [term("sig", "SIG", 24, 96), term("com", "COM", 48, 96)],
    draw: () => (
      <g>
        <rect {...SOLID} x={10} y={6} width={52} height={72} rx={8} />
        <path {...LINE} d="M36 18 q12 16 12 24 a12 12 0 1 1 -24 0 q0 -8 12 -24 Z" />
        <Txt x={36} y={72} size={12}>
          %RH
        </Txt>
        <path {...THIN} d="M24 78 v18 M48 78 v18" />
      </g>
    ),
  },
  {
    type: "co2",
    name: "CO2 Sensor",
    category: "Sensors",
    w: 72,
    h: 96,
    defaultLabel: "CO2",
    labelPos: "below",
    terminals: [term("sig", "SIG", 24, 96), term("com", "COM", 48, 96)],
    draw: () => (
      <g>
        <rect {...SOLID} x={10} y={6} width={52} height={72} rx={8} />
        <Txt x={36} y={40} size={14}>
          CO₂
        </Txt>
        <path {...THIN} d="M22 54 h28 M22 64 h28" />
        <path {...THIN} d="M24 78 v18 M48 78 v18" />
      </g>
    ),
  },
  {
    type: "freeze-stat",
    name: "Freeze Stat",
    category: "Sensors",
    w: 128,
    h: 76,
    defaultLabel: "Freeze Stat",
    labelPos: "below",
    terminals: [term("com", "COM", 24, 0), term("nc", "NC", 48, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={16} width={56} height={44} rx={5} />
        <path {...LINE} d="M22 44 l8 -12 8 12 8 -12 8 12" />
        <path {...THIN} d="M24 16 V0 M48 16 V0" />
        <path {...LINE} d="M64 38 q10 -12 20 0 q10 12 20 0 q10 -12 20 0" />
      </g>
    ),
  },
  {
    type: "smoke-detector",
    name: "Duct Smoke Detector",
    category: "Sensors",
    w: 116,
    h: 80,
    defaultLabel: "Smoke Detector",
    labelPos: "below",
    terminals: [term("plus", "+", 28, 0), term("minus", "−", 52, 0), term("alarm", "ALM", 84, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={8} y={18} width={100} height={42} rx={5} />
        <circle {...LINE} cx={36} cy={39} r={13} />
        <path {...THIN} d="M28 39 q4 -7 8 0 q4 7 8 0" />
        <Txt x={80} y={44} size={11}>
          SMOKE
        </Txt>
        <path {...THIN} d="M28 18 V0 M52 18 V0 M84 18 V0 M30 60 v14 M86 60 v14" />
      </g>
    ),
  },
  {
    type: "airflow-switch",
    name: "Airflow Switch",
    category: "Sensors",
    w: 84,
    h: 96,
    defaultLabel: "Airflow Sw",
    labelPos: "below",
    terminals: [term("com", "COM", 28, 0), term("no", "NO", 56, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={14} y={16} width={56} height={40} rx={5} />
        <path {...THIN} d="M28 16 V0 M56 16 V0" />
        <path {...LINE} d="M42 56 v26" />
        <rect {...SOLID} x={30} y={80} width={24} height={12} />
      </g>
    ),
  },
  {
    type: "diff-pressure",
    name: "Diff. Pressure",
    category: "Sensors",
    w: 92,
    h: 100,
    defaultLabel: "DP Sensor",
    labelPos: "below",
    terminals: [
      term("sig", "SIG", 30, 0),
      term("com", "COM", 62, 0),
      term("hi", "HI", 30, 100),
      term("lo", "LO", 62, 100),
    ],
    draw: () => (
      <g>
        <circle {...SOLID} cx={46} cy={48} r={34} />
        <path {...THIN} d="M24 62 a26 26 0 0 1 44 0" />
        <path {...LINE} d="M46 48 L60 32" />
        <circle {...SOLID} cx={46} cy={48} r={4} />
        <Txt x={46} y={72} size={11}>
          ΔP
        </Txt>
        <path {...THIN} d="M30 18 V0 M62 18 V0 M30 80 v20 M62 80 v20" strokeDasharray="4 3" />
      </g>
    ),
  },
  {
    type: "current-switch",
    name: "Current Switch",
    category: "Sensors",
    w: 76,
    h: 92,
    defaultLabel: "Current Sw",
    labelPos: "below",
    terminals: [term("no", "NO", 24, 92), term("com", "COM", 52, 92), term("wire", "WIRE", 38, 0)],
    draw: () => (
      <g>
        <path {...LINE} d="M38 0 v92" />
        <circle {...SOLID} cx={38} cy={42} r={26} />
        <circle {...LINE} cx={38} cy={42} r={11} />
        <path {...THIN} d="M24 64 v28 M52 64 v28" />
      </g>
    ),
  },
  {
    type: "valve-2way",
    name: "2-Way Valve",
    category: "Valves",
    w: 96,
    h: 96,
    defaultLabel: "2-Way Valve",
    labelPos: "below",
    terminals: [term("pwr", "24V", 30, 0), term("com", "COM", 48, 0), term("sig", "SIG", 66, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={22} y={12} width={52} height={26} rx={4} />
        <path {...THIN} d="M30 12 V0 M48 12 V0 M66 12 V0" />
        <path {...LINE} d="M48 38 v14" />
        <path {...SOLID} d="M8 52 L48 72 L8 92 Z M88 52 L48 72 L88 92 Z" />
        <path {...LINE} d="M0 72 h8 M88 72 h8" />
      </g>
    ),
  },
  {
    type: "valve-3way",
    name: "3-Way Valve",
    category: "Valves",
    w: 104,
    h: 108,
    defaultLabel: "3-Way Valve",
    labelPos: "below",
    terminals: [term("pwr", "24V", 34, 0), term("com", "COM", 52, 0), term("sig", "SIG", 70, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={26} y={12} width={52} height={26} rx={4} />
        <path {...THIN} d="M34 12 V0 M52 12 V0 M70 12 V0" />
        <path {...LINE} d="M52 38 v12" />
        <path {...SOLID} d="M12 50 L52 70 L12 90 Z M92 50 L52 70 L92 90 Z M32 90 L52 70 L72 90 Z" />
        <path {...LINE} d="M4 70 h8 M92 70 h8 M52 90 v18" />
      </g>
    ),
  },
  {
    type: "solenoid-valve",
    name: "Solenoid Valve",
    category: "Valves",
    w: 96,
    h: 92,
    defaultLabel: "Solenoid Valve",
    labelPos: "below",
    terminals: [term("a", "A", 34, 0), term("b", "B", 62, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={28} y={12} width={40} height={28} />
        <path {...THIN} d="M34 12 V0 M62 12 V0 M36 12 v28 M44 12 v28 M52 12 v28 M60 12 v28" />
        <path {...LINE} d="M48 40 v10" />
        <path {...SOLID} d="M8 50 L48 70 L8 90 Z M88 50 L48 70 L88 90 Z" />
      </g>
    ),
  },
  {
    type: "ball-valve",
    name: "Ball Valve",
    category: "Valves",
    w: 96,
    h: 84,
    defaultLabel: "Ball Valve",
    labelPos: "below",
    terminals: [],
    draw: () => (
      <g>
        <path {...LINE} d="M48 46 L78 16" />
        <circle {...SOLID} cx={82} cy={12} r={6} />
        <path {...SOLID} d="M8 44 L48 64 L8 84 Z M88 44 L48 64 L88 84 Z" />
        <circle {...LINE} cx={48} cy={64} r={7} />
      </g>
    ),
  },
  {
    type: "actuator",
    name: "Actuator",
    category: "Valves",
    w: 88,
    h: 80,
    defaultLabel: "Actuator",
    labelPos: "below",
    terminals: [term("pwr", "24V", 24, 0), term("com", "COM", 44, 0), term("sig", "SIG", 64, 0)],
    draw: () => (
      <g>
        <rect {...SOLID} x={10} y={16} width={68} height={48} rx={6} />
        <circle {...LINE} cx={44} cy={40} r={14} />
        <path {...THIN} d="M44 40 L54 30" />
        <path {...THIN} d="M24 16 V0 M44 16 V0 M64 16 V0 M44 64 v16" />
      </g>
    ),
  },
  {
    type: "text-label",
    name: "Text Label",
    category: "Labels",
    w: 130,
    h: 36,
    defaultLabel: "Label",
    labelPos: "inside",
    labelDy: 6,
    labelSize: 18,
    obstacle: false,
    paletteText: "Label",
    terminals: [],
    draw: () => <g />,
  },
  {
    type: "note-box",
    name: "Note Box",
    category: "Labels",
    w: 150,
    h: 84,
    defaultLabel: "Note",
    labelPos: "inside",
    labelDy: 5,
    terminals: [],
    draw: () => (
      <g>
        <rect {...SOLID} x={3} y={3} width={144} height={78} rx={6} strokeDasharray="6 4" />
      </g>
    ),
  },
  {
    type: "arrow",
    name: "Airflow Arrow",
    category: "Labels",
    w: 96,
    h: 36,
    defaultLabel: "",
    labelPos: "below",
    obstacle: false,
    terminals: [],
    draw: () => (
      <g>
        <path {...LINE} d="M4 18 h76 M64 6 l18 12 -18 12" strokeWidth={3} />
      </g>
    ),
  },
];

export const DEVICE_BY_TYPE = new Map(DEVICES.map((t) => [t.type, t]));
