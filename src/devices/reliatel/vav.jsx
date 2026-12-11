// ReliaTel VAV Module (RTVM) — traced from the board photo.
// Schematic, not a photograph: outline, connector shells, pots, DIP block,
// terminal strip. Ink only; no colour, no callouts.

import { INK, LINE, SOLID, THIN, Txt, term } from "../shapes.jsx";

const PALE = "#f2f6f9";

/** Text turned on its side. up=true reads bottom-to-top, otherwise top-to-bottom. */
const RtvmVText = ({ x, y, up, size = 11, children }) => (
  <g transform={`translate(${x} ${y}) rotate(${up ? -90 : 90})`}>
    <Txt x={0} y={0} size={size}>
      {children}
    </Txt>
  </g>
);

const RTVM_W = 640;
const RTVM_H = 544;

// ---- connectors -----------------------------------------------------------
// J1: 4 pins on the left edge, pin 1 at the bottom.
const RTVM_J1_X = 54.2;
const RTVM_J1_Y = [99, 83.2, 68.3, 53.3];
// J2 / J4 / J5 sit along the top, pin 1 at the left of each.
const RTVM_TOP_Y = 41.7;
const RTVM_J2_X = [114.7, 130.5, 145.4, 160.3];
const RTVM_J4_X = [204.3, 219.2];
const RTVM_J5_X = [255.7, 270.7];
// J3 sits below J2; the signal names are printed vertically under its pins.
const RTVM_J3_Y = 83.2;
const RTVM_J3 = [
  ["j3-1", 109.7, "24VAC"],
  ["j3-2", 125.5, "COMMON"],
  ["j3-3", 140.4, null],
  ["j3-4", 155.4, "RS485 -"],
  ["j3-5", 170.3, "RS485 +"],
];

// ---- J7 terminal strip (14 screws, "1" at the left end) --------------------
const RTVM_J7_X = [
  132.1, 151.2, 170.3, 189.4, 208.4, 227.5, 246.6, 265.7, 284.8, 303.8, 322.9, 342, 361.1, 380.1,
];
const RTVM_J7_CY = 501.2;
const RTVM_J7_TOP = 481.3;
const RTVM_J7_BOT = 508.1;

// ---- potentiometers: [designator, box x, box y, designator side, caption] --
const RTVM_POTS = [
  ["R59", 284.8, 106.4, -1, ["SUPPLY AIR", "HEATING SETPOINT"]],
  ["R13", 393.4, 62.5, 1, ["STATIC", "PRESSURE", "SETPOINT (I.W.C.)"]],
  ["R27", 539.4, 73.3, 1, ["STATIC PRESSURE", "DEADBAND (I.W.C.)"]],
  ["R22", 540.2, 218.4, 1, ["RESET", "SETPOINT"]],
  ["R38", 540.2, 366.9, 1, ["RESET AMOUNT"]],
  ["R47", 215.9, 378.5, 1, ["SUPPLY AIR", "COOLING SETPOINT"]],
  ["R31", 366, 378.5, 1, ["MORNING WARMUP", "SETPOINT"]],
];
const RTVM_POT = 38.2;

// ---- resistor barrels: [designator, lead x1, lead x2, centre y, label dy] --
const RTVM_RES_H = [
  ["R67", 537.7, 589.1, 159.5, 16.6],
  ["R64", 401.7, 453.1, 170.3, 16.6],
  ["R75", 263.2, 314.6, 206.8, -9],
  ["R69", 216.7, 268.2, 461.4, -9],
  ["R63", 352.8, 404.2, 461.4, -9],
];
// vertical barrels: [designator, centre x, lead y1, lead y2]
const RTVM_RES_V = [
  ["R66", 617.3, 265.7, 317.1],
  ["R68", 499.6, 411.7, 463.1],
];

// ---- SW1 DIP block --------------------------------------------------------
const RTVM_SW_X = [50.9, 60.8, 70.8, 80.7, 90.7];
const RTVM_SW_UP = [true, false, false, false, true];
const RTVM_SW_LABELS = [
  [61.3, ">IGV CONFIG"],
  [81.9, ">RESET SELECT"],
  [96.9, "DWU ENABLE"],
];

const rtvmPin = (cx, cy, key) => <circle {...LINE} fill={INK} cx={cx} cy={cy} r={3} key={key} />;

/** A resistor body: rounded barrel with two colour-band divisions. */
const rtvmBarrel = (x, y, w, h, vertical) => (
  <g>
    <rect {...SOLID} strokeWidth={1.4} x={x} y={y} width={w} height={h} />
    {vertical ? (
      <path {...THIN} d={`M${x} ${y + h * 0.42} h${w} M${x} ${y + h * 0.58} h${w}`} />
    ) : (
      <path {...THIN} d={`M${x + w * 0.42} ${y} v${h} M${x + w * 0.58} ${y} v${h}`} />
    )}
  </g>
);

