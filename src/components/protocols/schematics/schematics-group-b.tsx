import type { ProtocolSchematicEntry } from './schematic-types';

const FONT_STYLE = { fontFamily: 'inherit' } as const;
const TABULAR_FONT_STYLE = {
  fontFamily: 'inherit',
  fontVariantNumeric: 'tabular-nums',
} as const;

const SPR_CURVES = [
  {
    label: '100 nM',
    yEq: 96,
    strokeWidth: 2,
    opacity: 1,
    d: 'M 68 206.0 L 126 206.0 L 137.0 157.9 L 148.0 130.9 L 159.0 115.6 L 170.0 107.1 L 181.0 102.2 L 192.0 99.5 L 203.0 98.0 L 214.0 97.1 L 225.0 96.6 L 236.0 96.4 L 247.0 96.2 L 258.0 96.1 L 269.0 96.1 L 280.0 96.0 L 291.0 96.0 L 302.0 96.0 L 313.0 96.0 L 324.0 96.0 L 333.3 107.7 L 342.7 118.2 L 352.0 127.5 L 361.3 135.9 L 370.7 143.3 L 380.0 150.0 L 389.3 156.0 L 398.7 161.3 L 408.0 166.0 L 417.3 170.3 L 426.7 174.1 L 436.0 177.5 L 442 201.7 L 449 213.0 L 458 207.5 L 468 206.0 L 498 206.0',
  },
  {
    label: '50 nM',
    yEq: 112,
    strokeWidth: 1.75,
    opacity: 0.88,
    d: 'M 68 206.0 L 126 206.0 L 137.0 180.0 L 148.0 161.2 L 159.0 147.6 L 170.0 137.7 L 181.0 130.5 L 192.0 125.3 L 203.0 121.6 L 214.0 118.9 L 225.0 116.9 L 236.0 115.5 L 247.0 114.4 L 258.0 113.7 L 269.0 113.1 L 280.0 112.7 L 291.0 112.5 L 302.0 112.3 L 313.0 112.1 L 324.0 112.0 L 333.3 122.0 L 342.7 130.9 L 352.0 138.9 L 361.3 146.1 L 370.7 152.4 L 380.0 158.1 L 389.3 163.2 L 398.7 167.8 L 408.0 171.8 L 417.3 175.5 L 426.7 178.7 L 436.0 181.6 L 442 202.3 L 449 213.0 L 458 207.5 L 468 206.0 L 498 206.0',
  },
  {
    label: '25 nM',
    yEq: 135,
    strokeWidth: 1.55,
    opacity: 0.74,
    d: 'M 68 206.0 L 126 206.0 L 137.0 192.9 L 148.0 182.2 L 159.0 173.3 L 170.0 166.1 L 181.0 160.1 L 192.0 155.2 L 203.0 151.2 L 214.0 147.9 L 225.0 145.2 L 236.0 142.9 L 247.0 141.1 L 258.0 139.6 L 269.0 138.4 L 280.0 137.3 L 291.0 136.5 L 302.0 135.8 L 313.0 135.3 L 324.0 134.8 L 333.3 142.4 L 342.7 149.1 L 352.0 155.2 L 361.3 160.6 L 370.7 165.4 L 380.0 169.7 L 389.3 173.6 L 398.7 177.1 L 408.0 180.1 L 417.3 182.9 L 426.7 185.3 L 436.0 187.5 L 442 203.2 L 449 213.0 L 458 207.5 L 468 206.0 L 498 206.0',
  },
  {
    label: '12.5 nM',
    yEq: 160,
    strokeWidth: 1.4,
    opacity: 0.58,
    d: 'M 68 206.0 L 126 206.0 L 137.0 199.6 L 148.0 194.1 L 159.0 189.2 L 170.0 185.0 L 181.0 181.3 L 192.0 178.0 L 203.0 175.2 L 214.0 172.7 L 225.0 170.5 L 236.0 168.6 L 247.0 166.9 L 258.0 165.4 L 269.0 164.2 L 280.0 163.1 L 291.0 162.1 L 302.0 161.2 L 313.0 160.5 L 324.0 159.8 L 333.3 164.7 L 342.7 169.1 L 352.0 173.0 L 361.3 176.5 L 370.7 179.7 L 380.0 182.5 L 389.3 185.0 L 398.7 187.2 L 408.0 189.2 L 417.3 191.0 L 426.7 192.6 L 436.0 194.0 L 442 204.2 L 449 213.0 L 458 207.5 L 468 206.0 L 498 206.0',
  },
  {
    label: '6.25 nM',
    yEq: 180,
    strokeWidth: 1.25,
    opacity: 0.44,
    d: 'M 68 206.0 L 126 206.0 L 137.0 202.9 L 148.0 200.2 L 159.0 197.7 L 170.0 195.5 L 181.0 193.4 L 192.0 191.6 L 203.0 189.9 L 214.0 188.5 L 225.0 187.1 L 236.0 185.9 L 247.0 184.8 L 258.0 183.8 L 269.0 182.9 L 280.0 182.1 L 291.0 181.4 L 302.0 180.7 L 313.0 180.1 L 324.0 179.6 L 333.3 182.4 L 342.7 184.9 L 352.0 187.1 L 361.3 189.1 L 370.7 190.9 L 380.0 192.5 L 389.3 194.0 L 398.7 195.3 L 408.0 196.4 L 417.3 197.4 L 426.7 198.3 L 436.0 199.1 L 442 205.0 L 449 213.0 L 458 207.5 L 468 206.0 L 498 206.0',
  },
] as const;

const HOOK_EFFECT_PATH =
  'M 546.0 78.6 L 550.5 79.4 L 555.1 80.3 L 559.6 81.5 L 564.2 83.1 L 568.8 85.0 L 573.3 87.5 L 577.9 90.6 L 582.4 94.4 L 587.0 99.1 L 591.5 104.7 L 596.0 111.5 L 600.6 119.4 L 605.1 128.3 L 609.7 138.1 L 614.2 148.3 L 618.8 158.4 L 623.4 167.5 L 627.9 174.9 L 632.5 179.7 L 637.0 181.4 L 641.5 179.7 L 646.1 174.9 L 650.6 167.5 L 655.2 158.4 L 659.8 148.3 L 664.3 138.1 L 668.9 128.3 L 673.4 119.4 L 678.0 111.5 L 682.5 104.7 L 687.0 99.1 L 691.6 94.4 L 696.1 90.6 L 700.7 87.5 L 705.2 85.0 L 709.8 83.1 L 714.4 81.5 L 718.9 80.3 L 723.5 79.4 L 728.0 78.6';

const ANNEXIN_Q4_DOTS = [
  [138, 172], [146, 166], [151, 178], [156, 162], [160, 170], [165, 176],
  [143, 181], [154, 184], [162, 186], [170, 168], [175, 177], [149, 171],
  [158, 174], [167, 182], [134, 179], [179, 184], [145, 160], [163, 164],
  [152, 167], [171, 173], [141, 175], [160, 180],
] as const;

const ANNEXIN_Q3_DOTS = [
  [308, 172], [318, 178], [326, 168], [334, 174], [342, 180], [348, 169],
  [355, 177], [362, 171], [370, 179], [330, 182], [345, 163], [358, 183],
  [321, 173], [339, 170], [366, 166],
] as const;

const ANNEXIN_Q2_DOTS = [
  [322, 88], [334, 79], [342, 91], [349, 75], [357, 84], [364, 72],
  [371, 89], [338, 96], [353, 94], [361, 80], [376, 77], [328, 74],
  [346, 86], [367, 93],
] as const;

const ANNEXIN_Q1_DOTS = [
  [136, 86], [149, 76], [158, 90], [166, 72], [144, 95], [172, 84], [154, 81],
] as const;

const SPONGE_DOT_OFFSETS = [
  [12, 14], [28, 14], [44, 14], [54, 14],
  [20, 28], [36, 28], [50, 28],
  [12, 42], [28, 42], [44, 42], [54, 42],
  [20, 56], [36, 56], [50, 56],
  [12, 70], [28, 70], [44, 70], [54, 70],
  [20, 84], [36, 84], [50, 84],
] as const;

