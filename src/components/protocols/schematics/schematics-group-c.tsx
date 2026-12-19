import type { ProtocolSchematicEntry } from './schematic-types';

// Deterministic pseudo-random droplet coordinates for the ddPCR 1D amplitude plot
const DDPCR_POS_DROPLETS: ReadonlyArray<readonly [number, number]> = [
  [458, 92], [465, 85], [473, 97], [481, 88], [489, 82], [496, 95],
  [504, 89], [512, 99], [520, 84], [527, 91], [536, 87], [543, 96],
  [552, 83], [560, 93], [568, 86], [576, 98], [585, 89], [593, 82],
  [601, 94], [609, 87], [618, 99], [625, 85], [634, 92], [642, 88],
  [650, 96], [658, 83], [666, 90], [674, 97], [682, 86], [690, 93],
  [698, 84], [705, 91], [492, 101], [548, 102], [612, 101], [670, 102],
];

const DDPCR_NEG_DROPLETS: ReadonlyArray<readonly [number, number]> = [
  [456, 152], [461, 157], [467, 149], [472, 155], [478, 151], [483, 158],
  [489, 148], [494, 154], [500, 156], [505, 150], [511, 159], [516, 153],
  [522, 149], [528, 155], [533, 151], [539, 157], [544, 150], [550, 156],
  [555, 148], [561, 154], [566, 159], [572, 152], [577, 149], [583, 156],
  [589, 151], [594, 158], [600, 150], [605, 154], [611, 157], [616, 149],
  [622, 153], [627, 158], [633, 150], [639, 155], [644, 148], [650, 156],
  [655, 152], [661, 159], [666, 151], [672, 154], [677, 149], [683, 157],
  [688, 152], [694, 155], [700, 148], [705, 156], [710, 151], [475, 160],
];

// Helper to draw a crisp small flat-top hexagon centered at (cx, cy)
function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(' ');
}