const rtvmShell = (x, y, w, h, nx, nw, ny) => (
  <g>
    <rect {...SOLID} strokeWidth={1.4} x={x} y={y} width={w} height={h} />
    <rect {...LINE} strokeWidth={1.4} fill={PALE} x={nx} y={ny} width={nw} height={y + h - ny} />
  </g>
);

export const reliatelVav = {
  type: "reliatel-vav",
  name: "ReliaTel VAV Module (RTVM)",
  category: "ReliaTel Boards",
  w: RTVM_W,
  h: RTVM_H,
  defaultLabel: "RTVM",
  labelPos: "below",
  ownTerminalLabels: true,
  terminals: [
    ...RTVM_J1_Y.map((y, i) => term(`j1-${i + 1}`, `${i + 1}`, 0, y, `J1-${i + 1}`, "left")),
    ...RTVM_J2_X.map((x, i) => term(`j2-${i + 1}`, `${i + 1}`, x, 0, `J2-${i + 1}`, "up")),
    ...RTVM_J3.map(([id, x, sig], i) =>
      term(id, sig || `${i + 1}`, x, RTVM_J3_Y, sig ? `J3-${i + 1} ${sig}` : `J3-${i + 1}`, "up"),
    ),
    ...RTVM_J4_X.map((x, i) => term(`j4-${i + 1}`, `${i + 1}`, x, 0, `J4-${i + 1}`, "up")),
    ...RTVM_J5_X.map((x, i) => term(`j5-${i + 1}`, `${i + 1}`, x, 0, `J5-${i + 1}`, "up")),
    ...RTVM_J7_X.map((x, i) => term(`j7-${i + 1}`, `${i + 1}`, x, RTVM_H, `J7-${i + 1}`, "down")),
    term("tb1", "TB1", 480.4, RTVM_H, "TB1", "down"),
    term("tb2", "TB2", 501.2, RTVM_H, "TB2", "down"),
  ],
  draw: () => (
    <g>
      {/* board */}
      <rect {...SOLID} x={4} y={4} width={632} height={536} rx={8} />

      {/* J1 — left edge, pin 1 at the bottom */}
      {rtvmShell(40.5, 44.6, 31.5, 63, 61.6, 7.5, 50.9)}
      {RTVM_J1_Y.map((y, i) => (
        <g key={`j1-${i}`}>
          {rtvmPin(RTVM_J1_X, y)}
          <path {...THIN} d={`M${RTVM_J1_X - 3} ${y} H0`} />
        </g>
      ))}
      <Txt x={76.2} y={103.1} size={11}>
        1
      </Txt>
      <Txt x={47.5} y={120.5} size={11}>
        J1
      </Txt>

      {/* J2 / J4 / J5 — top edge */}
      {rtvmShell(106, 30.5, 63, 31.5, 113.5, 48.1, 51.3)}
      {rtvmShell(195.6, 30.5, 32.3, 31.5, 203.1, 17.4, 51.3)}
      {rtvmShell(247, 30.5, 32.3, 31.5, 254.5, 17.4, 51.3)}
      {[...RTVM_J2_X, ...RTVM_J4_X, ...RTVM_J5_X].map((x) => (
        <g key={`top-${x}`}>
          {rtvmPin(x, RTVM_TOP_Y)}
          <path {...THIN} d={`M${x} ${RTVM_TOP_Y - 3} V0`} />
        </g>
      ))}
      {[
        ["J2", 96.5, 97.3],
        ["J4", 186.9, 188.5],
        ["J5", 239.1, 240],
      ].map(([t, tx, dx]) => (
        <g key={t}>
          <Txt x={tx} y={29.3} size={11}>
            {t}
          </Txt>
          <Txt x={dx} y={45.9} size={11}>
            1-
          </Txt>
        </g>
      ))}

      {/* J3 — five pins with the printed signal names below */}
      {rtvmShell(101, 70.4, 78, 31.5, 108.5, 63, 91.1)}
      {RTVM_J3.map(([id, x, sig]) => (
        <g key={id}>
          {rtvmPin(x, RTVM_J3_Y)}
          {sig ? (
            <g>
              <path {...THIN} d={`M${x} 102.3 V135.5`} />
              <RtvmVText x={x - 2.75} y={137.9 + sig.length * 3.3} size={11}>
                {sig}
              </RtvmVText>
            </g>
          ) : null}
        </g>
      ))}
      <Txt x={92.3} y={78.2} size={11}>
        J3
      </Txt>
      <Txt x={93.2} y={94.8} size={11}>
        1-
      </Txt>

      {/* potentiometers */}
      {RTVM_POTS.map(([d, x, y, side, caption]) => {
        const cx = x + RTVM_POT / 2;
        const cy = y + RTVM_POT / 2;
        return (
          <g key={d}>
            <rect {...SOLID} strokeWidth={1.4} x={x} y={y} width={RTVM_POT} height={RTVM_POT} />
            <circle {...LINE} strokeWidth={1.6} cx={cx} cy={cy} r={9.5} />
            <path {...LINE} strokeWidth={1.6} d={`M${cx - 6.6} ${cy + 6.6} L${cx + 6.6} ${cy - 6.6}`} />
            <Txt x={side > 0 ? x + RTVM_POT + 15 : x - 15} y={cy + 4.5} size={11}>
              {d}
            </Txt>
            {caption.map((line, i) => (
              <Txt key={line} x={cx} y={y + RTVM_POT + 13 + i * 15} size={11}>
                {line}
              </Txt>
            ))}
          </g>
        );
      })}

      {/* resistors */}
      {RTVM_RES_H.map(([d, x1, x2, cy, dy]) => (
        <g key={d}>
          <path {...THIN} d={`M${x1} ${cy} H${x2}`} />
          {rtvmBarrel(x1 + 14.1, cy - 5, 23.2, 10, false)}
          <Txt x={(x1 + x2) / 2} y={cy + dy} size={11}>
            {d}
          </Txt>
        </g>
      ))}
      {RTVM_RES_V.map(([d, cx, y1, y2]) => (
        <g key={d}>
          <path {...THIN} d={`M${cx} ${y1} V${y2}`} />
          {rtvmBarrel(cx - 5, y1 + 14.1, 10, 23.2, true)}
        </g>
      ))}
      <Txt x={597.4} y={310.5} size={11}>
        R66
      </Txt>
      <RtvmVText x={509.8} y={434.4} up size={11}>
        R68
      </RtvmVText>

      {/* LED2 */}
      <path {...THIN} d="M329.1 290.6 V309.2" />
      <path {...THIN} d="M324.6 296.4 h9" />
      <path {...LINE} strokeWidth={1.2} fill={INK} d="M325.1 303.4 h8 l-4 -6.4 Z" />
      {rtvmBarrel(333.6, 292.2, 7.5, 17, true)}
      <RtvmVText x={344.4} y={299.6} up size={11}>
        LED2
      </RtvmVText>

      {/* SW1 DIP block */}
      <rect {...SOLID} strokeWidth={1.4} fill={PALE} x={45.1} y={481.3} width={56.4} height={29} />
      {RTVM_SW_X.map((x, i) => (
        <g key={`sw-${i}`}>
          <rect {...SOLID} strokeWidth={1.2} x={x} y={489.5} width={5} height={12.4} />
          <rect
            {...LINE}
            strokeWidth={1.2}
            fill={INK}
            x={x}
            y={RTVM_SW_UP[i] ? 489.5 : 495.7}
            width={5}
            height={6.2}
          />
        </g>
      ))}
      {RTVM_SW_LABELS.map(([x, t]) => (
        <RtvmVText key={t} x={x} y={479.7 - t.length * 3.1} up size={10}>
          {t}
        </RtvmVText>
      ))}
      <Txt x={111.4} y={488} size={11}>
        ON
      </Txt>
      <path {...THIN} d="M107.3 501.2 V490.4 M104.6 493.6 L107.3 490.4 L110 493.6" />
      <Txt x={72.4} y={527.8} size={11}>
        SW1
      </Txt>

      {/* J7 terminal strip */}
      <rect {...SOLID} strokeWidth={1.4} x={121.4} y={RTVM_J7_TOP} width={272} height={36.5} />
      <rect {...LINE} strokeWidth={1.4} fill={PALE} x={121.4} y={490.4} width={272} height={22.4} />
      {RTVM_J7_X.map((x, i) => (
        <g key={`j7-${i}`}>
          <circle {...SOLID} strokeWidth={1.4} cx={x} cy={RTVM_J7_CY} r={6.9} />
          <path {...THIN} d={`M${x - 4.8} ${RTVM_J7_CY + 4.8} L${x + 4.8} ${RTVM_J7_CY - 4.8}`} />
          <path {...THIN} d={`M${x} ${RTVM_J7_BOT} V${RTVM_H}`} />
        </g>
      ))}
      <Txt x={115.6} y={517} size={11}>
        1
      </Txt>
      <Txt x={113.9} y={531.9} size={11}>
        J7
      </Txt>

      {/* TB1 / TB2 test points */}
      {[
        ["TB1", 480.4, 462.2],
        ["TB2", 501.2, 522],
      ].map(([t, x, tx]) => (
        <g key={t}>
          <rect {...SOLID} strokeWidth={1.4} x={x - 2} y={485.5} width={4} height={30.7} rx={2} />
          <path {...THIN} d={`M${x} 516.2 V${RTVM_H}`} />
          <Txt x={tx} y={515.3} size={11}>
            {t}
          </Txt>
        </g>
      ))}

      {/* K1 relay */}
      <rect {...SOLID} strokeWidth={1.4} x={533.6} y={457.3} width={68.8} height={38.2} />
      <RtvmVText x={607.2} y={476.5} up size={11}>
        K1
      </RtvmVText>
    </g>
  ),
};