const PROTEIN_BANDS = [
  { y: 112, h: 9, w: 30, label: '110' },
  { y: 136, h: 11, w: 36, label: '55' },
  { y: 164, h: 8, w: 26, label: '35' },
] as const;

export const schematicsGroupB: readonly ProtocolSchematicEntry[] = [
  {
    id: 'wb-transfer-sandwich',
    title: 'Western Blot 湿法转膜「黑胶白膜」三明治层叠与电场迁移方向',
    subtitle: 'Cathode (−) Black · SDS-PAGE Gel → PVDF/NC · Anode (+) White/Red',
    caption: '口诀「黑胶白膜」：SDS 变性蛋白带负电，由黑色负极侧向白色/红色正极侧迁移；膜面须排净气泡以防转膜白斑。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Western Blot 湿法转膜黑胶白膜三明治层叠与电场迁移方向示意图"
      >
        <defs>
          <marker
            id="wb-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-primary)" />
          </marker>
          <marker
            id="wb-arrow-warning"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-warning)" />
          </marker>
        </defs>

        {/* Outer editorial frame */}
        <rect
          x="12"
          y="10"
          width="736"
          height="260"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />

        {/* Header bar */}
        <text
          x="28"
          y="30"
          fill="var(--brand-color-text)"
          fontSize="11.5"
          fontWeight="500"
          style={FONT_STYLE}
        >
          湿法转膜三明治层叠（黑胶白膜）
        </text>
        <rect
          x="484"
          y="16"
          width="248"
          height="20"
          rx="10"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <circle cx="499" cy="26" r="3" fill="var(--brand-color-primary)" />
        <text
          x="614"
          y="29.5"
          textAnchor="middle"
          fill="var(--brand-color-text-secondary)"
          fontSize="9.5"
          fontWeight="500"
          style={TABULAR_FONT_STYLE}
        >
          冰浴 200–300 mA · 排净胶膜气泡
        </text>

        {/* Electric-field migration banner */}
        <line
          x1="108"
          y1="54"
          x2="652"
          y2="54"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.5"
          markerEnd="url(#wb-arrow-primary)"
        />
        <rect
          x="266"
          y="44"
          width="228"
          height="19"
          rx="9.5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text
          x="380"
          y="57"
          textAnchor="middle"
          fill="var(--brand-color-primary)"
          fontSize="9.5"
          fontWeight="500"
          style={FONT_STYLE}
        >
          e⁻ 负电蛋白由负极向正极迁移 →
        </text>

        {/* Tight contact seam callout */}
        <line
          x1="408"
          y1="86"
          x2="408"
          y2="94"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
        />
        <rect
          x="366"
          y="69"
          width="84"
          height="17"
          rx="8.5"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text
          x="408"
          y="80.5"
          textAnchor="middle"
          fill="var(--brand-color-primary)"
          fontSize="9"
          fontWeight="500"
          style={FONT_STYLE}
        >
          紧贴无气泡
        </text>

        {/* Electrode wire leads */}
        <path
          d="M 60 143 L 86 143"
          stroke="var(--brand-color-text)"
          strokeWidth="1.6"
        />
        <circle
          cx="54"
          cy="143"
          r="9"
          fill="var(--brand-color-text)"
          fillOpacity="0.16"
          stroke="var(--brand-color-text)"
          strokeWidth="1.2"
        />
        <text
          x="54"
          y="147.5"
          textAnchor="middle"
          fill="var(--brand-color-text)"
          fontSize="13"
          fontWeight="500"
          style={FONT_STYLE}
        >
          −
        </text>

        <path
          d="M 674 143 L 700 143"
          stroke="var(--brand-color-error)"
          strokeWidth="1.6"
        />
        <circle
          cx="706"
          cy="143"
          r="9"
          fill="var(--brand-color-error)"
          fillOpacity="0.16"
          stroke="var(--brand-color-error)"
          strokeWidth="1.2"
        />
        <text
          x="706"
          y="147.5"
          textAnchor="middle"
          fill="var(--brand-color-error)"
          fontSize="12"
          fontWeight="500"
          style={FONT_STYLE}
        >
          +
        </text>

        {/* Layer 1: Cathode black plate */}
        <rect
          x="86"
          y="94"
          width="42"
          height="98"
          rx="5"
          fill="var(--brand-color-text)"
          fillOpacity="0.2"
          stroke="var(--brand-color-text)"
          strokeWidth="1.4"
        />
        <text
          x="107"
          y="149"
          textAnchor="middle"
          fill="var(--brand-color-text)"
          fontSize="18"
          fontWeight="500"
          style={FONT_STYLE}
        >
          −
        </text>

        {/* Layer 2: Left Sponge */}
        <rect
          x="146"
          y="94"
          width="64"
          height="98"
          rx="4"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        {SPONGE_DOT_OFFSETS.map(([dx, dy]) => (
          <circle
            key={`sponge-l-${dx}-${dy}`}
            cx={146 + dx}
            cy={94 + dy}
            r="1.8"
            fill="var(--brand-color-text-secondary)"
            fillOpacity="0.4"
          />
        ))}

        {/* Layer 3: Left 3x Filter Paper */}
        {[228, 241, 254].map((xPos, idx) => (
          <rect
            key={`filter-l-${idx}`}
            x={xPos}
            y="94"
            width="9"
            height="98"
            rx="1.5"
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-text-secondary)"
            strokeWidth="1"
          />
        ))}

        {/* Layer 4: SDS-PAGE Gel */}
        <rect
          x="284"
          y="94"
          width="122"
          height="98"
          rx="4"
          fill="var(--brand-color-warning)"
          fillOpacity="0.16"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.3"
        />
        <text
          x="301"
          y="107"
          textAnchor="middle"
          fill="var(--brand-color-text-secondary)"
          fontSize="8"
          fontWeight="500"
          style={TABULAR_FONT_STYLE}
        >
          kDa
        </text>
        {PROTEIN_BANDS.map((band) => (
          <g key={`band-${band.label}`}>
            <text
              x="301"
              y={band.y + band.h - 1}
              textAnchor="middle"
              fill="var(--brand-color-text-secondary)"
              fontSize="8"
              fontWeight="400"
              style={TABULAR_FONT_STYLE}
            >
              {band.label}
            </text>
            <rect
              x="320"
              y={band.y}
              width={band.w}
              height={band.h}
              rx="3"
              fill="var(--brand-color-warning)"
              fillOpacity="0.24"
              stroke="var(--brand-color-warning)"
              strokeWidth="1"
            />
            <text
              x={320 + band.w / 2}
              y={band.y + band.h - 1.5}
              textAnchor="middle"
              fill="var(--brand-color-text)"
              fontSize="7.5"
              fontWeight="500"
              style={FONT_STYLE}
            >
              −
            </text>
            <line
              x1={322 + band.w}
              y1={band.y + band.h / 2}
              x2="404"
              y2={band.y + band.h / 2}
              stroke="var(--brand-color-warning)"
              strokeWidth="1.2"
              strokeDasharray="3 2"
              markerEnd="url(#wb-arrow-warning)"
            />
          </g>
        ))}

        {/* Highlighted zero-bubble seam */}
        <line
          x1="408"
          y1="91"
          x2="408"
          y2="195"
          stroke="var(--brand-color-primary)"
          strokeWidth="2"
          strokeDasharray="4 2"
        />

        {/* Layer 5: PVDF / NC Membrane */}
        <rect
          x="410"
          y="94"
          width="66"
          height="98"
          rx="3"
          fill="var(--brand-color-primary)"
          fillOpacity="0.16"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.4"
        />
        {PROTEIN_BANDS.map((band) => (
          <rect
            key={`mem-${band.label}`}
            x="419"
            y={band.y}
            width="48"
            height={band.h}
            rx="2.5"
            fill="var(--brand-color-primary)"
            fillOpacity="0.24"
            stroke="var(--brand-color-primary)"
            strokeWidth="1"
          />
        ))}
        <text
          x="443"
          y="186"
          textAnchor="middle"
          fill="var(--brand-color-primary)"
          fontSize="8"
          fontWeight="500"
          style={FONT_STYLE}
        >
          蛋白吸附面
        </text>

        {/* Layer 6: Right 3x Filter Paper */}
        {[494, 507, 520].map((xPos, idx) => (
          <rect
            key={`filter-r-${idx}`}
            x={xPos}
            y="94"
            width="9"
            height="98"
            rx="1.5"
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-text-secondary)"
            strokeWidth="1"
          />
        ))}

        {/* Layer 7: Right Sponge */}
        <rect
          x="550"
          y="94"
          width="64"
          height="98"
          rx="4"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />
        {SPONGE_DOT_OFFSETS.map(([dx, dy]) => (
          <circle
            key={`sponge-r-${dx}-${dy}`}
            cx={550 + dx}
            cy={94 + dy}
            r="1.8"
            fill="var(--brand-color-text-secondary)"
            fillOpacity="0.4"
          />
        ))}

        {/* Layer 8: Anode white/red plate */}
        <rect
          x="632"
          y="94"
          width="42"
          height="98"
          rx="5"
          fill="var(--brand-color-error)"
          fillOpacity="0.16"
          stroke="var(--brand-color-error)"
          strokeWidth="1.4"
        />
        <text
          x="653"
          y="149"
          textAnchor="middle"
          fill="var(--brand-color-error)"
          fontSize="18"
          fontWeight="500"
          style={FONT_STYLE}
        >
          +
        </text>

        {/* Below-layer aligned labels */}
        <g textAnchor="middle" style={FONT_STYLE}>
          <text x="107" y="211" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            负极 (−)
          </text>
          <text x="107" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            黑色夹板
          </text>

          <text x="178" y="211" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            海绵垫
          </text>
          <text x="178" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            压紧缓冲
          </text>

          <text x="247" y="211" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            3 层滤纸
          </text>
          <text x="247" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            浸润导流
          </text>

          <text x="345" y="211" fill="var(--brand-color-warning)" fontSize="9.5" fontWeight="500">
            SDS-PAGE 凝胶
          </text>
          <text x="345" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            蛋白带负电 (−)
          </text>

          <text x="443" y="211" fill="var(--brand-color-primary)" fontSize="9.5" fontWeight="500">
            PVDF / NC 膜
          </text>
          <text x="443" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            靠白/红正极
          </text>

          <text x="513" y="211" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            3 层滤纸
          </text>
          <text x="513" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            浸润导流
          </text>

          <text x="582" y="211" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            海绵垫
          </text>
          <text x="582" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            压紧缓冲
          </text>

          <text x="653" y="211" fill="var(--brand-color-error)" fontSize="9.5" fontWeight="500">
            正极 (+)
          </text>
          <text x="653" y="225" fill="var(--brand-color-text-secondary)" fontSize="8.5" fontWeight="400">
            白 / 红夹板
          </text>
        </g>

        {/* Bottom concise operational footer */}
        <rect
          x="28"
          y="239"
          width="704"
          height="22"
          rx="6"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />
        <circle cx="44" cy="250" r="2.8" fill="var(--brand-color-primary)" />
        <text
          x="52"
          y="253"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.8"
          fontWeight="400"
          style={FONT_STYLE}
        >
          PVDF 膜须甲醇预激活 1 min → 纯水漂洗 → 转膜液平衡；NC 膜直接转膜液浸润
        </text>
        <circle cx="468" cy="250" r="2.8" fill="var(--brand-color-warning)" />
        <text
          x="476"
          y="253"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.8"
          fontWeight="400"
          style={FONT_STYLE}
        >
          冰袋 + 4℃ 预冷转膜液，防发热蛋白弥散
        </text>
      </svg>
    ),
  },
  {
    id: 'spr-bli-sensorgram',
    title: 'SPR / BLI 亲和力动力学传感图谱（结合 ka / 解离 kd / 平衡 KD）',
    subtitle: 'Baseline · Association · Equilibrium · Dissociation · Regeneration',
    caption: '实时监测多浓度分析物结合与解离过程，通过全局 1:1 拟合求得 ka、kd 与平衡解离常数 KD = kd / ka。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="SPR 和 BLI 亲和力动力学传感图谱示意图"
      >
        <defs>
          <marker
            id="spr-axis-arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-text-secondary)" />
          </marker>
        </defs>

        {/* Left plot container */}
        <rect
          x="16"
          y="14"
          width="504"
          height="252"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />

        {/* Subtle alternating phase background bands */}
        <rect x="126" y="60" width="144" height="164" fill="var(--brand-color-primary)" fillOpacity="0.06" />
        <rect x="270" y="60" width="54" height="164" fill="var(--brand-color-bg-subtle)" />
        <rect x="324" y="60" width="112" height="164" fill="var(--brand-color-warning)" fillOpacity="0.06" />

        {/* Phase divider lines */}
        {[126, 270, 324, 436].map((xPos) => (
          <line
            key={`spr-div-${xPos}`}
            x1={xPos}
            y1="56"
            x2={xPos}
            y2="224"
            stroke="var(--brand-color-border)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        ))}

        {/* Phase headers */}
        <g textAnchor="middle" style={FONT_STYLE}>
          <text x="97" y="38" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            1 基线
          </text>
          <text x="97" y="51" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
            Baseline
          </text>

          <text x="198" y="38" fill="var(--brand-color-primary)" fontSize="9.5" fontWeight="500">
            2 结合相（加 [A]）
          </text>
          <text x="198" y="51" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
            斜率由 ka·[A] + kd 决定
          </text>

          <text x="297" y="38" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            3 稳态
          </text>
          <text x="297" y="51" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
            Equilibrium
          </text>

          <text x="380" y="38" fill="var(--brand-color-warning)" fontSize="9.5" fontWeight="500">
            4 解离相
          </text>
          <text x="380" y="51" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
            换缓冲液 · e⁻ᵏᵈᵗ
          </text>

          <text x="467" y="38" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500">
            5 再生
          </text>
          <text x="467" y="51" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400">
            回基线
          </text>
        </g>

        {/* Rmax dashed line */}
        <line
          x1="68"
          y1="74"
          x2="498"
          y2="74"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        <text
          x="62"
          y="77"
          textAnchor="end"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.5"
          fontWeight="500"
          style={TABULAR_FONT_STYLE}
        >
          Rmax
        </text>

        {/* Baseline 0 horizontal guide */}
        <line
          x1="68"
          y1="206"
          x2="498"
          y2="206"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />
        <text
          x="62"
          y="209"
          textAnchor="end"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.5"
          fontWeight="400"
          style={TABULAR_FONT_STYLE}
        >
          0
        </text>

        {/* Axes */}
        <line
          x1="68"
          y1="224"
          x2="68"
          y2="56"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#spr-axis-arrow)"
        />
        <line
          x1="68"
          y1="224"
          x2="502"
          y2="224"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          markerEnd="url(#spr-axis-arrow)"
        />

        {/* Multi-concentration kinetic curves */}
        {SPR_CURVES.map((curve) => (
          <path
            key={curve.label}
            d={curve.d}
            fill="none"
            stroke="var(--brand-color-primary)"
            strokeWidth={curve.strokeWidth}
            strokeOpacity={curve.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {/* Plateau concentration labels */}
        {SPR_CURVES.map((curve) => (
          <g key={`lbl-${curve.label}`}>
            <rect
              x="277"
              y={curve.yEq - 12}
              width="40"
              height="11"
              rx="3"
              fill="var(--brand-color-bg-container)"
              fillOpacity="0.92"
            />
            <text
              x="297"
              y={curve.yEq - 3.5}
              textAnchor="middle"
              fill="var(--brand-color-primary)"
              fontSize="7.6"
              fontWeight="500"
              style={TABULAR_FONT_STYLE}
            >
              {curve.label}
            </text>
          </g>
        ))}

        {/* Subtle dip callout in regeneration */}
        <text
          x="449"
          y="221"
          textAnchor="middle"
          fill="var(--brand-color-text-secondary)"
          fontSize="7.5"
          fontWeight="400"
          style={FONT_STYLE}
        >
          再生液脉冲
        </text>

        {/* Axis titles */}
        <text
          x="32"
          y="142"
          textAnchor="middle"
          fill="var(--brand-color-text)"
          fontSize="9.5"
          fontWeight="500"
          transform="rotate(-90 32 142)"
          style={FONT_STYLE}
        >
          响应值 (RU / nm 位移)
        </text>
        <text
          x="283"
          y="241"
          textAnchor="middle"
          fill="var(--brand-color-text)"
          fontSize="9.5"
          fontWeight="500"
          style={FONT_STYLE}
        >
          时间 Time (s)
        </text>
        <text
          x="283"
          y="256"
          textAnchor="middle"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.5"
          fontWeight="400"
          style={TABULAR_FONT_STYLE}
        >
          多浓度叠合：6.25 → 100 nM（全局 1:1 Langmuir 拟合）
        </text>

        {/* Right formula & QC card */}
        <rect
          x="534"
          y="14"
          width="210"
          height="252"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text
          x="550"
          y="36"
          fill="var(--brand-color-text)"
          fontSize="11"
          fontWeight="500"
          style={FONT_STYLE}
        >
          核心动力学方程
        </text>

        {/* Main equation highlight box */}
        <rect
          x="548"
          y="48"
          width="182"
          height="54"
          rx="7"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text
          x="639"
          y="73"
          textAnchor="middle"
          fill="var(--brand-color-primary)"
          fontSize="14.5"
          fontWeight="500"
          style={TABULAR_FONT_STYLE}
        >
          KD = kd / ka (M)
        </text>
        <text
          x="639"
          y="91"
          textAnchor="middle"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.5"
          fontWeight="400"
          style={TABULAR_FONT_STYLE}
        >
          ka (M⁻¹s⁻¹) · kd (s⁻¹)
        </text>

        {/* Parameter rows */}
        <g style={FONT_STYLE}>
          <rect x="548" y="114" width="32" height="16" rx="4" fill="var(--brand-color-primary)" fillOpacity="0.16" />
          <text x="564" y="125" textAnchor="middle" fill="var(--brand-color-primary)" fontSize="8.5" fontWeight="500">
            结合
          </text>
          <text x="588" y="125" fill="var(--brand-color-text)" fontSize="9" fontWeight="400">
            斜率随 [A] 升高而增大
          </text>

          <rect x="548" y="136" width="32" height="16" rx="4" fill="var(--brand-color-warning)" fillOpacity="0.18" />
          <text x="564" y="147" textAnchor="middle" fill="var(--brand-color-warning)" fontSize="8.5" fontWeight="500">
            解离
          </text>
          <text x="588" y="147" fill="var(--brand-color-text)" fontSize="9" fontWeight="400">
            指数衰减，与 [A] 无关
          </text>

          <rect x="548" y="158" width="32" height="16" rx="4" fill="var(--brand-color-success)" fillOpacity="0.18" />
          <text x="564" y="169" textAnchor="middle" fill="var(--brand-color-success)" fontSize="8.5" fontWeight="500">
            亲和
          </text>
          <text x="588" y="169" fill="var(--brand-color-text)" fontSize="9" fontWeight="400">
            KD 越小，亲和力越强
          </text>
        </g>

        <line x1="548" y1="184" x2="730" y2="184" stroke="var(--brand-color-hairline)" strokeWidth="1" />

        {/* QC box */}
        <text
          x="550"
          y="201"
          fill="var(--brand-color-warning)"
          fontSize="10"
          fontWeight="500"
          style={FONT_STYLE}
        >
          实验质控要点
        </text>
        <text
          x="550"
          y="218"
          fill="var(--brand-color-text)"
          fontSize="9"
          fontWeight="400"
          style={TABULAR_FONT_STYLE}
        >
          • Rmax 控制 30–100 RU
        </text>
        <text
          x="559"
          y="231"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.2"
          fontWeight="400"
          style={FONT_STYLE}
        >
          降低传质受限与空间位阻误差
        </text>
        <text
          x="550"
          y="246"
          fill="var(--brand-color-text)"
          fontSize="9"
          fontWeight="400"
          style={FONT_STYLE}
        >
          • 双参比扣除（通道 + 空白）
        </text>
        <text
          x="559"
          y="258"
          fill="var(--brand-color-text-secondary)"
          fontSize="8.2"
          fontWeight="400"
          style={FONT_STYLE}
        >
          消除 DMSO 折射跳变伪影
        </text>
      </svg>
    ),
  },
  {
    id: 'protac-ternary-cycle',
    title: 'PROTAC 催化三元复合物泛素化降解循环与高浓度钩状效应',
    subtitle: 'Catalytic Ubiquitin-Proteasome Degradation & High-Dose Hook Effect',
    caption: '双功能 PROTAC 桥接 POI 与 E3 连接酶催化 K48 多聚泛素化并经 26S 蛋白酶体降解；过高浓度时二元复合物占优引发钩状效应。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="PROTAC 催化三元复合物泛素化降解循环与钩状效应示意图"
      >
        <defs>
          <marker
            id="protac-arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-text-secondary)" />
          </marker>
          <marker
            id="protac-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-primary)" />
          </marker>
        </defs>

        {/* Left cycle panel */}
        <rect
          x="16"
          y="14"
          width="478"
          height="252"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text
          x="32"
          y="34"
          fill="var(--brand-color-text)"
          fontSize="11"
          fontWeight="500"
          style={FONT_STYLE}
        >
          催化泛素化降解循环（事件驱动）
        </text>

        {/* Step 1: Free PROTAC dumbbell */}
        <g>
          <rect
            x="38"
            y="84"
            width="42"
            height="22"
            rx="11"
            fill="var(--brand-color-warning)"
            fillOpacity="0.2"
            stroke="var(--brand-color-warning)"
            strokeWidth="1.2"
          />
          <text x="59" y="98" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8" fontWeight="500" style={FONT_STYLE}>
            靶配体
          </text>
          <path
            d="M 80 95 Q 88 88 96 95 T 112 95"
            fill="none"
            stroke="var(--brand-color-text-secondary)"
            strokeWidth="1.6"
          />
          <text x="96" y="83" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="7.8" fontWeight="400" style={FONT_STYLE}>
            Linker
          </text>
          <rect
            x="112"
            y="84"
            width="42"
            height="22"
            rx="11"
            fill="var(--brand-color-primary)"
            fillOpacity="0.2"
            stroke="var(--brand-color-primary)"
            strokeWidth="1.2"
          />
          <text x="133" y="98" textAnchor="middle" fill="var(--brand-color-primary)" fontSize="8" fontWeight="500" style={FONT_STYLE}>
            E3 配体
          </text>
          <text x="96" y="124" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500" style={FONT_STYLE}>
            游离 PROTAC
          </text>
          <text x="96" y="136" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="7.8" fontWeight="400" style={FONT_STYLE}>
            低剂量即可催化
          </text>
        </g>

        {/* Arrow 1 -> 2 */}
        <line
          x1="160"
          y1="95"
          x2="190"
          y2="95"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
          markerEnd="url(#protac-arrow)"
        />

        {/* Step 2: Ternary Complex */}
        <g>
          <rect
            x="194"
            y="50"
            width="152"
            height="86"
            rx="10"
            fill="var(--brand-color-primary)"
            fillOpacity="0.06"
            stroke="var(--brand-color-primary)"
            strokeWidth="1.1"
            strokeDasharray="4 3"
          />
          {/* POI */}
          <rect
            x="206"
            y="60"
            width="54"
            height="32"
            rx="8"
            fill="var(--brand-color-warning)"
            fillOpacity="0.2"
            stroke="var(--brand-color-warning)"
            strokeWidth="1.2"
          />
          <text x="233" y="74" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500" style={FONT_STYLE}>
            POI
          </text>
          <text x="233" y="86" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="7.5" fontWeight="400" style={FONT_STYLE}>
            目标蛋白
          </text>

          {/* E3 */}
          <rect
            x="280"
            y="60"
            width="54"
            height="32"
            rx="8"
            fill="var(--brand-color-primary)"
            fillOpacity="0.2"
            stroke="var(--brand-color-primary)"
            strokeWidth="1.2"
          />
          <text x="307" y="74" textAnchor="middle" fill="var(--brand-color-primary)" fontSize="9" fontWeight="500" style={FONT_STYLE}>
            E3 连接酶
          </text>
          <text x="307" y="86" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="7.2" fontWeight="400" style={FONT_STYLE}>
            CRBN / VHL
          </text>

          {/* Bridging PROTAC */}
          <line x1="233" y1="92" x2="233" y2="108" stroke="var(--brand-color-warning)" strokeWidth="1.2" />
          <line x1="307" y1="92" x2="307" y2="108" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
          <circle cx="233" cy="112" r="8" fill="var(--brand-color-warning)" fillOpacity="0.24" stroke="var(--brand-color-warning)" strokeWidth="1.1" />
          <path d="M 241 112 Q 270 120 299 112" fill="none" stroke="var(--brand-color-text-secondary)" strokeWidth="1.5" />
          <circle cx="307" cy="112" r="8" fill="var(--brand-color-primary)" fillOpacity="0.24" stroke="var(--brand-color-primary)" strokeWidth="1.1" />

          <text x="270" y="150" textAnchor="middle" fill="var(--brand-color-primary)" fontSize="9.2" fontWeight="500" style={FONT_STYLE}>
            三元复合物（POI–PROTAC–E3）
          </text>
        </g>

        {/* Arrow 2 -> 3 with MLN4924 blocker mark ① */}
        <line
          x1="348"
          y1="95"
          x2="380"
          y2="95"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
          markerEnd="url(#protac-arrow)"
        />
        <line x1="364" y1="74" x2="364" y2="87" stroke="var(--brand-color-error)" strokeWidth="1.3" />
        <line x1="358" y1="87" x2="370" y2="87" stroke="var(--brand-color-error)" strokeWidth="1.6" />
        <circle cx="364" cy="66" r="7" fill="var(--brand-color-error)" fillOpacity="0.16" stroke="var(--brand-color-error)" strokeWidth="1" />
        <text x="364" y="69" textAnchor="middle" fill="var(--brand-color-error)" fontSize="8" fontWeight="500" style={TABULAR_FONT_STYLE}>
          1
        </text>

        {/* Step 3: Poly-ubiquitination */}
        <g>
          <rect
            x="386"
            y="84"
            width="50"
            height="28"
            rx="7"
            fill="var(--brand-color-warning)"
            fillOpacity="0.2"
            stroke="var(--brand-color-warning)"
            strokeWidth="1.2"
          />
          <text x="411" y="101" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9" fontWeight="500" style={FONT_STYLE}>
            POI
          </text>
          {/* Ub chain */}
          <path d="M 436 90 L 448 77 L 463 69 L 474 82" fill="none" stroke="var(--brand-color-success)" strokeWidth="1.2" />
          {[
            [448, 77],
            [463, 69],
            [474, 82],
          ].map(([cx, cy], idx) => (
            <g key={`ub-${idx}`}>
              <circle cx={cx} cy={cy} r="8" fill="var(--brand-color-success)" fillOpacity="0.22" stroke="var(--brand-color-success)" strokeWidth="1.1" />
              <text x={cx} y={cy + 2.8} textAnchor="middle" fill="var(--brand-color-success)" fontSize="7" fontWeight="500" style={FONT_STYLE}>
                Ub
              </text>
            </g>
          ))}
          <text x="432" y="128" textAnchor="middle" fill="var(--brand-color-success)" fontSize="9" fontWeight="500" style={FONT_STYLE}>
            Ub-Ub-Ub 链修饰
          </text>
        </g>

        {/* Arrow 3 -> 4 with MG132 blocker mark ② */}
        <line
          x1="432"
          y1="136"
          x2="432"
          y2="165"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
          markerEnd="url(#protac-arrow)"
        />
        <line x1="442" y1="150" x2="455" y2="150" stroke="var(--brand-color-error)" strokeWidth="1.3" />
        <line x1="442" y1="144" x2="442" y2="156" stroke="var(--brand-color-error)" strokeWidth="1.6" />
        <circle cx="463" cy="150" r="7" fill="var(--brand-color-error)" fillOpacity="0.16" stroke="var(--brand-color-error)" strokeWidth="1" />
        <text x="463" y="153" textAnchor="middle" fill="var(--brand-color-error)" fontSize="8" fontWeight="500" style={TABULAR_FONT_STYLE}>
          2
        </text>

        {/* Step 4: 26S Proteasome */}
        <g>
          <rect
            x="352"
            y="170"
            width="60"
            height="34"
            rx="8"
            fill="var(--brand-color-error)"
            fillOpacity="0.14"
            stroke="var(--brand-color-error)"
            strokeWidth="1.2"
          />
          <line x1="364" y1="170" x2="364" y2="204" stroke="var(--brand-color-error)" strokeWidth="1" strokeOpacity="0.45" />
          <line x1="400" y1="170" x2="400" y2="204" stroke="var(--brand-color-error)" strokeWidth="1" strokeOpacity="0.45" />
          <text x="382" y="190" textAnchor="middle" fill="var(--brand-color-error)" fontSize="8.8" fontWeight="500" style={TABULAR_FONT_STYLE}>
            26S
          </text>
          {/* Degradation fragments */}
          <circle cx="426" cy="181" r="2.8" fill="var(--brand-color-warning)" fillOpacity="0.55" />
          <circle cx="436" cy="191" r="2.3" fill="var(--brand-color-warning)" fillOpacity="0.45" />
          <circle cx="445" cy="179" r="2.2" fill="var(--brand-color-warning)" fillOpacity="0.4" />
          <circle cx="454" cy="188" r="1.9" fill="var(--brand-color-warning)" fillOpacity="0.35" />
          <text x="446" y="202" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="7.8" fontWeight="400" style={FONT_STYLE}>
            多肽碎片
          </text>
          <text x="404" y="219" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.8" fontWeight="500" style={FONT_STYLE}>
            26S 蛋白酶体降解 POI
          </text>
        </g>

        {/* Catalytic recycling arrow */}
        <path
          d="M 348 187 L 108 187 Q 96 187 96 175 L 96 144"
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.4"
          strokeDasharray="4 3"
          markerEnd="url(#protac-arrow-primary)"
        />
        <rect
          x="154"
          y="177"
          width="142"
          height="19"
          rx="9.5"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text
          x="225"
          y="190"
          textAnchor="middle"
          fill="var(--brand-color-primary)"
          fontSize="8.6"
          fontWeight="500"
          style={FONT_STYLE}
        >
          PROTAC 催化释放复用
        </text>

        {/* Bottom blocker validation legend */}
        <rect
          x="30"
          y="233"
          width="450"
          height="22"
          rx="6"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />
        <circle cx="46" cy="244" r="6" fill="var(--brand-color-error)" fillOpacity="0.18" stroke="var(--brand-color-error)" strokeWidth="0.9" />
        <text x="46" y="247" textAnchor="middle" fill="var(--brand-color-error)" fontSize="7.5" fontWeight="500" style={TABULAR_FONT_STYLE}>
          1
        </text>
        <text x="57" y="247" fill="var(--brand-color-text-secondary)" fontSize="8.6" fontWeight="400" style={FONT_STYLE}>
          MLN4924 抑制 E3 Neddylation 泛素化
        </text>

        <circle cx="264" cy="244" r="6" fill="var(--brand-color-error)" fillOpacity="0.18" stroke="var(--brand-color-error)" strokeWidth="0.9" />
        <text x="264" y="247" textAnchor="middle" fill="var(--brand-color-error)" fontSize="7.5" fontWeight="500" style={TABULAR_FONT_STYLE}>
          2
        </text>
        <text x="275" y="247" fill="var(--brand-color-text-secondary)" fontSize="8.6" fontWeight="400" style={FONT_STYLE}>
          MG132 阻断 26S 蛋白酶体（救回验证）
        </text>

        {/* Right panel: Hook effect plot */}
        <rect
          x="508"
          y="14"
          width="236"
          height="252"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text
          x="522"
          y="34"
          fill="var(--brand-color-text)"
          fontSize="11"
          fontWeight="500"
          style={FONT_STYLE}
        >
          量效曲线与钩状效应
        </text>

        {/* Hook effect zone tint */}
        <rect
          x="650"
          y="54"
          width="78"
          height="146"
          fill="var(--brand-color-warning)"
          fillOpacity="0.14"
        />
        <text
          x="689"
          y="67"
          textAnchor="middle"
          fill="var(--brand-color-warning)"
          fontSize="8.5"
          fontWeight="500"
          style={FONT_STYLE}
        >
          Hook 钩状效应
        </text>

        {/* 100% baseline */}
        <line
          x1="546"
          y1="76"
          x2="728"
          y2="76"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        {/* 50% DC50 guide */}
        <line
          x1="546"
          y1="138"
          x2="610"
          y2="138"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
          strokeDasharray="2 2"
        />

        {/* Axes */}
        <line x1="546" y1="200" x2="546" y2="52" stroke="var(--brand-color-text-secondary)" strokeWidth="1.2" />
        <line x1="546" y1="200" x2="730" y2="200" stroke="var(--brand-color-text-secondary)" strokeWidth="1.2" />

        {/* Y ticks */}
        <g textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" style={TABULAR_FONT_STYLE}>
          <text x="541" y="79">100%</text>
          <text x="541" y="141">50%</text>
          <text x="541" y="203">0%</text>
        </g>

        {/* Hook curve */}
        <path
          d={HOOK_EFFECT_PATH}
          fill="none"
          stroke="var(--brand-color-primary)"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* DC50 marker */}
        <circle cx="609.7" cy="138" r="3.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1.5" />
        <text x="602" y="151" textAnchor="end" fill="var(--brand-color-text)" fontSize="8.5" fontWeight="500" style={TABULAR_FONT_STYLE}>
          DC50
        </text>

        {/* Dmax marker */}
        <circle cx="637" cy="181.4" r="3.8" fill="var(--brand-color-primary)" />
        <text x="637" y="195" textAnchor="middle" fill="var(--brand-color-primary)" fontSize="8.5" fontWeight="500" style={TABULAR_FONT_STYLE}>
          Dmax
        </text>

        {/* X-axis label */}
        <text x="637" y="216" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.8" fontWeight="500" style={FONT_STYLE}>
          log [PROTAC] 浓度 →
        </text>

        {/* Explanation footer box */}
        <rect
          x="522"
          y="225"
          width="208"
          height="32"
          rx="6"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
          strokeWidth="1"
        />
        <text x="626" y="238.5" textAnchor="middle" fill="var(--brand-color-text)" fontSize="8.2" fontWeight="500" style={FONT_STYLE}>
          高浓度：二元 POI–P 与 P–E3 占优
        </text>
        <text x="626" y="250.5" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400" style={FONT_STYLE}>
          竞争抑制有效三元复合物，降解回升
        </text>
      </svg>
    ),
  },
  {
    id: 'density-gradient-layers',
    title: 'Ficoll / Percoll 密度梯度离心分层与白膜层（PBMC）吸取示意',
    subtitle: 'Slow Layering · 400–500 × g, Decel = 0 · PBMC Buffy Coat Collection',
    caption: '1:1 PBS 稀释全血沿管壁极慢铺于 Ficoll 液面；室温缓升速且关闭刹车（Decel = 0），用巴氏吸管贴壁旋转吸取云雾状白膜层。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Ficoll 密度梯度离心分层与白膜层 PBMC 吸取示意图"
      >
        <defs>
          <clipPath id="dg-tube-left">
            <path d="M 144 68 L 212 68 L 212 192 L 185 230 Q 178 238 171 230 L 144 192 Z" />
          </clipPath>
          <clipPath id="dg-tube-right">
            <path d="M 468 68 L 536 68 L 536 192 L 509 230 Q 502 238 495 230 L 468 192 Z" />
          </clipPath>
          <marker
            id="dg-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-primary)" />
          </marker>
        </defs>

        {/* Outer frame */}
        <rect
          x="12"
          y="10"
          width="736"
          height="260"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />

        {/* Header */}
        <text x="28" y="30" fill="var(--brand-color-text)" fontSize="11.5" fontWeight="500" style={FONT_STYLE}>
          Ficoll / Percoll 密度梯度离心分层（PBMC）
        </text>
        <rect
          x="524"
          y="16"
          width="208"
          height="20"
          rx="10"
          fill="var(--brand-color-warning)"
          fillOpacity="0.16"
          stroke="var(--brand-color-warning)"
          strokeWidth="1"
        />
        <text
          x="628"
          y="29.5"
          textAnchor="middle"
          fill="var(--brand-color-warning)"
          fontSize="9.2"
          fontWeight="500"
          style={TABULAR_FONT_STYLE}
        >
          关键：刹车 Decel = 0 (OFF)
        </text>

        {/* LEFT TUBE: Pre-centrifugation */}
        <text x="178" y="54" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500" style={FONT_STYLE}>
          离心前：沿壁缓慢铺层
        </text>

        {/* Pipette dispensing gently along left wall */}
        <path
          d="M 104 58 L 146 84"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeOpacity="0.35"
        />
        <path
          d="M 104 58 L 148 86"
          stroke="var(--brand-color-error)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <circle cx="151" cy="91" r="2.2" fill="var(--brand-color-error)" fillOpacity="0.6" />

        {/* Fluid layers clipped inside left tube */}
        <g clipPath="url(#dg-tube-left)">
          {/* Upper: 1:1 PBS diluted blood */}
          <rect x="142" y="94" width="72" height="58" fill="var(--brand-color-error)" fillOpacity="0.22" />
          {/* Lower: Ficoll-Paque */}
          <rect x="142" y="152" width="72" height="86" fill="var(--brand-color-bg-subtle)" />
          {/* Sharp non-mixed interface */}
          <line x1="142" y1="152" x2="214" y2="152" stroke="var(--brand-color-primary)" strokeWidth="1.2" strokeDasharray="3 2" />
          {/* Subtle meniscus */}
          <line x1="142" y1="94" x2="214" y2="94" stroke="var(--brand-color-error)" strokeWidth="1" strokeOpacity="0.6" />
        </g>

        {/* Left tube rim & outline */}
        <rect x="139" y="63" width="78" height="6" rx="2.5" fill="var(--brand-color-bg-subtle)" stroke="var(--brand-color-text-secondary)" strokeWidth="1.2" />
        <path
          d="M 144 68 L 212 68 L 212 192 L 185 230 Q 178 238 171 230 L 144 192 Z"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
        />

        {/* Left side labels */}
        <g textAnchor="end" style={FONT_STYLE}>
          <line x1="133" y1="123" x2="144" y2="123" stroke="var(--brand-color-hairline)" strokeWidth="1" />
          <text x="128" y="119" fill="var(--brand-color-error)" fontSize="9.2" fontWeight="500">
            1:1 PBS
          </text>
          <text x="128" y="132" fill="var(--brand-color-text-secondary)" fontSize="8.6" fontWeight="400">
            稀释全血 / 悬液
          </text>

          <line x1="133" y1="184" x2="144" y2="184" stroke="var(--brand-color-hairline)" strokeWidth="1" />
          <text x="128" y="180" fill="var(--brand-color-text)" fontSize="9.2" fontWeight="500">
            Ficoll-Paque
          </text>
          <text x="128" y="193" fill="var(--brand-color-text-secondary)" fontSize="8.6" fontWeight="400" style={TABULAR_FONT_STYLE}>
            1.077 g/mL
          </text>
        </g>

        <text x="178" y="253" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.8" fontWeight="400" style={FONT_STYLE}>
          界面保持清晰，切勿混匀
        </text>

        {/* CENTER: Centrifugation parameters & arrow */}
        <rect
          x="262"
          y="96"
          width="156"
          height="46"
          rx="8"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="340" y="115" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10.2" fontWeight="500" style={TABULAR_FONT_STYLE}>
          400–500 × g · 20–30 min
        </text>
        <text x="340" y="131" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.8" fontWeight="400" style={TABULAR_FONT_STYLE}>
          室温 20℃ · 缓升速 Accel 低
        </text>

        <line
          x1="256"
          y1="158"
          x2="422"
          y2="158"
          stroke="var(--brand-color-primary)"
          strokeWidth="2"
          markerEnd="url(#dg-arrow-primary)"
        />

        <rect
          x="268"
          y="172"
          width="144"
          height="22"
          rx="11"
          fill="var(--brand-color-warning)"
          fillOpacity="0.16"
          stroke="var(--brand-color-warning)"
          strokeWidth="1"
        />
        <text x="340" y="186.5" textAnchor="middle" fill="var(--brand-color-warning)" fontSize="9.2" fontWeight="500" style={TABULAR_FONT_STYLE}>
          刹车 Decel = 0 (OFF)
        </text>

        {/* Minimal horizontal rotor symbol */}
        <path
          d="M 326 76 A 14 14 0 1 1 354 76"
          fill="none"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
        <circle cx="340" cy="76" r="2.2" fill="var(--brand-color-primary)" />

        {/* RIGHT TUBE: Post-centrifugation 4 layers */}
        <text x="502" y="54" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500" style={FONT_STYLE}>
          离心后：四层梯度分布
        </text>

        <g clipPath="url(#dg-tube-right)">
          {/* Layer 1: Plasma & Platelets */}
          <rect x="466" y="94" width="72" height="44" fill="var(--brand-color-warning)" fillOpacity="0.18" />
          {/* Layer 2: Cloudy Buffy Coat (PBMC) */}
          <rect x="466" y="138" width="72" height="12" fill="var(--brand-color-primary)" fillOpacity="0.24" />
          <line x1="466" y1="138" x2="538" y2="138" stroke="var(--brand-color-primary)" strokeWidth="1" strokeDasharray="3 2" />
          <line x1="466" y1="150" x2="538" y2="150" stroke="var(--brand-color-primary)" strokeWidth="1" strokeDasharray="3 2" />
          {[478, 488, 497, 508, 518, 526].map((cx, i) => (
            <circle
              key={`pbmc-${i}`}
              cx={cx}
              cy={i % 2 === 0 ? 142.5 : 145.5}
              r="1.9"
              fill="var(--brand-color-primary)"
              fillOpacity="0.7"
            />
          ))}
          {/* Layer 3: Clear Ficoll medium */}
          <rect x="466" y="150" width="72" height="46" fill="var(--brand-color-bg-subtle)" />
          {/* Layer 4: RBC & Granulocytes pellet */}
          <path d="M 466 196 Q 502 192 538 196 L 538 238 L 466 238 Z" fill="var(--brand-color-error)" fillOpacity="0.24" />
          {/* Meniscus */}
          <line x1="466" y1="94" x2="538" y2="94" stroke="var(--brand-color-warning)" strokeWidth="1" strokeOpacity="0.6" />
        </g>

        {/* Pasteur pipette reaching directly into Buffy Coat */}
        <line
          x1="540"
          y1="62"
          x2="512"
          y2="142"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeOpacity="0.35"
        />
        <line
          x1="540"
          y1="62"
          x2="512"
          y2="142"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Right tube rim & outline */}
        <rect x="463" y="63" width="78" height="6" rx="2.5" fill="var(--brand-color-bg-subtle)" stroke="var(--brand-color-text-secondary)" strokeWidth="1.2" />
        <path
          d="M 468 68 L 536 68 L 536 192 L 509 230 Q 502 238 495 230 L 468 192 Z"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.4"
        />

        {/* Right-side layer callout labels */}
        <g style={FONT_STYLE}>
          {/* 1 Plasma */}
          <line x1="538" y1="114" x2="558" y2="114" stroke="var(--brand-color-hairline)" strokeWidth="1" />
          <circle cx="538" cy="114" r="2" fill="var(--brand-color-warning)" />
          <text x="564" y="117" fill="var(--brand-color-text)" fontSize="9.3" fontWeight="400">
            ① 血浆与血小板层
          </text>

          {/* 2 Buffy Coat PBMC */}
          <line x1="538" y1="144" x2="558" y2="144" stroke="var(--brand-color-primary)" strokeWidth="1.3" />
          <circle cx="538" cy="144" r="2.8" fill="var(--brand-color-primary)" />
          <text x="564" y="146" fill="var(--brand-color-primary)" fontSize="9.8" fontWeight="500">
            ② 云雾状白膜层（PBMC）
          </text>
          <text x="564" y="159" fill="var(--brand-color-text-secondary)" fontSize="8.3" fontWeight="400">
            巴氏吸管贴壁旋转吸取
          </text>

          {/* 3 Ficoll */}
          <line x1="538" y1="181" x2="558" y2="181" stroke="var(--brand-color-hairline)" strokeWidth="1" />
          <circle cx="538" cy="181" r="2" fill="var(--brand-color-text-secondary)" />
          <text x="564" y="184" fill="var(--brand-color-text-secondary)" fontSize="9.3" fontWeight="400">
            ③ 透明 Ficoll 介质层
          </text>

          {/* 4 RBC pellet */}
          <line x1="528" y1="214" x2="558" y2="214" stroke="var(--brand-color-hairline)" strokeWidth="1" />
          <circle cx="528" cy="214" r="2" fill="var(--brand-color-error)" />
          <text x="564" y="217" fill="var(--brand-color-error)" fontSize="9.3" fontWeight="400">
            ④ 红细胞与粒细胞沉淀
          </text>
        </g>

        <text x="502" y="253" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8.8" fontWeight="400" style={FONT_STYLE}>
          尽量少吸 Ficoll 介质，随后 PBS 洗涤 2 次
        </text>
      </svg>
    ),
  },
  {
    id: 'annexin-pi-quadrants',
    title: 'Annexin V / PI 流式细胞凋亡四象限分群判读',
    subtitle: 'Log-Scale PS Externalization vs. Membrane Permeability · Compensation Guide',
    caption: '基于磷脂酰丝氨酸（PS）外翻与膜通透性变化区分活细胞、早期凋亡、晚期凋亡/坏死及机械损伤裸核，上机前须做单阳管补偿。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="Annexin V 和 PI 流式细胞凋亡四象限分群判读示意图"
      >
        <defs>
          <marker
            id="annexin-prog-arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--brand-color-text-secondary)" />
          </marker>
        </defs>

        {/* Left 2D Flow Plot container */}
        <rect
          x="16"
          y="14"
          width="452"
          height="252"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />

        {/* Plot box */}
        <rect
          x="78"
          y="34"
          width="360"
          height="184"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-border)"
          strokeWidth="1.2"
        />

        {/* Faint log gridlines */}
        {[150, 222, 294, 366].map((xPos) => (
          <line
            key={`gx-${xPos}`}
            x1={xPos}
            y1="34"
            x2={xPos}
            y2="218"
            stroke="var(--brand-color-hairline)"
            strokeWidth="0.7"
          />
        ))}
        {[80, 172].map((yPos) => (
          <line
            key={`gy-${yPos}`}
            x1="78"
            y1={yPos}
            x2="438"
            y2={yPos}
            stroke="var(--brand-color-hairline)"
            strokeWidth="0.7"
          />
        ))}

        {/* Quadrant gate crosshairs */}
        <line
          x1="258"
          y1="34"
          x2="258"
          y2="218"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        <line
          x1="78"
          y1="126"
          x2="438"
          y2="126"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />

        {/* Contour rings + deterministic cell clusters */}
        {/* Q4: Viable */}
        <ellipse cx="158" cy="174" rx="38" ry="22" fill="var(--brand-color-success)" fillOpacity="0.14" stroke="var(--brand-color-success)" strokeWidth="0.9" strokeOpacity="0.55" />
        <ellipse cx="158" cy="174" rx="22" ry="13" fill="var(--brand-color-success)" fillOpacity="0.2" />
        {ANNEXIN_Q4_DOTS.map(([cx, cy], idx) => (
          <circle key={`q4-${idx}`} cx={cx} cy={cy} r="1.9" fill="var(--brand-color-success)" fillOpacity="0.82" />
        ))}

        {/* Q3: Early apoptotic */}
        <ellipse cx="342" cy="174" rx="44" ry="19" fill="var(--brand-color-warning)" fillOpacity="0.14" stroke="var(--brand-color-warning)" strokeWidth="0.9" strokeOpacity="0.55" />
        <ellipse cx="342" cy="174" rx="24" ry="10" fill="var(--brand-color-warning)" fillOpacity="0.2" />
        {ANNEXIN_Q3_DOTS.map(([cx, cy], idx) => (
          <circle key={`q3-${idx}`} cx={cx} cy={cy} r="1.9" fill="var(--brand-color-warning)" fillOpacity="0.82" />
        ))}

        {/* Q2: Late apoptotic / necrotic */}
        <ellipse cx="348" cy="84" rx="40" ry="22" fill="var(--brand-color-error)" fillOpacity="0.14" stroke="var(--brand-color-error)" strokeWidth="0.9" strokeOpacity="0.55" />
        <ellipse cx="348" cy="84" rx="22" ry="12" fill="var(--brand-color-error)" fillOpacity="0.2" />
        {ANNEXIN_Q2_DOTS.map(([cx, cy], idx) => (
          <circle key={`q2-${idx}`} cx={cx} cy={cy} r="1.9" fill="var(--brand-color-error)" fillOpacity="0.82" />
        ))}

        {/* Q1: Mechanical damage / naked nuclei */}
        <ellipse cx="154" cy="82" rx="30" ry="18" fill="var(--brand-color-text-secondary)" fillOpacity="0.14" stroke="var(--brand-color-text-secondary)" strokeWidth="0.8" strokeOpacity="0.45" />
        {ANNEXIN_Q1_DOTS.map(([cx, cy], idx) => (
          <circle key={`q1-${idx}`} cx={cx} cy={cy} r="1.8" fill="var(--brand-color-text-secondary)" fillOpacity="0.72" />
        ))}

        {/* Apoptosis progression guide arrows Q4 -> Q3 -> Q2 */}
        <path
          d="M 206 174 L 288 174"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          strokeDasharray="3 2"
          markerEnd="url(#annexin-prog-arrow)"
        />
        <path
          d="M 346 150 L 346 112"
          fill="none"
          stroke="var(--brand-color-text-secondary)"
          strokeWidth="1.2"
          strokeDasharray="3 2"
          markerEnd="url(#annexin-prog-arrow)"
        />

        {/* Quadrant outer corner labels */}
        <g style={FONT_STYLE}>
          <text x="86" y="49" fill="var(--brand-color-text-secondary)" fontSize="9" fontWeight="500">
            Q1 (Annexin V⁻ / PI⁺)
          </text>
          <text x="430" y="49" textAnchor="end" fill="var(--brand-color-error)" fontSize="9" fontWeight="500">
            Q2 (Annexin V⁺ / PI⁺)
          </text>
          <text x="86" y="210" fill="var(--brand-color-success)" fontSize="9" fontWeight="500">
            Q4 (Annexin V⁻ / PI⁻)
          </text>
          <text x="430" y="210" textAnchor="end" fill="var(--brand-color-warning)" fontSize="9" fontWeight="500">
            Q3 (Annexin V⁺ / PI⁻)
          </text>
        </g>

        {/* Log-scale ticks */}
        <g textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="8" style={TABULAR_FONT_STYLE}>
          <text x="78" y="231">10¹</text>
          <text x="150" y="231">10²</text>
          <text x="222" y="231">10³</text>
          <text x="294" y="231">10⁴</text>
          <text x="366" y="231">10⁵</text>
        </g>
        <g textAnchor="end" fill="var(--brand-color-text-secondary)" fontSize="8" style={TABULAR_FONT_STYLE}>
          <text x="72" y="218">10¹</text>
          <text x="72" y="175">10²</text>
          <text x="72" y="129">10³</text>
          <text x="72" y="83">10⁴</text>
          <text x="72" y="38">10⁵</text>
        </g>

        {/* Axis Titles */}
        <text x="258" y="251" textAnchor="middle" fill="var(--brand-color-text)" fontSize="9.5" fontWeight="500" style={FONT_STYLE}>
          Annexin V-FITC / APC（磷脂酰丝氨酸 PS 外翻，log）
        </text>
        <text
          x="32"
          y="126"
          textAnchor="middle"
          fill="var(--brand-color-text)"
          fontSize="9.5"
          fontWeight="500"
          transform="rotate(-90 32 126)"
          style={FONT_STYLE}
        >
          PI / 7-AAD（膜通透性破损，log）
        </text>

        {/* Right Interpretation & Compensation Card */}
        <rect
          x="482"
          y="14"
          width="262"
          height="252"
          rx="10"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-border)"
          strokeWidth="1"
        />
        <text x="498" y="35" fill="var(--brand-color-text)" fontSize="11" fontWeight="500" style={FONT_STYLE}>
          四象限分群判读
        </text>

        {/* Q4 card */}
        <rect x="496" y="46" width="234" height="32" rx="6" fill="var(--brand-color-bg-subtle)" stroke="var(--brand-color-hairline)" strokeWidth="0.9" />
        <circle cx="508" cy="58" r="3.2" fill="var(--brand-color-success)" />
        <text x="517" y="60.5" fill="var(--brand-color-text)" fontSize="9.2" fontWeight="500" style={FONT_STYLE}>
          Q4 · 活细胞（Viable）
        </text>
        <text x="517" y="72.5" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400" style={FONT_STYLE}>
          膜完整、PS 位于内叶，双阴性
        </text>

        {/* Q3 card */}
        <rect x="496" y="84" width="234" height="32" rx="6" fill="var(--brand-color-bg-subtle)" stroke="var(--brand-color-hairline)" strokeWidth="0.9" />
        <circle cx="508" cy="96" r="3.2" fill="var(--brand-color-warning)" />
        <text x="517" y="98.5" fill="var(--brand-color-text)" fontSize="9.2" fontWeight="500" style={FONT_STYLE}>
          Q3 · 早期凋亡（Early Apoptotic）
        </text>
        <text x="517" y="110.5" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400" style={FONT_STYLE}>
          膜仍完整、PS 外翻，Annexin V 单阳
        </text>

        {/* Q2 card */}
        <rect x="496" y="122" width="234" height="32" rx="6" fill="var(--brand-color-bg-subtle)" stroke="var(--brand-color-hairline)" strokeWidth="0.9" />
        <circle cx="508" cy="134" r="3.2" fill="var(--brand-color-error)" />
        <text x="517" y="136.5" fill="var(--brand-color-text)" fontSize="9.2" fontWeight="500" style={FONT_STYLE}>
          Q2 · 晚期凋亡 / 继发坏死
        </text>
        <text x="517" y="148.5" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400" style={FONT_STYLE}>
          膜破损且 PS 外翻，双阳性分群
        </text>

        {/* Q1 card */}
        <rect x="496" y="160" width="234" height="32" rx="6" fill="var(--brand-color-bg-subtle)" stroke="var(--brand-color-hairline)" strokeWidth="0.9" />
        <circle cx="508" cy="172" r="3.2" fill="var(--brand-color-text-secondary)" />
        <text x="517" y="174.5" fill="var(--brand-color-text)" fontSize="9.2" fontWeight="500" style={FONT_STYLE}>
          Q1 · 机械损伤裸核 / 坏死碎片
        </text>
        <text x="517" y="186.5" fill="var(--brand-color-text-secondary)" fontSize="8" fontWeight="400" style={FONT_STYLE}>
          胰酶消化过度或吹打猛烈易偏高
        </text>

        {/* Compensation callout */}
        <rect
          x="496"
          y="201"
          width="234"
          height="54"
          rx="7"
          fill="var(--brand-color-primary)"
          fillOpacity="0.14"
          stroke="var(--brand-color-primary)"
          strokeWidth="1"
        />
        <text x="508" y="218" fill="var(--brand-color-primary)" fontSize="9.4" fontWeight="500" style={FONT_STYLE}>
          单阳管调补偿 · 避开自发荧光
        </text>
        <text x="508" y="232.5" fill="var(--brand-color-text)" fontSize="8.2" fontWeight="400" style={FONT_STYLE}>
          上机必设空白管 + Annexin V / PI 单阳管
        </text>
        <text x="508" y="246" fill="var(--brand-color-text-secondary)" fontSize="8.1" fontWeight="400" style={FONT_STYLE}>
          GFP 细胞改用 Annexin V-APC + 7-AAD/DAPI
        </text>
      </svg>
    ),
  },
];
