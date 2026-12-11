import { INK, LINE, SOLID, THIN, Txt, term } from "../shapes.jsx";

// ---------------------------------------------------------------------------
// ReliaTel Option Module (RTOM).  Drawn from the Trane figure: board outline,
// every connector shell with its pin circles and printed designator, the
// trimmer pots, the test points and LED3.  Signal names are the ones printed
// on the board; pins whose printed name is cut off in the source are drawn
// without a name.
// ---------------------------------------------------------------------------

const W = 890;
const H = 890;

// board outline
const BX0 = 2;
const BY0 = 162;
const BX1 = 822;
const BY1 = 722;

const NS = 9; // signal-name text size
const CW = NS * 0.6; // monospace advance width
const INSET = "#f2f6f9";

// top headers
const TOP_Y = 204; // pin row
const TOP_T = 192;
const TOP_B = 224;
const TOP_LINE = 6; // lead lines reach this far up
const TOP_TEXT = 12; // far end of the vertical names

// right headers
const RX0 = 737;
const RX1 = 780;
const RPX = 762; // pin column
const R_LINE = 841;
const R_TEXT = 880;

// bottom headers / lower screw strip
const BOT_Y = 681;
const BOT_T = 664;
const BOT_B = 693;
const B_LINE = 884;
const B_TEXT = 878;

const J2_Y = 610;
const J2_T = 594;
const J2_B = 626;
const J1_T = 666;
const J1_B = 697;

/** Monospace text turned a quarter turn so it reads bottom-to-top. */
const VTxt = ({ x, y, size = NS, children }) => (
  <g transform={`rotate(-90 ${x} ${y})`}>
    <Txt x={x} y={y} size={size}>
      {children}
    </Txt>
  </g>
);

/** Monospace text turned the other way, so it reads top-to-bottom. */
const DTxt = ({ x, y, size = NS, children }) => (
  <g transform={`rotate(90 ${x} ${y})`}>
    <Txt x={x} y={y} size={size}>
      {children}
    </Txt>
  </g>
);

/** Slotted trimmer: square body, round head, screwdriver slot. */
const Pot = ({ cx, cy }) => (
  <g>
    <rect {...SOLID} x={cx - 22} y={cy - 22} width={44} height={44} />
    <circle {...THIN} cx={cx} cy={cy} r={13} />
    <path {...THIN} d={`M${cx - 9.2} ${cy - 9.2} L${cx + 9.2} ${cy + 9.2}`} />
  </g>
);

/** Test point: a short post with its printed name. */
const TestPoint = ({ x, y, tx, ty, len = 24, name }) => (
  <g>
    <rect {...THIN} fill={INSET} x={x - 2} y={y} width={4} height={len} />
    <Txt x={tx} y={ty} size={NS}>
      {name}
    </Txt>
  </g>
);

// --- headers along the top edge --------------------------------------------
// names are listed pin 1 first; "" = nothing printed for that pin.
const TOP = [
  {
    id: "j8",
    tag: "J8",
    one: "1-",
    x0: 87,
    x1: 238,
    pins: [97, 119, 140, 162, 184, 206, 227],
    names: [
      null,
      null,
      "SPACE HUMIDITY COMMON",
      "SPACE HUMIDITY IN",
      "23 VDC",
      "INDOOR FAN SPEED COMMON",
      "INDOOR FAN SPEED SELECT",
    ],
  },
  {
    id: "j4",
    tag: "J4",
    one: "1-",
    x0: 437,
    x1: 547,
    pins: [447, 469, 490, 512, 533],
    names: [
      "ANALOG COMMON",
      "HIGH EFF HP COMP SOL",
      "FAN MOTOR SELECT",
      "ANALOG COMMON",
      "SUPPLY AIR TEMPERATURE",
    ],
  },
  { id: "j9", tag: "J9", one: "1", x0: 565, x1: 609, pins: [576, 597], names: ["24VAC", "REHEAT ENABLE"] },
  { id: "j10", tag: "J10", one: "1", x0: 624, x1: 667, pins: [634, 656], names: ["24VAC", "HUMIDISTAT INPUT"] },
  {
    id: "j11",
    tag: "J11",
    one: "1",
    x0: 684,
    x1: 728,
    pins: [695, 717],
    names: ["INDOOR FAN SPD COMMON", "INDOOR FAN SPEED"],
  },
];