export const schematicsGroupC: readonly ProtocolSchematicEntry[] = [
  {
    id: 'trizol-three-phase',
    title: 'TRIzol 酚-氯仿离心三相分层与无污染吸取区',
    subtitle: '12,000 × g、4℃ 离心 15 min 后的典型分层与无污染回收流程',
    caption:
      '仅吸取上层约 80% 无色水相（宁少勿贪），严禁触碰中间白色基因组 DNA 与变性蛋白界面层；随后经异丙醇沉淀、75% 乙醇漂洗与半透明微湿风干复溶，目标质控 RIN ≥ 8.0。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="TRIzol 酚-氯仿离心三相分层示意图：左侧锥形离心管展示上层无色水相与安全吸取区、中间白色界面层与下层粉红有机相，右侧展示异丙醇沉淀、75% 乙醇漂洗与微湿风干质控流程。"
      >
        <defs>
          <clipPath id="trizol-three-phase-tube-clip">
            <path d="M 84 58 L 148 58 L 148 154 C 148 185, 127 240, 120 248 Q 116 252 112 248 C 105 240, 84 185, 84 154 Z" />
          </clipPath>
          <marker
            id="trizol-three-phase-arrow-primary"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-primary)" />
          </marker>
          <marker
            id="trizol-three-phase-arrow-muted"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-text-secondary)" />
          </marker>
        </defs>

        {/* Background panel */}
        <rect
          x="8"
          y="8"
          width="744"
          height="264"
          rx="8"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />

        {/* Section titles */}
        <text x="24" y="29" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
          12,000 × g · 4℃ · 15 min 离心后分层
        </text>
        <text x="410" y="29" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
          下游沉淀、漂洗与复溶质控
        </text>

        {/* Vertical divider */}
        <line
          x1="392"
          y1="20"
          x2="392"
          y2="258"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Tube cap */}
        <rect
          x="76"
          y="42"
          width="80"
          height="9"
          rx="2.5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        <rect
          x="79"
          y="51"
          width="74"
          height="6"
          rx="1"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />

        {/* Tube interior layers clipped */}
        <g clipPath="url(#trizol-three-phase-tube-clip)">
          {/* Top aqueous phase (~50-60% volume): colorless container + subtle safe tint */}
          <rect x="82" y="70" width="68" height="88" fill="var(--brand-color-bg-container)" />
          <rect
            x="82"
            y="70"
            width="68"
            height="70"
            fill="var(--brand-color-primary)"
            fillOpacity="0.14"
          />
          {/* Safety margin band (bottom ~20% of aqueous phase, do not aspirate) */}
          <rect
            x="82"
            y="140"
            width="68"
            height="18"
            fill="var(--brand-color-warning)"
            fillOpacity="0.16"
          />
          <line
            x1="84"
            y1="140"
            x2="148"
            y2="140"
            stroke="var(--brand-color-primary)"
            strokeWidth="1"
            strokeDasharray="3 2"
          />

          {/* Sharp thin white interphase ring (gDNA + denatured protein) */}
          <rect x="82" y="158" width="68" height="6" fill="var(--brand-color-bg-container)" />
          <line
            x1="82"
            y1="158"
            x2="150"
            y2="158"
            stroke="var(--brand-color-error)"
            strokeWidth="1.1"
          />
          <line
            x1="82"
            y1="164"
            x2="150"
            y2="164"
            stroke="var(--brand-color-error)"
            strokeWidth="1.1"
          />
          <circle cx="94" cy="161" r="1.2" fill="var(--brand-color-text-secondary)" />
          <circle cx="105" cy="161" r="1.1" fill="var(--brand-color-text-secondary)" />
          <circle cx="116" cy="161" r="1.3" fill="var(--brand-color-text-secondary)" />
          <circle cx="127" cy="161" r="1.1" fill="var(--brand-color-text-secondary)" />
          <circle cx="138" cy="161" r="1.2" fill="var(--brand-color-text-secondary)" />

          {/* Bottom pink/red organic phase */}
          <rect x="82" y="164" width="68" height="90" fill="var(--brand-color-bg-container)" />
          <rect
            x="82"
            y="164"
            width="68"
            height="90"
            fill="var(--brand-color-error)"
            fillOpacity="0.22"
          />
          <circle cx="102" cy="186" r="2.2" fill="var(--brand-color-error)" fillOpacity="0.24" />
          <circle cx="129" cy="198" r="1.8" fill="var(--brand-color-error)" fillOpacity="0.24" />
          <circle cx="114" cy="222" r="2.4" fill="var(--brand-color-error)" fillOpacity="0.22" />
        </g>

        {/* Meniscus line */}
        <path
          d="M 84 70 Q 116 74 148 70"
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
          strokeOpacity="0.6"
        />

        {/* Tube outer contour */}
        <path
          d="M 82 57 L 150 57 L 150 154 C 150 186, 128 242, 120 250 Q 116 254 112 250 C 104 242, 82 186, 82 154 Z"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
        />

        {/* Pipette tip stopping safely inside upper ~80% aqueous zone */}
        <polygon
          points="109,38 123,38 118,128 114,128"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
        />
        <polygon
          points="111.5,88 120.5,88 117.8,127 114.2,127"
          fill="var(--brand-color-primary)"
          fillOpacity="0.24"
        />
        {/* Small upward aspiration arrow next to pipette tip */}
        <line
          x1="131"
          y1="116"
          x2="131"
          y2="86"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.3"
          markerEnd="url(#trizol-three-phase-arrow-primary)"
        />
        {/* Safety stop tick under pipette tip */}
        <line
          x1="104"
          y1="132"
          x2="128"
          y2="132"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
          strokeDasharray="2 2"
        />

        {/* Left bracket for ~80% safe aspiration zone */}
        <path
          d="M 74 70 L 67 70 L 67 140 L 74 140"
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
        />
        <text x="61" y="101" textAnchor="end" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          ~80%
        </text>
        <text x="61" y="114" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          安全区
        </text>

        {/* Left small warning bracket for bottom 20% buffer */}
        <path
          d="M 74 142 L 69 142 L 69 157 L 74 157"
          fill="none"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.1"
        />
        <text x="63" y="153" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          留 20%
        </text>

        {/* Tube bottom caption */}
        <text x="116" y="266" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          留约 20% 缓冲防吸扰
        </text>

        {/* Callout 1: Aqueous phase */}
        <line x1="150" y1="98" x2="176" y2="98" stroke="var(--brand-color-primary)" strokeWidth="1.1" />
        <circle cx="150" cy="98" r="2.5" fill="var(--brand-color-primary)" />
        <rect
          x="176"
          y="72"
          width="200"
          height="54"
          rx="5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
        />
        <text x="186" y="89" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          上层无色水相（总 RNA 所在层）
        </text>
        <text x="186" y="104" fill="var(--brand-color-text-secondary)" fontSize="9" fontWeight="400">
          仅吸取上层 ~80% 水相
        </text>
        <text x="186" y="117" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          宁少勿贪！移液枪头远离界面
        </text>

        {/* Callout 2: Interphase ring */}
        <line x1="150" y1="161" x2="176" y2="161" stroke="var(--brand-color-error)" strokeWidth="1.1" />
        <circle cx="150" cy="161" r="2.5" fill="var(--brand-color-error)" />
        <rect
          x="176"
          y="139"
          width="200"
          height="44"
          rx="5"
          fill="var(--brand-color-error)"
          fillOpacity="0.14"
          stroke="var(--brand-color-error)"
          strokeWidth="1.1"
        />
        <text x="186" y="157" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          中间白色界面层（严禁触碰！）
        </text>
        <text x="186" y="172" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          基因组 DNA 与变性蛋白聚合环
        </text>

        {/* Callout 3: Organic phase */}
        <line x1="139" y1="216" x2="176" y2="216" stroke="var(--brand-color-error)" strokeWidth="1" strokeOpacity="0.7" />
        <circle cx="139" cy="216" r="2.3" fill="var(--brand-color-error)" />
        <rect
          x="176"
          y="196"
          width="200"
          height="42"
          rx="5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="186" y="213" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          下层粉红酚-氯仿有机相
        </text>
        <text x="186" y="228" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          脂质、细胞碎片与疏水蛋白
        </text>

        {/* Right panel: Workflow Step 1 */}
        <rect
          x="410"
          y="46"
          width="326"
          height="50"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <circle
          cx="432"
          cy="71"
          r="11"
          fill="var(--brand-color-primary)"
          fillOpacity="0.16"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text x="432" y="74.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          1
        </text>
        <text x="452" y="66" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
          异丙醇等体积沉淀
        </text>
        <text x="452" y="83" fill="var(--brand-color-text-secondary)" fontSize="9" fontWeight="400">
          微量样加 RNase-free 糖原助沉（12,000 × g）
        </text>

        {/* Down arrow 1 -> 2 */}
        <line
          x1="573"
          y1="96"
          x2="573"
          y2="112"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#trizol-three-phase-arrow-muted)"
        />

        {/* Workflow Step 2 */}
        <rect
          x="410"
          y="114"
          width="326"
          height="50"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <circle
          cx="432"
          cy="139"
          r="11"
          fill="var(--brand-color-primary)"
          fillOpacity="0.16"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text x="432" y="142.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          2
        </text>
        <text x="452" y="134" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
          75% 乙醇漂洗除盐（预冷）
        </text>
        <text x="452" y="151" fill="var(--brand-color-text-secondary)" fontSize="9" fontWeight="400">
          轻柔漂洗去除胍盐残留，7,500 × g 离心 5 min
        </text>

        {/* Down arrow 2 -> 3 */}
        <line
          x1="573"
          y1="164"
          x2="573"
          y2="180"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#trizol-three-phase-arrow-muted)"
        />

        {/* Workflow Step 3 */}
        <rect
          x="410"
          y="182"
          width="326"
          height="50"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
        />
        <circle
          cx="432"
          cy="207"
          r="11"
          fill="var(--brand-color-success)"
          fillOpacity="0.18"
          stroke="var(--brand-color-success)"
          strokeWidth="1"
        />
        <text x="432" y="210.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          3
        </text>
        <text x="452" y="202" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
          半透明微湿风干 · DEPC 水复溶
        </text>
        <text x="452" y="219" fill="var(--brand-color-text-secondary)" fontSize="9" fontWeight="400">
          室温晾 5–10 min（忌彻底干白难溶！）
        </text>

        {/* QC bar */}
        <rect
          x="410"
          y="241"
          width="326"
          height="22"
          rx="4"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-success)"
          strokeWidth="1"
        />
        <text x="573" y="255.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          质控标准：RIN ≥ 8.0 · A260/280 1.8–2.1 · A260/230 ≥ 2.0
        </text>
      </svg>
    ),
  },
  {
    id: 'aav-iodixanol-gradient',
    title: 'rAAV 三质粒包装与碘克沙醇超速离心实心衣壳分带',
    subtitle: 'HEK293T 共转染产毒、核酸酶消化与 15%/25%/40%/60% 碘克沙醇梯度分离',
    caption:
      '25%–40% 界面富集空壳病毒与杂蛋白需严格弃除；高纯度实心完整 rAAV 位于 40%–60% 界面，侧壁穿刺时斜面朝上精准抽取，并经 100 kDa 超滤置换至 PBS + 0.001% Pluronic F-68。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="rAAV 三质粒包装与碘克沙醇超速离心分带示意图：左侧展示三质粒共转染 HEK293T 与 Benzonase 消化，右侧展示 15%/25%/40%/60% 阶梯梯度管中空壳病毒与实心完整 rAAV 的界面分层、侧壁穿刺取样及 100 kDa 超滤置换。"
      >
        <defs>
          <clipPath id="aav-iodixanol-gradient-tube-clip">
            <path d="M 336 48 L 400 48 L 400 194 A 32 32 0 0 1 336 194 Z" />
          </clipPath>
          <marker
            id="aav-iodixanol-gradient-arrow-muted"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-text-secondary)" />
          </marker>
          <marker
            id="aav-iodixanol-gradient-arrow-primary"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-primary)" />
          </marker>
        </defs>

        {/* Background panel */}
        <rect
          x="8"
          y="8"
          width="744"
          height="264"
          rx="8"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />

        {/* Section headings */}
        <text x="22" y="29" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
          1. 三质粒共转染与核酸酶消化
        </text>
        <text x="284" y="29" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
          2. 碘克沙醇阶梯梯度超速离心
        </text>

        {/* Divider */}
        <line
          x1="262"
          y1="20"
          x2="262"
          y2="258"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Left panel: 3 plasmids */}
        <circle
          cx="54"
          cy="72"
          r="18"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="2.2"
        />
        <text x="54" y="75" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          ITR
        </text>
        <text x="54" y="103" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          pAAV-ITR
        </text>
        <text x="54" y="115" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          目的基因
        </text>

        <text x="95" y="76" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="13" fontWeight="500">
          +
        </text>

        <circle
          cx="136"
          cy="72"
          r="18"
          fill="var(--brand-color-warning)"
          fillOpacity="0.14"
          stroke="var(--brand-color-warning)"
          strokeWidth="2.2"
        />
        <text x="136" y="75" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8" fontWeight="500">
          Rep/Cap
        </text>
        <text x="136" y="103" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          pRep2CapX
        </text>
        <text x="136" y="115" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          血清型
        </text>

        <text x="177" y="76" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="13" fontWeight="500">
          +
        </text>

        <circle
          cx="218"
          cy="72"
          r="18"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-success)"
          strokeWidth="2.2"
        />
        <text x="218" y="75" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8" fontWeight="500">
          Helper
        </text>
        <text x="218" y="103" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          pHelper
        </text>
        <text x="218" y="115" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          辅助质粒
        </text>

        {/* Converging arrows to HEK293T */}
        <line
          x1="136"
          y1="119"
          x2="136"
          y2="135"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#aav-iodixanol-gradient-arrow-muted)"
        />

        {/* HEK293T box */}
        <rect
          x="26"
          y="137"
          width="220"
          height="46"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.1"
        />
        <circle
          cx="52"
          cy="160"
          r="13"
          fill="var(--brand-color-primary)"
          fillOpacity="0.16"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
        />
        <circle
          cx="52"
          cy="160"
          r="5"
          fill="var(--brand-color-primary)"
          fillOpacity="0.24"
          stroke="var(--brand-color-primary)"
          strokeWidth="0.9"
        />
        <text x="75" y="156" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          HEK293T 共转染产毒
        </text>
        <text x="75" y="172" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          72 h 裂解收获粗提液
        </text>

        {/* Arrow down to Benzonase */}
        <line
          x1="136"
          y1="183"
          x2="136"
          y2="201"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#aav-iodixanol-gradient-arrow-muted)"
        />

        {/* Benzonase box */}
        <rect
          x="26"
          y="203"
          width="220"
          height="44"
          rx="6"
          fill="var(--brand-color-warning)"
          fillOpacity="0.14"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.1"
        />
        <text x="136" y="221" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          Benzonase 核酸酶消化
        </text>
        <text x="136" y="237" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          去除游离质粒 DNA 与宿主核酸
        </text>

        {/* Transfer path from Benzonase up to top of ultracentrifuge tube */}
        <path
          d="M 246 225 L 274 225 L 274 44 L 328 44"
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
          strokeDasharray="3 2"
          markerEnd="url(#aav-iodixanol-gradient-arrow-primary)"
        />
        <text x="281" y="56" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          上样
        </text>

        {/* Heat-seal tube neck */}
        <path
          d="M 352 46 L 352 38 L 384 38 L 384 46"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.3"
        />

        {/* Ultracentrifuge tube interior layers */}
        <g clipPath="url(#aav-iodixanol-gradient-tube-clip)">
          {/* 15% layer */}
          <rect x="334" y="48" width="68" height="44" fill="var(--brand-color-bg-container)" />
          <rect
            x="334"
            y="48"
            width="68"
            height="44"
            fill="var(--brand-color-primary)"
            fillOpacity="0.14"
          />
          <text x="368" y="68" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            15%
          </text>
          <text x="368" y="81" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
            1 M NaCl
          </text>

          {/* 25% layer */}
          <rect x="334" y="92" width="68" height="42" fill="var(--brand-color-bg-container)" />
          <rect
            x="334"
            y="92"
            width="68"
            height="42"
            fill="var(--brand-color-warning)"
            fillOpacity="0.14"
          />
          <text x="368" y="116" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            25%
          </text>

          {/* 40% layer */}
          <rect x="334" y="134" width="68" height="46" fill="var(--brand-color-bg-container)" />
          <rect
            x="334"
            y="134"
            width="68"
            height="46"
            fill="var(--brand-color-primary)"
            fillOpacity="0.18"
          />
          <text x="368" y="160" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            40%
          </text>

          {/* 60% layer */}
          <rect x="334" y="180" width="68" height="50" fill="var(--brand-color-bg-container)" />
          <rect
            x="334"
            y="180"
            width="68"
            height="50"
            fill="var(--brand-color-success)"
            fillOpacity="0.24"
          />
          <text x="368" y="207" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            60%
          </text>

          {/* 25%-40% empty capsid band */}
          <rect
            x="334"
            y="130"
            width="68"
            height="8"
            fill="var(--brand-color-warning)"
            fillOpacity="0.24"
          />
          <polygon
            points={hexPoints(347, 134, 3.6)}
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-warning)"
            strokeWidth="1"
          />
          <polygon
            points={hexPoints(361, 134, 3.6)}
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-warning)"
            strokeWidth="1"
          />
          <polygon
            points={hexPoints(375, 134, 3.6)}
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-warning)"
            strokeWidth="1"
          />
          <polygon
            points={hexPoints(389, 134, 3.6)}
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-warning)"
            strokeWidth="1"
          />

          {/* 40%-60% full capsid band */}
          <rect
            x="334"
            y="175"
            width="68"
            height="10"
            fill="var(--brand-color-primary)"
            fillOpacity="0.24"
          />
          <polygon
            points={hexPoints(347, 180, 3.8)}
            fill="var(--brand-color-primary)"
            stroke="var(--brand-color-text)"
            strokeWidth="0.6"
          />
          <polygon
            points={hexPoints(361, 180, 3.8)}
            fill="var(--brand-color-primary)"
            stroke="var(--brand-color-text)"
            strokeWidth="0.6"
          />
          <polygon
            points={hexPoints(375, 180, 3.8)}
            fill="var(--brand-color-primary)"
            stroke="var(--brand-color-text)"
            strokeWidth="0.6"
          />
          <polygon
            points={hexPoints(389, 180, 3.8)}
            fill="var(--brand-color-primary)"
            stroke="var(--brand-color-text)"
            strokeWidth="0.6"
          />
        </g>

        {/* Tube outer contour */}
        <path
          d="M 334 46 L 402 46 L 402 194 A 34 34 0 0 1 334 194 Z"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
        />

        {/* Side-wall puncture syringe needle (bevel facing up into 40%-60% band) */}
        <line
          x1="289"
          y1="196"
          x2="345"
          y2="180"
          stroke="var(--brand-color-text)"
          strokeWidth="2.4"
        />
        {/* Bevel-up tip detail */}
        <polygon
          points="343,178.5 352,177.8 345,181.5"
          fill="var(--brand-color-text)"
        />
        {/* Hub */}
        <rect
          x="281"
          y="194"
          width="9"
          height="5"
          rx="1"
          transform="rotate(-16 285.5 196.5)"
          fill="var(--brand-color-primary)"
          fillOpacity="0.24"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text x="307" y="213" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          斜面朝上
        </text>
        <text x="307" y="224" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          侧壁穿刺
        </text>

        {/* Tube caption */}
        <text x="368" y="244" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          碘克沙醇阶梯梯度
        </text>

        {/* Callout 1: 15% layer */}
        <line x1="402" y1="68" x2="426" y2="68" stroke="var(--brand-color-border)" strokeWidth="1.1" />
        <circle cx="402" cy="68" r="2.2" fill="var(--brand-color-text-secondary)" />
        <rect
          x="426"
          y="48"
          width="310"
          height="40"
          rx="5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="438" y="64" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          15% 层（含 1 M NaCl）
        </text>
        <text x="438" y="79" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          高盐破坏静电聚集，解离宿主杂蛋白
        </text>

        {/* Callout 2: 25%-40% Empty capsids */}
        <line x1="402" y1="134" x2="426" y2="125" stroke="var(--brand-color-warning)" strokeWidth="1.1" />
        <circle cx="402" cy="134" r="2.4" fill="var(--brand-color-warning)" />
        <rect
          x="426"
          y="102"
          width="310"
          height="46"
          rx="5"
          fill="var(--brand-color-warning)"
          fillOpacity="0.14"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.1"
        />
        <text x="438" y="121" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          25%–40% 界面：空壳病毒与杂蛋白
        </text>
        <text x="438" y="137" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          Empty Capsids — 密度较低，严格弃除！
        </text>

        {/* Callout 3: 40%-60% Full capsids */}
        <line x1="402" y1="180" x2="426" y2="184" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
        <circle cx="402" cy="180" r="2.5" fill="var(--brand-color-primary)" />
        <rect
          x="426"
          y="159"
          width="310"
          height="48"
          rx="5"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
        />
        <text x="438" y="178" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          40%–60% 界面：高纯度实心完整 rAAV
        </text>
        <text x="438" y="195" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          Full Capsids ← 侧壁穿刺斜面朝上精准抽取
        </text>

        {/* Arrow down to ultrafiltration callout */}
        <line
          x1="581"
          y1="207"
          x2="581"
          y2="221"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
          markerEnd="url(#aav-iodixanol-gradient-arrow-primary)"
        />

        {/* Ultrafiltration callout */}
        <rect
          x="426"
          y="223"
          width="310"
          height="38"
          rx="5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
          strokeDasharray="4 2"
        />
        <text x="581" y="239" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          100 kDa 超滤置换缓冲液
        </text>
        <text x="581" y="253" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          PBS + 0.001% Pluronic F-68 防粘壁
        </text>
      </svg>
    ),
  },
  {
    id: 'lnp-microfluidic-mixing',
    title: 'LNP 微流控交错人字形通道双相混合与自组装机理',
    subtitle: 'pH 4.0 水相与脂质醇相 3:1 快速混沌混合、静电包封与 pH 7.4 透析中和',
    caption:
      '在低于可电离脂质 pKa (~6.2) 的 pH 4.0 条件下，带正电的可电离脂质静电包裹带负电的修饰 mRNA；随后透析置换至 pH 7.4 PBS 得到表面电中性低毒性核-壳 LNP（粒径 60–120 nm，PDI < 0.20，包封率 > 90%）。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="LNP 微流控交错人字形通道双相混合示意图：左侧为 pH 4.0 mRNA 水相与四组分脂质醇相以 3:1 流入，中间为人字形混沌混合通道静电自组装，右侧为透析置换至 pH 7.4 PBS 后形成中性核-壳 LNP 纳米颗粒与质控指标。"
      >
        <defs>
          <clipPath id="lnp-microfluidic-mixing-channel-clip">
            <rect x="284" y="109" width="194" height="44" />
          </clipPath>
          <marker
            id="lnp-microfluidic-mixing-arrow-primary"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-primary)" />
          </marker>
        </defs>

        {/* Background panel */}
        <rect
          x="8"
          y="8"
          width="744"
          height="264"
          rx="8"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />

        {/* Top inlet box: Aqueous phase */}
        <rect
          x="22"
          y="40"
          width="186"
          height="66"
          rx="6"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
        />
        <text x="32" y="59" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          水相进口（3 份体积）
        </text>
        <text x="32" y="76" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          修饰 mRNA（磷酸骨架带负电 -）
        </text>
        <text x="32" y="92" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          50 mM 柠檬酸盐缓冲液 (pH 4.0)
        </text>

        {/* Flow ratio pill */}
        <rect
          x="50"
          y="120"
          width="130"
          height="22"
          rx="11"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="115" y="134.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          流速比 FRR = 3 : 1
        </text>

        {/* Bottom inlet box: Ethanol phase */}
        <rect
          x="22"
          y="156"
          width="186"
          height="78"
          rx="6"
          fill="var(--brand-color-warning)"
          fillOpacity="0.14"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.2"
        />
        <text x="32" y="175" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          醇相进口（1 份体积）
        </text>
        <text x="32" y="191" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          可电离脂质（pKa ~6.2）
        </text>
        <text x="32" y="206" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          + DSPC + 胆固醇
        </text>
        <text x="32" y="221" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          + DMG-PEG2000 乙醇溶液
        </text>

        {/* Microfluidic chip outer housing */}
        <text x="361" y="54" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9" fontWeight="400">
          3:1 流速比快速混沌混合 · 低剪切力
        </text>
        <rect
          x="244"
          y="64"
          width="234"
          height="130"
          rx="8"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        <text x="361" y="83" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          交错人字形微流控混合通道（SHM）
        </text>

        {/* Inlet curved channels feeding Y-junction */}
        <path
          d="M 208 73 C 242 73, 250 119, 286 119"
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="15"
          strokeOpacity="0.22"
        />
        <path
          d="M 208 73 C 242 73, 250 119, 286 119"
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
          markerEnd="url(#lnp-microfluidic-mixing-arrow-primary)"
        />
        <path
          d="M 208 195 C 242 195, 250 143, 286 143"
          fill="none"
          stroke="var(--brand-color-warning)"
          strokeWidth="11"
          strokeOpacity="0.22"
        />
        <path
          d="M 208 195 C 242 195, 250 143, 286 143"
          fill="none"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.2"
        />

        {/* Mixing channel interior */}
        <g clipPath="url(#lnp-microfluidic-mixing-channel-clip)">
          {/* Initial unmixed two-stream region */}
          <rect x="284" y="109" width="60" height="26" fill="var(--brand-color-primary)" fillOpacity="0.16" />
          <rect x="284" y="135" width="60" height="18" fill="var(--brand-color-warning)" fillOpacity="0.18" />
          {/* Transitional mixing region */}
          <rect x="344" y="109" width="64" height="44" fill="var(--brand-color-primary)" fillOpacity="0.14" />
          {/* Mixed region */}
          <rect x="408" y="109" width="70" height="44" fill="var(--brand-color-success)" fillOpacity="0.20" />

          {/* Staggered herringbone chevron grooves */}
          <polyline points="296,109 306,125 296,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />
          <polyline points="318,109 328,137 318,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />
          <polyline points="340,109 350,124 340,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />
          <polyline points="362,109 372,138 362,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />
          <polyline points="384,109 394,125 384,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />
          <polyline points="406,109 416,137 406,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />
          <polyline points="428,109 438,125 428,153" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1" strokeOpacity="0.55" />

          {/* Tiny mRNA waves & emerging self-assembled proto-LNPs */}
          <path d="M 290 120 q 4 -3 8 0 t 8 0" fill="none" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
          <circle cx="300" cy="143" r="2.2" fill="var(--brand-color-warning)" />
          <circle cx="322" cy="142" r="2.2" fill="var(--brand-color-warning)" />
          <circle cx="366" cy="131" r="4.5" fill="var(--brand-color-primary)" fillOpacity="0.22" stroke="var(--brand-color-primary)" strokeWidth="0.9" />
          <circle cx="394" cy="128" r="5.5" fill="var(--brand-color-success)" fillOpacity="0.24" stroke="var(--brand-color-primary)" strokeWidth="1" />
          <circle cx="436" cy="131" r="6.5" fill="var(--brand-color-success)" fillOpacity="0.24" stroke="var(--brand-color-primary)" strokeWidth="1.1" />
          <circle cx="436" cy="131" r="2.2" fill="var(--brand-color-warning)" />
          <circle cx="460" cy="131" r="7" fill="var(--brand-color-success)" fillOpacity="0.24" stroke="var(--brand-color-primary)" strokeWidth="1.1" />
          <circle cx="460" cy="131" r="2.4" fill="var(--brand-color-warning)" />
        </g>

        {/* Channel outline */}
        <rect
          x="284"
          y="109"
          width="194"
          height="44"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.3"
        />

        {/* Charge annotations inside chip */}
        <text x="310" y="176" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          未混合层流
        </text>
        <text x="380" y="176" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          人字形涡流折叠
        </text>
        <text x="448" y="176" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8" fontWeight="500">
          静电自组装
        </text>

        {/* Mechanism callout box under chip */}
        <line x1="361" y1="194" x2="361" y2="206" stroke="var(--brand-color-primary)" strokeWidth="1" strokeDasharray="2 2" />
        <rect
          x="244"
          y="206"
          width="234"
          height="52"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
        />
        <text x="361" y="223" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          pH 4.0（&lt; pKa ~6.2）：质子化正电
        </text>
        <text x="361" y="238" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          可电离脂质(+) 静电包裹负电 mRNA(-)
        </text>
        <text x="361" y="251" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          快速降低醇相极性驱动核-壳自组装
        </text>

        {/* Dialysis outlet arrow */}
        <line
          x1="478"
          y1="131"
          x2="516"
          y2="131"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.4"
          markerEnd="url(#lnp-microfluidic-mixing-arrow-primary)"
        />
        <text x="497" y="116" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          透析置换
        </text>
        <text x="497" y="149" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          pH 7.4 PBS
        </text>

        {/* Right card: Core-shell neutral LNP */}
        <rect
          x="520"
          y="40"
          width="218"
          height="218"
          rx="8"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        <text x="629" y="59" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          核-壳结构中性 LNP 纳米颗粒
        </text>

        {/* Outer PEG corona whiskers */}
        <g stroke="var(--brand-color-success)" strokeWidth="1.2" strokeLinecap="round">
          <line x1="629" y1="87" x2="629" y2="79" />
          <line x1="646" y1="90" x2="650" y2="83" />
          <line x1="660" y1="100" x2="666" y2="94" />
          <line x1="669" y1="115" x2="677" y2="112" />
          <line x1="670" y1="131" x2="678" y2="131" />
          <line x1="666" y1="147" x2="674" y2="151" />
          <line x1="656" y1="160" x2="662" y2="167" />
          <line x1="642" y1="168" x2="645" y2="176" />
          <line x1="629" y1="170" x2="629" y2="178" />
          <line x1="615" y1="168" x2="612" y2="176" />
          <line x1="601" y1="160" x2="595" y2="167" />
          <line x1="592" y1="147" x2="584" y2="151" />
          <line x1="588" y1="131" x2="580" y2="131" />
          <line x1="589" y1="115" x2="581" y2="112" />
          <line x1="598" y1="100" x2="592" y2="94" />
          <line x1="612" y1="90" x2="608" y2="83" />
        </g>

        {/* Outer shell */}
        <circle
          cx="629"
          cy="128"
          r="40"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="2.2"
        />
        {/* Inner hydrophobic core */}
        <circle
          cx="629"
          cy="128"
          r="30"
          fill="var(--brand-color-warning)"
          fillOpacity="0.16"
          stroke="var(--brand-color-warning)"
          strokeWidth="1"
          strokeDasharray="3 2"
        />

        {/* Neutral surface polar head dots */}
        <circle cx="629" cy="88" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="657" cy="100" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="669" cy="128" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="657" cy="156" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="629" cy="168" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="601" cy="156" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="589" cy="128" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="601" cy="100" r="2.2" fill="var(--brand-color-primary)" />

        {/* Inverted micelle pockets with encapsulated mRNA strands */}
        <circle cx="617" cy="121" r="9.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <path d="M 611 121 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.2" />

        <circle cx="641" cy="121" r="9.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <path d="M 635 121 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.2" />

        <circle cx="629" cy="141" r="9.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <path d="M 623 141 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.2" />

        {/* Compact legend */}
        <circle cx="578" cy="190" r="3" fill="var(--brand-color-success)" />
        <text x="585" y="193" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          PEG 外冠
        </text>
        <path d="M 638 190 q 3 -3 6 0 t 6 0" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.2" />
        <text x="655" y="193" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          包封 mRNA
        </text>

        {/* Bottom QC strip */}
        <rect
          x="532"
          y="204"
          width="194"
          height="42"
          rx="5"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-success)"
          strokeWidth="1"
        />
        <text x="629" y="221" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          粒径 60–120 nm · PDI &lt; 0.20
        </text>
        <text x="629" y="237" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          RiboGreen 包封率 &gt; 90% · 低毒性
        </text>
      </svg>
    ),
  },
  {
    id: 'spatial-visium-capture',
    title: '空间转录组组织冷冻切片透化与空间条形码原位捕获',
    subtitle: '冰冻/FFPE 组织切片受控透化释放 mRNA 并保留原始 (X, Y) 空间坐标',
    caption:
      '优化透化时间窗口以充分释放胞内 mRNA 同时避免横向扩散串位；载玻片阵列化探针由 TruSeq Read1、Spatial Barcode (X,Y)、UMI 与 Oligo(dT)/杂交探针组成，建议组织 RIN ≥ 7 或 DV200 ≥ 50%。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="空间转录组组织透化与原位捕获示意图：左侧剖面图自上而下展示组织切片、受控垂直透化释放与载玻片阵列空间条形码捕获点，右侧放大展示单个空间探针结构及 RIN/DV200 质控要求。"
      >
        <defs>
          <marker
            id="spatial-visium-capture-arrow-primary"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-primary)" />
          </marker>
          <marker
            id="spatial-visium-capture-arrow-warning"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-warning)" />
          </marker>
          <marker
            id="spatial-visium-capture-arrow-error"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-error)" />
          </marker>
        </defs>

        {/* Background panel */}
        <rect
          x="8"
          y="8"
          width="744"
          height="264"
          rx="8"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />

        {/* Top tissue header */}
        <text x="28" y="29" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
          ① 冰冻 / FFPE 组织薄切片（异戊烷速冻防冰晶）
        </text>

        {/* Tissue cross-section slab */}
        <rect
          x="28"
          y="38"
          width="464"
          height="64"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />

        {/* Region A cells */}
        <circle cx="88" cy="64" r="11" fill="var(--brand-color-primary)" fillOpacity="0.16" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <circle cx="88" cy="64" r="3.5" fill="var(--brand-color-primary)" fillOpacity="0.24" />
        <circle cx="114" cy="59" r="12" fill="var(--brand-color-primary)" fillOpacity="0.18" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <circle cx="114" cy="59" r="3.8" fill="var(--brand-color-primary)" fillOpacity="0.24" />
        <circle cx="136" cy="69" r="10.5" fill="var(--brand-color-primary)" fillOpacity="0.16" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <circle cx="136" cy="69" r="3.4" fill="var(--brand-color-primary)" fillOpacity="0.24" />
        <text x="112" y="94" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          细胞邻域 A
        </text>

        {/* Region B cells */}
        <circle cx="236" cy="65" r="11" fill="var(--brand-color-warning)" fillOpacity="0.18" stroke="var(--brand-color-warning)" strokeWidth="1" />
        <circle cx="236" cy="65" r="3.5" fill="var(--brand-color-warning)" fillOpacity="0.24" />
        <circle cx="262" cy="58" r="12" fill="var(--brand-color-warning)" fillOpacity="0.20" stroke="var(--brand-color-warning)" strokeWidth="1" />
        <circle cx="262" cy="58" r="3.8" fill="var(--brand-color-warning)" fillOpacity="0.24" />
        <circle cx="286" cy="68" r="10.5" fill="var(--brand-color-warning)" fillOpacity="0.18" stroke="var(--brand-color-warning)" strokeWidth="1" />
        <circle cx="286" cy="68" r="3.4" fill="var(--brand-color-warning)" fillOpacity="0.24" />
        <text x="261" y="94" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          细胞邻域 B
        </text>

        {/* Region C cells */}
        <circle cx="384" cy="64" r="11" fill="var(--brand-color-error)" fillOpacity="0.16" stroke="var(--brand-color-error)" strokeWidth="1" />
        <circle cx="384" cy="64" r="3.5" fill="var(--brand-color-error)" fillOpacity="0.24" />
        <circle cx="410" cy="59" r="12" fill="var(--brand-color-error)" fillOpacity="0.18" stroke="var(--brand-color-error)" strokeWidth="1" />
        <circle cx="410" cy="59" r="3.8" fill="var(--brand-color-error)" fillOpacity="0.24" />
        <circle cx="434" cy="68" r="10.5" fill="var(--brand-color-error)" fillOpacity="0.16" stroke="var(--brand-color-error)" strokeWidth="1" />
        <circle cx="434" cy="68" r="3.4" fill="var(--brand-color-error)" fillOpacity="0.24" />
        <text x="410" y="94" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          细胞邻域 C
        </text>

        {/* Middle permeabilization zone label */}
        <text x="28" y="128" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          ② 透化酶
        </text>
        <text x="28" y="142" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          最佳时间窗
        </text>

        {/* Vertical controlled mRNA release arrows + dashed spatial lane guides */}
        <line x1="112" y1="102" x2="112" y2="162" stroke="var(--brand-color-primary)" strokeWidth="1.4" strokeDasharray="3 2" markerEnd="url(#spatial-visium-capture-arrow-primary)" />
        <path d="M 96 116 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-primary)" strokeWidth="1.1" />
        <path d="M 118 134 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-primary)" strokeWidth="1.1" />

        <line x1="261" y1="102" x2="261" y2="162" stroke="var(--brand-color-warning)" strokeWidth="1.4" strokeDasharray="3 2" markerEnd="url(#spatial-visium-capture-arrow-warning)" />
        <path d="M 244 118 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-warning)" strokeWidth="1.1" />
        <path d="M 268 134 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-warning)" strokeWidth="1.1" />

        <line x1="410" y1="102" x2="410" y2="162" stroke="var(--brand-color-error)" strokeWidth="1.4" strokeDasharray="3 2" markerEnd="url(#spatial-visium-capture-arrow-error)" />
        <path d="M 392 117 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-error)" strokeWidth="1.1" />
        <path d="M 417 134 q 3 -4 6 0 t 6 0" fill="none" stroke="var(--brand-color-error)" strokeWidth="1.1" />

        {/* Blocked lateral diffusion indicators between regions */}
        <line x1="164" y1="130" x2="208" y2="130" stroke="var(--brand-color-error)" strokeWidth="1" strokeDasharray="2 2" strokeOpacity="0.6" />
        <line x1="181" y1="125" x2="191" y2="135" stroke="var(--brand-color-error)" strokeWidth="1.4" />
        <line x1="191" y1="125" x2="181" y2="135" stroke="var(--brand-color-error)" strokeWidth="1.4" />
        <text x="186" y="148" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          防横向扩散串位
        </text>

        <line x1="312" y1="130" x2="358" y2="130" stroke="var(--brand-color-error)" strokeWidth="1" strokeDasharray="2 2" strokeOpacity="0.6" />
        <line x1="330" y1="125" x2="340" y2="135" stroke="var(--brand-color-error)" strokeWidth="1.4" />
        <line x1="340" y1="125" x2="330" y2="135" stroke="var(--brand-color-error)" strokeWidth="1.4" />
        <text x="335" y="148" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          防过度透化失真
        </text>

        {/* Capture probes anchored on spots */}
        {[
          { cx: 112, color: 'var(--brand-color-primary)', label: 'Spot (X₁, Y₁)' },
          { cx: 261, color: 'var(--brand-color-warning)', label: 'Spot (X₂, Y₂)' },
          { cx: 410, color: 'var(--brand-color-error)', label: 'Spot (X₃, Y₃)' },
        ].map((spot) => (
          <g key={spot.label}>
            {[-28, -14, 0, 14, 28].map((dx) => (
              <g key={dx}>
                <line
                  x1={spot.cx + dx}
                  y1="192"
                  x2={spot.cx + dx}
                  y2="170"
                  stroke={spot.color}
                  strokeWidth="1.4"
                />
                <circle cx={spot.cx + dx} cy="169" r="2" fill={spot.color} />
              </g>
            ))}
            <rect
              x={spot.cx - 46}
              y="191"
              width="92"
              height="8"
              rx="3"
              fill={spot.color}
              fillOpacity="0.24"
              stroke={spot.color}
              strokeWidth="1"
            />
            <text
              x={spot.cx}
              y="243"
              textAnchor="middle"
              fill="var(--brand-color-text)"
              fontSize="9"
              fontWeight="500"
            >
              {spot.label}
            </text>
          </g>
        ))}

        {/* Glass slide base */}
        <rect
          x="28"
          y="199"
          width="464"
          height="28"
          rx="4"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        <text x="260" y="217" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">
          空间转录组载玻片捕获区（阵列化 Barcoded Spots · X,Y 坐标索引）
        </text>

        {/* Bottom caption under slide */}
        <text x="260" y="261" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          ③ 原位杂交捕获 poly(A) mRNA 并锁定细胞邻域空间位置
        </text>

        {/* Dashed zoom lines connecting Spot C probe to magnified inset */}
        <line
          x1="456"
          y1="176"
          x2="532"
          y2="40"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="0.9"
          strokeDasharray="3 3"
          strokeOpacity="0.55"
        />
        <line
          x1="456"
          y1="196"
          x2="532"
          y2="196"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="0.9"
          strokeDasharray="3 3"
          strokeOpacity="0.55"
        />

        {/* Right magnified probe card */}
        <rect
          x="532"
          y="38"
          width="206"
          height="160"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        <text x="635" y="56" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          单个空间捕获探针结构
        </text>

        {/* Domain 1: Oligo(dT) / Hybridization probe */}
        <rect
          x="551"
          y="67"
          width="168"
          height="22"
          rx="4"
          fill="var(--brand-color-primary)"
          fillOpacity="0.18"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text x="635" y="81.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          Oligo(dT) / 杂交探针
        </text>
        <line x1="635" y1="89" x2="635" y2="95" stroke="var(--brand-color-text-secondary)" strokeWidth="1" />

        {/* Domain 2: UMI */}
        <rect
          x="551"
          y="95"
          width="168"
          height="22"
          rx="4"
          fill="var(--brand-color-warning)"
          fillOpacity="0.16"
          stroke="var(--brand-color-warning)"
          strokeWidth="1"
        />
        <text x="635" y="109.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          UMI（分子唯一标签）
        </text>
        <line x1="635" y1="117" x2="635" y2="123" stroke="var(--brand-color-text-secondary)" strokeWidth="1" />

        {/* Domain 3: Spatial Barcode (X,Y) */}
        <rect
          x="551"
          y="123"
          width="168"
          height="22"
          rx="4"
          fill="var(--brand-color-success)"
          fillOpacity="0.18"
          stroke="var(--brand-color-success)"
          strokeWidth="1"
        />
        <text x="635" y="137.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          Spatial Barcode (X,Y 坐标)
        </text>
        <line x1="635" y1="145" x2="635" y2="151" stroke="var(--brand-color-text-secondary)" strokeWidth="1" />

        {/* Domain 4: TruSeq Read1 */}
        <rect
          x="551"
          y="151"
          width="168"
          height="22"
          rx="4"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="635" y="165.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          TruSeq Read1 测序接头
        </text>

        {/* Glass anchor surface */}
        <rect x="551" y="177" width="168" height="4" rx="2" fill="var(--brand-color-hairline)" />
        <text x="635" y="191" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          玻片表面固定端
        </text>

        {/* Tissue QC card */}
        <rect
          x="532"
          y="208"
          width="206"
          height="50"
          rx="6"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-success)"
          strokeWidth="1"
        />
        <text x="635" y="227" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          组织样本 RNA 质控门槛
        </text>
        <text x="635" y="244" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="500">
          RIN ≥ 7 · DV200 ≥ 50%
        </text>
      </svg>
    ),
  },
  {
    id: 'perturb-seq-ddpcr',
    title: '低 MOI 单细胞 CRISPR 扰动（Perturb-seq）与 ddPCR 微滴泊松定量',
    subtitle: 'MOI ≤ 0.3 保证单一 sgRNA 扰动共捕获，与 20,000 微滴免标曲泊松绝对定量',
    caption:
      '左侧展示 Perturb-seq 在 MOI ≤ 0.3 泊松分布下使 >85% 阳性细胞仅携带单一 sgRNA 并共捕获转录组 mRNA；右侧展示 ddPCR 阳性微滴簇 (FAM⁺) 与阴性本底簇分离，代入 λ = -ln(1 - p) 换算绝对拷贝数 copies/μL。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="低 MOI 单细胞 CRISPR 扰动与 ddPCR 微滴泊松定量示意图：左侧展示 Perturb-seq MOI ≤ 0.3 感染后泊松拷贝分布与微滴共捕获，右侧展示 ddPCR 20,000 微滴 FAM 荧光分群散点图与泊松方程 λ = -ln(1 - p)。"
      >
        <defs>
          <marker
            id="perturb-seq-ddpcr-arrow-primary"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-primary)" />
          </marker>
          <marker
            id="perturb-seq-ddpcr-arrow-muted"
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 1 1 L 7 4 L 1 7 Z" fill="var(--brand-color-text-secondary)" />
          </marker>
        </defs>

        {/* Background panel */}
        <rect
          x="8"
          y="8"
          width="744"
          height="264"
          rx="8"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />

        {/* Vertical divider */}
        <line
          x1="380"
          y1="20"
          x2="380"
          y2="258"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* LEFT PANEL: Perturb-seq */}
        <text x="24" y="29" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
          Perturb-seq：低 MOI ≤ 0.3 泊松单拷贝法则
        </text>

        {/* Step 1: Lentiviral sgRNA pool */}
        <rect
          x="24"
          y="44"
          width="96"
          height="78"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <polygon points={hexPoints(50, 66, 7)} fill="var(--brand-color-primary)" fillOpacity="0.18" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <polygon points={hexPoints(72, 60, 7)} fill="var(--brand-color-warning)" fillOpacity="0.20" stroke="var(--brand-color-warning)" strokeWidth="1" />
        <polygon points={hexPoints(94, 68, 7)} fill="var(--brand-color-success)" fillOpacity="0.20" stroke="var(--brand-color-success)" strokeWidth="1" />
        <text x="72" y="94" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          慢病毒 sgRNA 池
        </text>
        <text x="72" y="109" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          MOI ≤ 0.3 感染
        </text>

        {/* Arrow 1 -> 2 */}
        <line
          x1="120"
          y1="83"
          x2="136"
          y2="83"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#perturb-seq-ddpcr-arrow-muted)"
        />

        {/* Step 2: Single copy cell pool */}
        <rect
          x="138"
          y="44"
          width="102"
          height="78"
          rx="6"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
        />
        {/* 5 illustrative cells: 3 empty, 2 carrying 1 sgRNA dot */}
        <circle cx="156" cy="64" r="6.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-border)" strokeWidth="1" />
        <circle cx="177" cy="61" r="6.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1.1" />
        <circle cx="177" cy="61" r="2.2" fill="var(--brand-color-primary)" />
        <circle cx="198" cy="64" r="6.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-border)" strokeWidth="1" />
        <circle cx="219" cy="61" r="6.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-border)" strokeWidth="1" />
        <circle cx="189" cy="76" r="6.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-warning)" strokeWidth="1.1" />
        <circle cx="189" cy="76" r="2.2" fill="var(--brand-color-warning)" />

        <text x="189" y="96" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          &gt;85% 阳性细胞
        </text>
        <text x="189" y="110" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          仅含单一 sgRNA
        </text>

        {/* Arrow 2 -> 3 */}
        <line
          x1="240"
          y1="83"
          x2="255"
          y2="83"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
          markerEnd="url(#perturb-seq-ddpcr-arrow-primary)"
        />

        {/* Step 3: Droplet barcoding co-capture */}
        <rect
          x="257"
          y="44"
          width="109"
          height="78"
          rx="6"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-success)"
          strokeWidth="1.1"
        />
        <circle
          cx="311.5"
          cy="67"
          r="15"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
        />
        <circle cx="305" cy="67" r="4.5" fill="var(--brand-color-primary)" fillOpacity="0.22" stroke="var(--brand-color-primary)" strokeWidth="0.9" />
        <line x1="310" y1="64" x2="320" y2="61" stroke="var(--brand-color-text)" strokeWidth="1.2" />
        <line x1="310" y1="70" x2="320" y2="73" stroke="var(--brand-color-warning)" strokeWidth="1.4" />
        <text x="311.5" y="95" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500">
          微滴条形码共捕获
        </text>
        <text x="311.5" y="109" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          mRNA + Capture Seq
        </text>

        {/* Bottom Poisson copy-number distribution card */}
        <rect
          x="24"
          y="136"
          width="342"
          height="122"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.1"
        />
        <text x="36" y="155" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
          MOI = 0.3 时单细胞 sgRNA 拷贝分布（泊松模型）
        </text>

        {/* Bar 0 copies: 74.1% */}
        <text x="118" y="180" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          0 拷贝（未感染）
        </text>
        <rect x="124" y="169" width="142" height="15" rx="3" fill="var(--brand-color-hairline)" />
        <text x="272" y="180" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          74.1%
        </text>

        {/* Bar 1 copy: 22.2% */}
        <text x="118" y="204" textAnchor="end" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          1 拷贝（单扰）
        </text>
        <rect
          x="124"
          y="193"
          width="43"
          height="15"
          rx="3"
          fill="var(--brand-color-primary)"
          fillOpacity="0.24"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text x="174" y="204" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500">
          22.2%（占阳性细胞 86%）
        </text>

        {/* Bar >=2 copies: 3.7% */}
        <text x="118" y="228" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          ≥2 拷贝（剔除）
        </text>
        <rect
          x="124"
          y="217"
          width="8"
          height="15"
          rx="2"
          fill="var(--brand-color-error)"
          fillOpacity="0.24"
          stroke="var(--brand-color-error)"
          strokeWidth="1"
        />
        <text x="138" y="228" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          3.7%
        </text>

        <text x="195" y="248" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          同一 Cell Barcode 同步关联转录组 mRNA 与 sgRNA 身份
        </text>

        {/* RIGHT PANEL: ddPCR */}
        <text x="396" y="29" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
          ddPCR：20,000 微滴泊松绝对定量
        </text>

        {/* 1D fluorescence amplitude scatter plot card */}
        <rect
          x="396"
          y="44"
          width="340"
          height="146"
          rx="6"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.1"
        />

        {/* Plot axes */}
        <line x1="444" y1="60" x2="444" y2="166" stroke="var(--brand-color-text-secondary)" strokeWidth="1.1" />
        <line x1="444" y1="166" x2="720" y2="166" stroke="var(--brand-color-text-secondary)" strokeWidth="1.1" />

        {/* Y-axis labels */}
        <text x="438" y="64" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          FAM
        </text>
        <text x="438" y="92" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          高
        </text>
        <text x="438" y="156" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          低
        </text>

        {/* Positive cluster pill */}
        <rect
          x="452"
          y="56"
          width="116"
          height="16"
          rx="3"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-success)"
          strokeWidth="0.9"
        />
        <text x="510" y="67" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8" fontWeight="500">
          阳性微滴簇 (FAM⁺)
        </text>

        {/* Positive droplets (y = 82..102) */}
        {DDPCR_POS_DROPLETS.map(([cx, cy], idx) => (
          <circle
            key={`pos-${idx}`}
            cx={cx}
            cy={cy}
            r="2"
            fill="var(--brand-color-primary)"
            fillOpacity="0.82"
          />
        ))}

        {/* Threshold dashed line */}
        <line
          x1="444"
          y1="120"
          x2="720"
          y2="120"
          stroke="var(--brand-color-error)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        <text x="716" y="115" textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          判定阈值
        </text>

        {/* Negative cluster pill (clear gap between threshold 120 and dots 148) */}
        <rect
          x="536"
          y="125"
          width="178"
          height="16"
          rx="3"
          fill="var(--brand-color-warning)"
          fillOpacity="0.16"
          stroke="var(--brand-color-warning)"
          strokeWidth="0.9"
        />
        <text x="625" y="136" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8" fontWeight="500">
          阴性本底簇（必须保留阴性微滴！）
        </text>

        {/* Negative droplets (y = 148..160) */}
        {DDPCR_NEG_DROPLETS.map(([cx, cy], idx) => (
          <circle
            key={`neg-${idx}`}
            cx={cx}
            cy={cy}
            r="1.7"
            fill="var(--brand-color-text-secondary)"
            fillOpacity="0.52"
          />
        ))}

        {/* X-axis label */}
        <text x="582" y="181" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          微滴序号（总计 ~20,000 个纳升级微滴）
        </text>

        {/* Bottom Poisson equation & absolute quantification card */}
        <rect
          x="396"
          y="200"
          width="340"
          height="58"
          rx="6"
          fill="var(--brand-color-success)"
          fillOpacity="0.16"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.1"
        />
        <rect
          x="408"
          y="210"
          width="132"
          height="38"
          rx="4"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="474" y="227" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11.5" fontWeight="500">
          λ = -ln(1 - p)
        </text>
        <text x="474" y="241" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
          p = 阳性微滴占比
        </text>

        <line
          x1="543"
          y1="229"
          x2="561"
          y2="229"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.3"
          markerEnd="url(#perturb-seq-ddpcr-arrow-primary)"
        />

        <text x="569" y="224" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          绝对拷贝数 copies/μL
        </text>
        <text x="569" y="241" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
          无需标准曲线 · 耐受抑制物
        </text>
      </svg>
    ),
  },
];