// A pin whose printed name this photo cuts off keeps its lead line and is
// labelled with its pin designator, so nothing reads as a dropped label.
// `null` means the board prints no lead line at all for that pin.
const UNKNOWN = "?";
const hasLead = (c, i) => c.names[i] !== null;
const leadText = (c, i) => (c.names[i] === UNKNOWN ? `${c.tag}-${i + 1}` : c.names[i]);
const knownName = (c, i) => (c.names[i] === UNKNOWN || c.names[i] == null ? null : c.names[i]);
const termName = (c, i) => (knownName(c, i) ? `${c.tag}-${i + 1} ${knownName(c, i)}` : `${c.tag}-${i + 1}`);

// --- headers down the right edge -------------------------------------------
const RIGHT = [
  {
    id: "j12",
    tag: "J12",
    y0: 228,
    y1: 331,
    pins: [236, 251, 265, 280, 294, 309, 324],
    names: [UNKNOWN, UNKNOWN, null, null, UNKNOWN, UNKNOWN, "COMMON"],
  },
  { id: "j3", tag: "J3", y0: 347, y1: 421, pins: [355, 370, 384, 399, 413], names: ["COMMON", UNKNOWN, UNKNOWN, UNKNOWN, UNKNOWN] },
  {
    id: "j6",
    tag: "J6",
    y0: 589,
    y1: 678,
    pins: [597, 612, 627, 641, 656, 671],
    names: ["24VAC", UNKNOWN, "24VAC", UNKNOWN, UNKNOWN, UNKNOWN],
  },
];

// --- headers along the bottom edge (pin 1 is on the right of both) ----------
const BOTTOM = [
  { id: "j5", tag: "J5", tagLeft: true, x0: 277, x1: 321, pins: [310, 289], names: ["COMMON", "MOD GAS HEAT OUPUT"] },
  {
    id: "j7",
    tag: "J7",
    x0: 366,
    x1: 603,
    pins: [591, 570, 549, 527, 506, 485, 463, 442, 421, 399, 378],
    names: [
      "24VAC",
      "FROSTAT INPUT",
      "24VAC",
      "CLOGGED FILTER INPUT",
      "24VAC",
      "FAN PROVING INPUT",
      "24VAC",
      "FROSTAT INPUT (REV ACTING)",
      "24VAC",
      "SMOKE DETECTOR INPUT",
      "COMMON",
    ],
  },
];

// --- the two four-screw strips, bottom left --------------------------------
const STRIP_X = [92, 130, 168, 205];
const STRIP_NAMES = ["RS485 +", "RS458 -", "COMMON", "24VAC"];

const topY = (name) => TOP_TEXT + (name.length * CW) / 2;
const botY = (name) => B_TEXT - (name.length * CW) / 2;

const terminals = [
  ...TOP.flatMap((c) =>
    c.pins.map((x, i) =>
      term(`${c.id}-${i + 1}`, `${c.tag}-${i + 1}`, x, TOP_Y, termName(c, i), "up"),
    ),
  ),
  ...RIGHT.flatMap((c) =>
    c.pins.map((y, i) =>
      term(`${c.id}-${i + 1}`, `${c.tag}-${i + 1}`, RPX, y, termName(c, i), "right"),
    ),
  ),
  ...STRIP_X.map((x, i) => term(`j2-${i + 1}`, `J2-${i + 1}`, x, J2_Y, `J2-${i + 1} ${STRIP_NAMES[i]}`, "down")),
  ...STRIP_X.map((x, i) => term(`j1-${i + 1}`, `J1-${i + 1}`, x, BOT_Y, `J1-${i + 1} ${STRIP_NAMES[i]}`, "down")),
  ...BOTTOM.flatMap((c) =>
    c.pins.map((x, i) =>
      term(`${c.id}-${i + 1}`, `${c.tag}-${i + 1}`, x, BOT_Y, termName(c, i), "down"),
    ),
  ),
];

const device = {
  type: "reliatel-rtom",
  name: "ReliaTel Option Module (RTOM)",
  category: "ReliaTel Boards",
  w: W,
  h: H,
  defaultLabel: "RTOM",
  labelPos: "below",
  ownTerminalLabels: true,
  terminals,
  draw: () => (
    <g>
      {/* board */}
      <rect {...SOLID} x={BX0} y={BY0} width={BX1 - BX0} height={BY1 - BY0} rx={4} />

      {/* ---- headers along the top edge ---- */}
      {TOP.map((c) => (
        <g key={c.id}>
          {c.pins.map((x, i) => (
            <g key={x}>
              {hasLead(c, i) ? <path {...THIN} d={`M${x} ${TOP_LINE} V${TOP_Y}`} /> : null}
              {hasLead(c, i) ? (
                <VTxt x={x + 8.5} y={topY(leadText(c, i))}>
                  {leadText(c, i)}
                </VTxt>
              ) : null}
            </g>
          ))}
          <rect {...SOLID} x={c.x0} y={TOP_T} width={c.x1 - c.x0} height={TOP_B - TOP_T} />
          <rect
            {...THIN}
            fill={INSET}
            x={c.pins.length > 2 ? c.x0 + 6 : c.x0 + 12}
            y={TOP_T + 17}
            width={c.pins.length > 2 ? c.x1 - c.x0 - 12 : c.x1 - c.x0 - 24}
            height={9}
          />
          {c.pins.map((x) => (
            <circle key={x} cx={x} cy={TOP_Y} r={2.6} fill={INK} />
          ))}
          <Txt x={c.x0 - 13} y={188} size={10}>
            {c.tag}
          </Txt>
          <Txt x={c.x0 - 9} y={208} size={9}>
            {c.one}
          </Txt>
        </g>
      ))}

      {/* ---- headers down the right edge ---- */}
      {RIGHT.map((c) => (
        <g key={c.id}>
          {c.pins.map((y, i) => (
            <g key={y}>
              {hasLead(c, i) ? <path {...THIN} d={`M${RPX} ${y} H${Math.min(R_LINE, R_TEXT - leadText(c, i).length * CW - 7)}`} /> : null}
              {hasLead(c, i) ? (
                <Txt x={R_TEXT - (leadText(c, i).length * CW) / 2} y={y + 3.2} size={NS}>
                  {leadText(c, i)}
                </Txt>
              ) : null}
            </g>
          ))}
          <rect {...SOLID} x={RX0} y={c.y0} width={RX1 - RX0} height={c.y1 - c.y0} />
          <rect {...THIN} fill={INSET} x={RX0 + 5} y={c.y0 + 6} width={10} height={c.y1 - c.y0 - 12} />
          {c.pins.map((y) => (
            <circle key={y} cx={RPX} cy={y} r={2.6} fill={INK} />
          ))}
          <Txt x={RX1 + 18} y={c.y0 - 5} size={10}>
            {c.tag}
          </Txt>
          <Txt x={RX0 - 16} y={c.pins[0] + 3} size={9}>
            1-
          </Txt>
        </g>
      ))}

      {/* ---- J2 / J1 screw strips, bottom left ---- */}
      <rect {...SOLID} x={69} y={J2_T} width={160} height={J2_B - J2_T} />
      <rect {...SOLID} x={69} y={J1_T} width={160} height={J1_B - J1_T} />
      {STRIP_X.map((x, i) => (
        <g key={`screw-${x}`}>
          <circle {...THIN} fill={INSET} cx={x} cy={J2_Y} r={11} />
          <circle {...THIN} fill={INSET} cx={x} cy={BOT_Y} r={11} />
          <path {...THIN} d={`M${x} ${J2_Y} V${B_LINE}`} />
          <circle {...THIN} cx={x} cy={J2_Y} r={4.5} />
          <circle {...THIN} cx={x} cy={BOT_Y} r={4.5} />
          <Txt x={x - 11} y={J2_T + 9} size={7}>
            {i + 1}
          </Txt>
          <VTxt x={x + 8.5} y={botY(STRIP_NAMES[i])}>
            {STRIP_NAMES[i]}
          </VTxt>
        </g>
      ))}
      <DTxt x={51} y={J2_Y} size={10}>
        J2
      </DTxt>
      <DTxt x={51} y={BOT_Y} size={10}>
        J1
      </DTxt>

      {/* ---- headers along the bottom edge ---- */}
      {BOTTOM.map((c) => (
        <g key={c.id}>
          {c.pins.map((x, i) => (
            <g key={x}>
              <path {...THIN} d={`M${x} ${BOT_Y} V${B_LINE}`} />
              {c.names[i] ? (
                <VTxt x={x + 8.5} y={botY(c.names[i])}>
                  {c.names[i]}
                </VTxt>
              ) : null}
            </g>
          ))}
          <rect {...SOLID} x={c.x0} y={BOT_T} width={c.x1 - c.x0} height={BOT_B - BOT_T} />
          <rect
            {...THIN}
            fill={INSET}
            x={c.pins.length > 2 ? c.x0 + 5 : c.x0 + 11}
            y={BOT_T + 4}
            width={c.pins.length > 2 ? c.x1 - c.x0 - 10 : c.x1 - c.x0 - 22}
            height={9}
          />
          {c.pins.map((x) => (
            <circle key={x} cx={x} cy={BOT_Y} r={2.6} fill={INK} />
          ))}
          <Txt x={c.x1 + 12} y={BOT_Y + 4} size={9}>
            -1
          </Txt>
          <Txt x={c.tagLeft ? c.x0 - 11 : c.x1 + 12} y={BOT_B + 13} size={10}>
            {c.tag}
          </Txt>
        </g>
      ))}

      {/* ---- trimmers, with their printed designators and functions ---- */}
      <Pot cx={168.5} cy={264} />
      <Txt x={168.5} y={238} size={10}>
        R136
      </Txt>
      <Txt x={168.5} y={300} size={NS}>
        DA_COOL
      </Txt>
      <Txt x={168.5} y={312} size={NS}>
        FAN SPD
      </Txt>

      <Pot cx={285.4} cy={212} />
      <DTxt x={315} y={212} size={10}>
        R42
      </DTxt>
      <Txt x={283.5} y={174} size={NS}>
        SPC
      </Txt>
      <Txt x={283.5} y={186} size={NS}>
        PRESS DB
      </Txt>
      <Txt x={285} y={253} size={NS}>
        DA
      </Txt>
      <Txt x={285} y={265} size={NS}>
        HEAT
      </Txt>

      <Pot cx={379.3} cy={212} />
      <DTxt x={409} y={212} size={10}>
        R40
      </DTxt>
      <Txt x={379.3} y={174} size={NS}>
        SPC
      </Txt>
      <Txt x={379.3} y={186} size={NS}>
        PRESS
      </Txt>
      <Txt x={379.3} y={253} size={NS}>
        EXH
      </Txt>
      <Txt x={379.3} y={265} size={NS}>
        FAN
      </Txt>

      <Pot cx={626.4} cy={466.7} />
      <Txt x={626.4} y={440} size={10}>
        R130
      </Txt>
      <Txt x={600} y={503} size={NS}>
        SA REHEAT
      </Txt>

      <Pot cx={740.5} cy={466.7} />
      <Txt x={740.5} y={440} size={10}>
        R41
      </Txt>
      <Txt x={740.5} y={503} size={NS}>
        DEHUMID
      </Txt>

      {/* ---- test points ---- */}
      <TestPoint x={115} y={232} tx={96} ty={258} name="TP1" />
      <TestPoint x={249} y={224} len={20} tx={228} ty={240} name="TP2" />
      <TestPoint x={341.5} y={224} len={20} tx={341.5} ty={254} name="TP3" />
      <TestPoint x={589} y={462} tx={565} ty={486} name="TP4" />
      <TestPoint x={703} y={462} tx={683} ty={486} name="TP5" />

      {/* ---- LED3 ---- */}
      <Txt x={518} y={378} size={NS}>
        LED3
      </Txt>
      <rect {...THIN} fill={INSET} x={506} y={384} width={24} height={9} />
      <path {...THIN} d="M512 384 v9 M524 384 v9" />
    </g>
  ),
};

export const reliatelRtom = device;
