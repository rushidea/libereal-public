import type { ProtocolSchematicEntry } from './schematic-types';

const FONT_FAMILY = 'var(--brand-font-family)';

function HemocytometerGridSvg() {
  const smallGridLines = [15, 30, 45];
  const cornerOrigins = [
    { x: 66, y: 68, label: '1' },
    { x: 186, y: 68, label: '2' },
    { x: 66, y: 188, label: '3' },
    { x: 186, y: 188, label: '4' },
  ] as const;
  const centerLines = [12, 24, 36, 48];
  const zoomOriginX = 362;
  const zoomOriginY = 76;
  const zoomSize = 136;
  const zoomStep = 34;

  const liveCells = [
    { cx: 380, cy: 94 },
    { cx: 446, cy: 94 },
    { cx: 414, cy: 128 },
    { cx: 478, cy: 126 },
    { cx: 444, cy: 162 },
    { cx: 380, cy: 194 },
    { cx: 480, cy: 194 },
    // Counted boundary cells on top & left solid inclusion lines
    { cx: 382, cy: 76 },
    { cx: 452, cy: 76 },
    { cx: 362, cy: 126 },
    { cx: 362, cy: 162 },
  ] as const;

  const deadCells = [
    { cx: 412, cy: 160 },
    { cx: 448, cy: 194 },
  ] as const;

  const excludedCells = [
    // Excluded boundary cells on right & bottom dashed exclusion lines
    { cx: 498, cy: 94 },
    { cx: 498, cy: 194 },
    { cx: 414, cy: 212 },
    { cx: 480, cy: 212 },
  ] as const;

  return (
    <svg
      viewBox="0 0 760 280"
      className="h-auto w-full select-none"
      role="img"
      aria-label="血球计数板四角色区与压线计数原则示意图"
      style={{ fontFamily: FONT_FAMILY }}
    >
      <defs>
        <marker
          id="hemocytometer-grid-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path
            d="M 1 1.5 L 8.5 5 L 1 8.5 z"
            fill="var(--brand-color-primary)"
          />
        </marker>
      </defs>

      {/* Outer frame */}
      <rect
        x="1"
        y="1"
        width="758"
        height="278"
        rx="12"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-hairline)"
      />

      {/* Left panel: 3x3 layout */}
      <rect
        x="16"
        y="16"
        width="280"
        height="248"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text
        x="30"
        y="37"
        fill="var(--brand-color-text)"
        fontSize="13"
        fontWeight="500"
      >
        血球计数板 3×3 大格布局
      </text>
      <text
        x="30"
        y="53"
        fill="var(--brand-color-text-secondary)"
        fontSize="11"
        fontWeight="400"
      >
        计数四角 4 个大方格（各含 4×4 中格）
      </text>

      {/* 3x3 base grid */}
      <rect
        x="66"
        y="68"
        width="180"
        height="180"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-border)"
        strokeWidth="1.2"
      />

      {/* Subtle edge non-corner squares */}
      <rect x="126" y="68" width="60" height="60" fill="var(--brand-color-bg-subtle)" />
      <rect x="66" y="128" width="60" height="60" fill="var(--brand-color-bg-subtle)" />
      <rect x="186" y="128" width="60" height="60" fill="var(--brand-color-bg-subtle)" />
      <rect x="126" y="188" width="60" height="60" fill="var(--brand-color-bg-subtle)" />

      {/* Center 5x5 RBC/platelet square */}
      <g stroke="var(--brand-color-hairline)" strokeWidth="0.8">
        {centerLines.map((offset) => (
          <g key={`center-${offset}`}>
            <line x1={126 + offset} y1="128" x2={126 + offset} y2="188" />
            <line x1="126" y1={128 + offset} x2="186" y2={128 + offset} />
          </g>
        ))}
      </g>
      <rect
        x="126"
        y="128"
        width="60"
        height="60"
        fill="var(--brand-color-bg-container)"
        fillOpacity="0.65"
        stroke="var(--brand-color-hairline)"
      />
      <text
        x="156"
        y="154"
        textAnchor="middle"
        fill="var(--brand-color-text-secondary)"
        fontSize="10"
        fontWeight="400"
      >
        中央格
      </text>
      <text
        x="156"
        y="168"
        textAnchor="middle"
        fill="var(--brand-color-text-secondary)"
        fontSize="10"
        fontWeight="400"
      >
        5×5 细格
      </text>

      {/* 4 highlighted corner 16-grid squares */}
      {cornerOrigins.map((corner) => (
        <g key={corner.label}>
          <rect
            x={corner.x}
            y={corner.y}
            width="60"
            height="60"
            fill="var(--brand-color-primary)"
            fillOpacity="0.14"
            stroke="var(--brand-color-primary)"
            strokeWidth={corner.label === '2' ? '1.8' : '1.2'}
          />
          <g stroke="var(--brand-color-primary)" strokeOpacity="0.32" strokeWidth="0.75">
            {smallGridLines.map((offset) => (
              <g key={`${corner.label}-${offset}`}>
                <line
                  x1={corner.x + offset}
                  y1={corner.y}
                  x2={corner.x + offset}
                  y2={corner.y + 60}
                />
                <line
                  x1={corner.x}
                  y1={corner.y + offset}
                  x2={corner.x + 60}
                  y2={corner.y + offset}
                />
              </g>
            ))}
          </g>
          <circle
            cx={corner.x + 30}
            cy={corner.y + 30}
            r="11"
            fill="var(--brand-color-bg-container)"
            fillOpacity="0.88"
            stroke="var(--brand-color-primary)"
            strokeOpacity="0.45"
          />
          <text
            x={corner.x + 30}
            y={corner.y + 34}
            textAnchor="middle"
            fill="var(--brand-color-success-text)"
            fontSize="12"
            fontWeight="500"
          >
            {corner.label}
          </text>
        </g>
      ))}

      {/* Dimension callout under 3x3 grid */}
      <text
        x="156"
        y="259"
        textAnchor="middle"
        fill="var(--brand-color-text-secondary)"
        fontSize="10"
        fontWeight="400"
      >
        单格 1 mm × 1 mm × 0.1 mm = 10⁻⁴ mL
      </text>

      {/* Zoom connector from corner 2 to right panel */}
      <circle cx="246" cy="98" r="3" fill="var(--brand-color-primary)" />
      <path
        d="M 249 98 L 312 98"
        fill="none"
        stroke="var(--brand-color-primary)"
        strokeWidth="1.5"
        strokeDasharray="4 3"
        markerEnd="url(#hemocytometer-grid-arrow)"
      />

      {/* Right panel: Zoomed single square + boundary rule + legend + formula */}
      <rect
        x="316"
        y="16"
        width="428"
        height="248"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text
        x="332"
        y="37"
        fill="var(--brand-color-text)"
        fontSize="13"
        fontWeight="500"
      >
        压线计数原则（放大单格 16 中格）
      </text>
      <text
        x="332"
        y="53"
        fill="var(--brand-color-success-text)"
        fontSize="11"
        fontWeight="400"
      >
        计上不计下 · 计左不计右（避免相邻方格重复计数）
      </text>

      {/* Zoomed 4x4 square */}
      <rect
        x={zoomOriginX}
        y={zoomOriginY}
        width={zoomSize}
        height={zoomSize}
        fill="var(--brand-color-bg-container)"
      />
      <g stroke="var(--brand-color-hairline)" strokeWidth="1">
        {[1, 2, 3].map((step) => (
          <g key={`zoom-grid-${step}`}>
            <line
              x1={zoomOriginX + step * zoomStep}
              y1={zoomOriginY}
              x2={zoomOriginX + step * zoomStep}
              y2={zoomOriginY + zoomSize}
            />
            <line
              x1={zoomOriginX}
              y1={zoomOriginY + step * zoomStep}
              x2={zoomOriginX + zoomSize}
              y2={zoomOriginY + step * zoomStep}
            />
          </g>
        ))}
      </g>

      {/* Inclusion boundaries: Top & Left solid emerald */}
      <path
        d={`M ${zoomOriginX} ${zoomOriginY + zoomSize} L ${zoomOriginX} ${zoomOriginY} L ${zoomOriginX + zoomSize} ${zoomOriginY}`}
        fill="none"
        stroke="var(--brand-color-primary)"
        strokeWidth="3"
        strokeLinecap="square"
      />
      {/* Exclusion boundaries: Bottom & Right dashed error */}
      <path
        d={`M ${zoomOriginX + zoomSize} ${zoomOriginY} L ${zoomOriginX + zoomSize} ${zoomOriginY + zoomSize} L ${zoomOriginX} ${zoomOriginY + zoomSize}`}
        fill="none"
        stroke="var(--brand-color-error)"
        strokeWidth="2.4"
        strokeDasharray="6 4"
      />

      {/* Edge markers: clean badges without crowding */}
      <g>
        <rect x="415" y="61" width="30" height="14" rx="7" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <text x="430" y="72" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="9.5" fontWeight="500">计入</text>

        <rect x="331" y="137" width="30" height="14" rx="7" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="1" />
        <text x="346" y="148" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="9.5" fontWeight="500">计入</text>

        <rect x="415" y="213" width="30" height="14" rx="7" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-error)" strokeWidth="1" />
        <text x="430" y="224" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="9.5" fontWeight="500">不计</text>

        <rect x="484" y="137" width="28" height="14" rx="7" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-error)" strokeWidth="1" />
        <text x="498" y="148" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="9.5" fontWeight="500">不计</text>
      </g>

      {/* Live viable cells (uncolored phase-bright center with emerald rim) */}
      {liveCells.map((cell, idx) => (
        <g key={`live-${idx}`}>
          <circle
            cx={cell.cx}
            cy={cell.cy}
            r="6.2"
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-primary)"
            strokeWidth="2"
          />
          <circle
            cx={cell.cx}
            cy={cell.cy}
            r="2.2"
            fill="var(--brand-color-primary)"
            fillOpacity="0.22"
          />
        </g>
      ))}

      {/* Trypan Blue dead cells */}
      {deadCells.map((cell, idx) => (
        <g key={`dead-${idx}`}>
          <circle
            cx={cell.cx}
            cy={cell.cy}
            r="6.2"
            fill="var(--brand-presets-blue-5)"
            fillOpacity="0.62"
            stroke="var(--brand-presets-blue-6)"
            strokeWidth="1.6"
          />
          <circle
            cx={cell.cx}
            cy={cell.cy}
            r="2.1"
            fill="var(--brand-presets-blue-6)"
            fillOpacity="0.7"
          />
        </g>
      ))}

      {/* Excluded cells on bottom & right lines */}
      {excludedCells.map((cell, idx) => (
        <g key={`excluded-${idx}`}>
          <circle
            cx={cell.cx}
            cy={cell.cy}
            r="6.2"
            fill="var(--brand-color-bg-container)"
            stroke="var(--brand-color-error)"
            strokeWidth="1.6"
            strokeDasharray="2.5 1.8"
          />
          <path
            d={`M ${cell.cx - 2.6} ${cell.cy - 2.6} L ${cell.cx + 2.6} ${cell.cy + 2.6} M ${cell.cx + 2.6} ${cell.cy - 2.6} L ${cell.cx - 2.6} ${cell.cy + 2.6}`}
            stroke="var(--brand-color-error)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </g>
      ))}

      {/* Legend card */}
      <rect
        x="524"
        y="72"
        width="206"
        height="142"
        rx="8"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-hairline)"
      />
      <text
        x="538"
        y="92"
        fill="var(--brand-color-text)"
        fontSize="11.5"
        fontWeight="500"
      >
        图例与边界判读
      </text>

      {/* Legend rows */}
      <g transform="translate(544, 111)">
        <circle cx="0" cy="0" r="5.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-primary)" strokeWidth="2" />
        <text x="14" y="4" fill="var(--brand-color-text)" fontSize="11" fontWeight="400">活细胞（透亮未着色）</text>
      </g>
      <g transform="translate(544, 134)">
        <circle cx="0" cy="0" r="5.5" fill="var(--brand-presets-blue-5)" fillOpacity="0.62" stroke="var(--brand-presets-blue-6)" strokeWidth="1.5" />
        <text x="14" y="4" fill="var(--brand-color-text)" fontSize="11" fontWeight="400">台盼蓝着色死细胞</text>
      </g>
      <g transform="translate(544, 157)">
        <circle cx="0" cy="0" r="5.5" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-error)" strokeWidth="1.5" strokeDasharray="2.2 1.6" />
        <path d="M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2" stroke="var(--brand-color-error)" strokeWidth="1.1" strokeLinecap="round" />
        <text x="14" y="4" fill="var(--brand-color-text-secondary)" fontSize="11" fontWeight="400">压线排除细胞（不计）</text>
      </g>
      <g transform="translate(544, 179)">
        <line x1="-6" y1="0" x2="7" y2="0" stroke="var(--brand-color-primary)" strokeWidth="2.8" />
        <text x="14" y="4" fill="var(--brand-color-success-text)" fontSize="11" fontWeight="400">上/左实线（压线计入）</text>
      </g>
      <g transform="translate(544, 200)">
        <line x1="-6" y1="0" x2="7" y2="0" stroke="var(--brand-color-error)" strokeWidth="2.2" strokeDasharray="4 3" />
        <text x="14" y="4" fill="var(--brand-color-error-text)" fontSize="11" fontWeight="400">下/右虚线（压线不计）</text>
      </g>

      {/* Formula bar */}
      <rect
        x="332"
        y="229"
        width="398"
        height="27"
        rx="6"
        fill="var(--brand-color-primary)"
        fillOpacity="0.1"
        stroke="var(--brand-color-primary)"
        strokeOpacity="0.35"
      />
      <text
        x="531"
        y="246.5"
        textAnchor="middle"
        fill="var(--brand-color-success-text)"
        fontSize="11.5"
        fontWeight="500"
      >
        密度 = (四角总数 / 4) × 稀释倍数 × 10⁴ cells/mL
      </text>
    </svg>
  );
}

function OrganoidDomeChipSvg() {
  const epithelialCells = [436, 456, 476, 496, 516, 536, 556, 576];
  const endothelialCells = [436, 463, 490, 517, 544, 571];
  const porePositions = [436, 458, 480, 502, 524, 546, 568, 590];

  const uprightOrganoids = [
    { cx: 82, cy: 138, r: 5.2 },
    { cx: 100, cy: 129, r: 4.5 },
    { cx: 112, cy: 141, r: 5.4 },
    { cx: 95, cy: 146, r: 4.1 },
  ] as const;

  const invertedOrganoids = [
    { cx: 252, cy: 122, r: 5.2 },
    { cx: 268, cy: 131, r: 4.8 },
    { cx: 286, cy: 121, r: 5.4 },
    { cx: 264, cy: 114, r: 4.2 },
    { cx: 282, cy: 135, r: 4.4 },
  ] as const;

  return (
    <svg
      viewBox="0 0 760 280"
      className="h-auto w-full select-none"
      role="img"
      aria-label="基质胶倒置穹顶包埋与器官芯片跨膜屏障 TEER 示意图"
      style={{ fontFamily: FONT_FAMILY }}
    >
      <defs>
        <marker
          id="organoid-dome-chip-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-warning)" />
        </marker>
        <marker
          id="organoid-flow-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-primary)" />
        </marker>
        <marker
          id="organoid-flow-arrow-blue"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-presets-blue-5)" />
        </marker>
      </defs>

      {/* Outer frame */}
      <rect
        x="1"
        y="1"
        width="758"
        height="278"
        rx="12"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-hairline)"
      />

      {/* Left panel: Matrigel dome embedding */}
      <rect
        x="16"
        y="16"
        width="340"
        height="248"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text
        x="32"
        y="37"
        fill="var(--brand-color-text)"
        fontSize="13"
        fontWeight="500"
      >
        基质胶倒置穹顶包埋
      </text>
      <text
        x="32"
        y="53"
        fill="var(--brand-color-text-secondary)"
        fontSize="11"
        fontWeight="400"
      >
        4℃ 液态点胶 → 37℃ 倒置成胶防沉底
      </text>

      {/* Sub-stage A: Upright liquid dome */}
      <g>
        {/* Well cross-section */}
        <path
          d="M 42 104 L 42 154 L 154 154 L 154 104"
          fill="none"
          stroke="var(--brand-color-border)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Matrigel upright hemisphere */}
        <path
          d="M 62 154 Q 98 100 134 154 Z"
          fill="var(--brand-color-primary)"
          fillOpacity="0.18"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.5"
        />
        {uprightOrganoids.map((org, idx) => (
          <g key={`up-org-${idx}`}>
            <circle
              cx={org.cx}
              cy={org.cy}
              r={org.r}
              fill="var(--brand-color-success)"
              fillOpacity="0.3"
              stroke="var(--brand-color-success-text)"
              strokeWidth="1.2"
            />
            <circle cx={org.cx} cy={org.cy} r={org.r * 0.42} fill="var(--brand-color-bg-container)" />
          </g>
        ))}
        <text x="98" y="176" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
          ① 预热孔板液态点胶
        </text>
        <text x="98" y="192" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">
          4℃ 操作 · 防提前聚合
        </text>
      </g>

      {/* Transition arrow 4C -> 37C inverted */}
      <g>
        <text x="184" y="116" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="10.5" fontWeight="500">
          37℃
        </text>
        <line
          x1="166"
          y1="128"
          x2="198"
          y2="128"
          stroke="var(--brand-color-warning)"
          strokeWidth="1.8"
          markerEnd="url(#organoid-dome-chip-arrow)"
        />
        <text x="184" y="144" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
          倒置 180°
        </text>
      </g>

      {/* Sub-stage B: Inverted hanging dome */}
      <g>
        {/* Inverted well cross-section */}
        <path
          d="M 214 154 L 214 104 L 326 104 L 326 154"
          fill="none"
          stroke="var(--brand-color-border)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Hanging dome anchored to inverted floor (now ceiling) */}
        <path
          d="M 234 104 Q 270 162 306 104 Z"
          fill="var(--brand-color-primary)"
          fillOpacity="0.22"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.6"
        />
        {invertedOrganoids.map((org, idx) => (
          <g key={`inv-org-${idx}`}>
            <circle
              cx={org.cx}
              cy={org.cy}
              r={org.r}
              fill="var(--brand-color-success)"
              fillOpacity="0.34"
              stroke="var(--brand-color-success-text)"
              strokeWidth="1.2"
            />
            <circle cx={org.cx} cy={org.cy} r={org.r * 0.44} fill="var(--brand-color-bg-container)" />
          </g>
        ))}
        <text x="270" y="176" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
          ② 倒置成胶防沉底
        </text>
        <text x="270" y="192" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">
          30 min 后翻转加培养基
        </text>
      </g>

      {/* Left takeaway bar */}
      <rect
        x="32"
        y="214"
        width="308"
        height="34"
        rx="6"
        fill="var(--brand-color-primary)"
        fillOpacity="0.09"
        stroke="var(--brand-color-primary)"
        strokeOpacity="0.3"
      />
      <text
        x="186"
        y="235"
        textAnchor="middle"
        fill="var(--brand-color-success-text)"
        fontSize="11"
        fontWeight="500"
      >
        三维管腔均匀悬浮 · 维持上皮顶-基底极性
      </text>

      {/* Right panel: 2-channel organ-on-a-chip cross-section */}
      <rect
        x="374"
        y="16"
        width="370"
        height="248"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text
        x="390"
        y="37"
        fill="var(--brand-color-text)"
        fontSize="13"
        fontWeight="500"
      >
        双腔器官芯片与跨膜电阻（TEER）
      </text>
      <text
        x="390"
        y="53"
        fill="var(--brand-color-text-secondary)"
        fontSize="11"
        fontWeight="400"
      >
        层流剪切力与电极实时监测屏障紧密连接
      </text>

      {/* Integrated TEER meter */}
      <rect
        x="476"
        y="65"
        width="90"
        height="22"
        rx="6"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-warning)"
        strokeWidth="1.4"
      />
      <text
        x="521"
        y="80"
        textAnchor="middle"
        fill="var(--brand-color-warning-text)"
        fontSize="11"
        fontWeight="500"
      >
        Ω TEER 测读
      </text>

      {/* PDMS outer walls */}
      <rect x="404" y="96" width="232" height="9" rx="2" fill="var(--brand-color-border)" fillOpacity="0.45" />
      <rect x="404" y="187" width="232" height="9" rx="2" fill="var(--brand-color-border)" fillOpacity="0.45" />

      {/* Upper epithelial channel */}
      <rect
        x="404"
        y="105"
        width="232"
        height="37"
        fill="var(--brand-color-primary)"
        fillOpacity="0.1"
        stroke="var(--brand-color-border)"
        strokeWidth="1"
      />
      {/* Laminar shear flow arrow in upper channel */}
      <line
        x1="454"
        y1="115"
        x2="516"
        y2="115"
        stroke="var(--brand-color-primary)"
        strokeWidth="1.5"
        markerEnd="url(#organoid-flow-arrow)"
      />
      <text x="524" y="118.5" fill="var(--brand-color-success-text)" fontSize="10" fontWeight="400">
        剪切流
      </text>

      {/* Tight epithelial cell monolayer */}
      {epithelialCells.map((x) => (
        <rect
          key={`epi-${x}`}
          x={x}
          y="127"
          width="17"
          height="15"
          rx="3"
          fill="var(--brand-color-primary)"
          fillOpacity="0.28"
          stroke="var(--brand-color-success-text)"
          strokeWidth="1"
        />
      ))}

      {/* Porous ECM semi-permeable membrane */}
      <rect
        x="404"
        y="142"
        width="232"
        height="8"
        fill="var(--brand-color-warning)"
        fillOpacity="0.28"
        stroke="var(--brand-color-warning)"
        strokeWidth="0.9"
      />
      {porePositions.map((px) => (
        <rect
          key={`pore-${px}`}
          x={px}
          y="142"
          width="5"
          height="8"
          fill="var(--brand-color-bg-container)"
        />
      ))}

      {/* Lower endothelial channel */}
      <rect
        x="404"
        y="150"
        width="232"
        height="37"
        fill="var(--brand-presets-blue-5)"
        fillOpacity="0.11"
        stroke="var(--brand-color-border)"
        strokeWidth="1"
      />
      {/* Flat endothelial monolayer adhering to underside */}
      {endothelialCells.map((x) => (
        <rect
          key={`endo-${x}`}
          x={x}
          y="150"
          width="24"
          height="9"
          rx="2.5"
          fill="var(--brand-presets-blue-5)"
          fillOpacity="0.34"
          stroke="var(--brand-presets-blue-6)"
          strokeWidth="0.9"
        />
      ))}
      {/* Laminar shear flow arrow in lower channel */}
      <line
        x1="454"
        y1="175"
        x2="516"
        y2="175"
        stroke="var(--brand-presets-blue-5)"
        strokeWidth="1.5"
        markerEnd="url(#organoid-flow-arrow-blue)"
      />
      <text x="524" y="178.5" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
        血管灌流
      </text>

      {/* Electrode leads & tips */}
      <path
        d="M 476 76 L 424 76 L 424 118"
        fill="none"
        stroke="var(--brand-color-warning)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="424" cy="118" r="3.4" fill="var(--brand-color-warning)" />
      <text x="415" y="121" textAnchor="end" fill="var(--brand-color-warning-text)" fontSize="10" fontWeight="500">+</text>

      <path
        d="M 566 76 L 616 76 L 616 173"
        fill="none"
        stroke="var(--brand-color-warning)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="616" cy="173" r="3.4" fill="var(--brand-color-warning)" />
      <text x="625" y="176" textAnchor="start" fill="var(--brand-color-warning-text)" fontSize="10" fontWeight="500">−</text>

      {/* Right-side layer labels */}
      <line x1="636" y1="123" x2="646" y2="123" stroke="var(--brand-color-primary)" strokeWidth="1" />
      <text x="650" y="126.5" fill="var(--brand-color-success-text)" fontSize="10.5" fontWeight="400">上腔上皮流道</text>

      <line x1="636" y1="146" x2="646" y2="146" stroke="var(--brand-color-warning)" strokeWidth="1" />
      <text x="650" y="149.5" fill="var(--brand-color-text)" fontSize="10.5" fontWeight="400">多孔 ECM 膜</text>

      <line x1="636" y1="170" x2="646" y2="170" stroke="var(--brand-presets-blue-5)" strokeWidth="1" />
      <text x="650" y="173.5" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">下腔内皮流道</text>

      {/* Bottom TEER formula */}
      <rect
        x="390"
        y="214"
        width="338"
        height="34"
        rx="6"
        fill="var(--brand-color-primary)"
        fillOpacity="0.09"
        stroke="var(--brand-color-primary)"
        strokeOpacity="0.35"
      />
      <text
        x="559"
        y="235"
        textAnchor="middle"
        fill="var(--brand-color-success-text)"
        fontSize="11.5"
        fontWeight="500"
      >
        TEER = (R总 − R空白) × 膜面积 (Ω·cm²)
      </text>
    </svg>
  );
}

function SeahorseMitoStressSvg() {
  // Coordinate system: origin (82, 230), width 528 (82..610), height 142 (88..230)
  // Scale: y = 230 - OCR * 0.65  =>  0: 230, 25(non-mito): 214, 55(oligo): 194, 120(basal): 152, 200(fccp): 100
  const yTicks = [
    { val: '200', y: 100 },
    { val: '150', y: 132.5 },
    { val: '100', y: 165 },
    { val: '50', y: 197.5 },
    { val: '0', y: 230 },
  ] as const;

  const xTicks = [
    { val: '0', x: 82 },
    { val: '20', x: 208 },
    { val: '40', x: 342 },
    { val: '60', x: 476 },
    { val: '80', x: 604 },
  ] as const;

  const points = [
    { x: 108, y: 153 },
    { x: 146, y: 151 },
    { x: 184, y: 152 },
    { x: 234, y: 192 },
    { x: 276, y: 194 },
    { x: 318, y: 195 },
    { x: 368, y: 100 },
    { x: 410, y: 103 },
    { x: 452, y: 108 },
    { x: 502, y: 209 },
    { x: 544, y: 210 },
    { x: 586, y: 210 },
  ] as const;

  const curvePath = [
    'M 108 153',
    'L 146 151',
    'L 184 152',
    'C 198 152, 212 188, 234 192',
    'L 276 194',
    'L 318 195',
    'C 334 195, 348 100, 368 100',
    'L 410 103',
    'L 452 108',
    'C 468 110, 480 209, 502 209',
    'L 544 210',
    'L 586 210',
  ].join(' ');

  const legendItems = [
    { label: '基础呼吸', sub: 'Basal − 非线粒体', color: 'var(--brand-color-primary)', opacity: 0.45 },
    { label: 'ATP 产生', sub: 'Basal − Oligo', color: 'var(--brand-color-warning)', opacity: 0.55 },
    { label: '质子漏', sub: 'Oligo − 非线粒体', color: 'var(--brand-color-neutral)', opacity: 0.5 },
    { label: '最大呼吸', sub: 'FCCP − 非线粒体', color: 'var(--brand-color-info-text)', opacity: 0.9 },
    { label: '备用潜能', sub: 'FCCP − Basal', color: 'var(--brand-color-success)', opacity: 0.55 },
    { label: '非线粒体', sub: 'Rot+AA 平台值', color: 'var(--brand-color-neutral)', opacity: 0.35 },
  ] as const;

  return (
    <svg
      viewBox="0 0 760 280"
      className="h-auto w-full select-none"
      role="img"
      aria-label="Seahorse XF 线粒体压力测试 OCR 动力学曲线示意图"
      style={{ fontFamily: FONT_FAMILY }}
    >
      <defs>
        <marker
          id="seahorse-bracket-arrow"
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-info-text)" />
        </marker>
      </defs>

      {/* Outer frame */}
      <rect
        x="1"
        y="1"
        width="758"
        height="278"
        rx="12"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-hairline)"
      />

      {/* Header */}
      <text
        x="24"
        y="34"
        fill="var(--brand-color-text)"
        fontSize="13"
        fontWeight="500"
      >
        Seahorse XF 线粒体压力测试 · OCR 动力学曲线
      </text>
      <text
        x="24"
        y="50"
        fill="var(--brand-color-text-secondary)"
        fontSize="11"
        fontWeight="400"
      >
        依次注入呼吸链调控剂，定量拆解细胞氧消耗速率（OCR）组成
      </text>

      {/* Horizontal grid lines */}
      <g stroke="var(--brand-color-hairline)" strokeWidth="0.9">
        {yTicks.map((tick) => (
          <line key={`ygrid-${tick.val}`} x1="82" y1={tick.y} x2="606" y2={tick.y} />
        ))}
      </g>

      {/* Shaded physiological region blocks */}
      {/* Non-mitochondrial floor */}
      <rect
        x="82"
        y="210"
        width="524"
        height="20"
        fill="var(--brand-color-neutral)"
        fillOpacity="0.18"
      />
      {/* Basal respiration */}
      <rect
        x="86"
        y="152"
        width="118"
        height="58"
        fill="var(--brand-color-primary)"
        fillOpacity="0.13"
      />
      {/* ATP-linked respiration */}
      <rect
        x="212"
        y="152"
        width="126"
        height="42"
        fill="var(--brand-color-warning)"
        fillOpacity="0.16"
      />
      {/* Proton leak */}
      <rect
        x="212"
        y="194"
        width="126"
        height="16"
        fill="var(--brand-color-neutral)"
        fillOpacity="0.16"
      />
      {/* Spare respiratory capacity */}
      <rect
        x="346"
        y="100"
        width="126"
        height="52"
        fill="var(--brand-color-success)"
        fillOpacity="0.16"
      />

      {/* Basal & Non-mito dashed reference guide lines */}
      <line
        x1="184"
        y1="152"
        x2="476"
        y2="152"
        stroke="var(--brand-color-primary)"
        strokeOpacity="0.45"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <line
        x1="82"
        y1="210"
        x2="606"
        y2="210"
        stroke="var(--brand-color-neutral)"
        strokeOpacity="0.6"
        strokeWidth="1"
        strokeDasharray="3 3"
      />

      {/* Vertical dashed injection port markers */}
      <line x1="208" y1="84" x2="208" y2="230" stroke="var(--brand-color-warning)" strokeWidth="1.4" strokeDasharray="4 3" />
      <line x1="342" y1="84" x2="342" y2="230" stroke="var(--brand-color-primary)" strokeWidth="1.4" strokeDasharray="4 3" />
      <line x1="476" y1="84" x2="476" y2="230" stroke="var(--brand-color-error)" strokeWidth="1.4" strokeDasharray="4 3" />

      {/* Port header badges */}
      <rect x="156" y="64" width="104" height="19" rx="9.5" fill="var(--brand-color-warning)" fillOpacity="0.14" stroke="var(--brand-color-warning)" strokeOpacity="0.55" />
      <text x="208" y="77" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="10.5" fontWeight="500">A · Oligomycin</text>

      <rect x="303" y="64" width="78" height="19" rx="9.5" fill="var(--brand-color-primary)" fillOpacity="0.14" stroke="var(--brand-color-primary)" strokeOpacity="0.55" />
      <text x="342" y="77" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="10.5" fontWeight="500">B · FCCP</text>

      <rect x="431" y="64" width="90" height="19" rx="9.5" fill="var(--brand-color-error)" fillOpacity="0.14" stroke="var(--brand-color-error)" strokeOpacity="0.55" />
      <text x="476" y="77" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="10.5" fontWeight="500">C · Rot + AA</text>

      {/* Maximal respiration vertical span arrow inside FCCP column */}
      <line
        x1="410"
        y1="110"
        x2="410"
        y2="207"
        stroke="var(--brand-color-info-text)"
        strokeWidth="1.3"
        markerStart="url(#seahorse-bracket-arrow)"
        markerEnd="url(#seahorse-bracket-arrow)"
      />

      {/* In-chart region labels */}
      <text x="145" y="185" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="11" fontWeight="500">
        基础呼吸
      </text>
      <text x="275" y="176" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="11" fontWeight="500">
        ATP 产生
      </text>
      <text x="275" y="206" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">
        质子漏
      </text>
      <rect x="378" y="122" width="64" height="16" rx="4" fill="var(--brand-color-bg-container)" fillOpacity="0.9" />
      <text x="410" y="133.5" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="10.5" fontWeight="500">
        备用潜能
      </text>
      <rect x="378" y="173" width="64" height="16" rx="4" fill="var(--brand-color-bg-container)" fillOpacity="0.9" />
      <text x="410" y="184.5" textAnchor="middle" fill="var(--brand-color-info-text)" fontSize="10.5" fontWeight="500">
        最大呼吸
      </text>
      <text x="544" y="225" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">
        非线粒体耗氧
      </text>

      {/* Main OCR trace curve */}
      <path
        d={curvePath}
        fill="none"
        stroke="var(--brand-color-info-text)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {points.map((pt, idx) => (
        <circle
          key={`ocr-pt-${idx}`}
          cx={pt.x}
          cy={pt.y}
          r="3.8"
          fill="var(--brand-color-bg-container)"
          stroke="var(--brand-color-info-text)"
          strokeWidth="1.9"
        />
      ))}

      {/* Axes */}
      <path
        d="M 82 86 L 82 230 L 606 230"
        fill="none"
        stroke="var(--brand-color-border)"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
      <text x="32" y="79" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">
        OCR (pmol/min)
      </text>
      {yTicks.map((tick) => (
        <text
          key={`ytick-${tick.val}`}
          x="74"
          y={tick.y + 3.5}
          textAnchor="end"
          fill="var(--brand-color-text-secondary)"
          fontSize="10"
          fontWeight="400"
        >
          {tick.val}
        </text>
      ))}
      {xTicks.map((tick) => (
        <text
          key={`xtick-${tick.val}`}
          x={tick.x}
          y="245"
          textAnchor="middle"
          fill="var(--brand-color-text-secondary)"
          fontSize="10"
          fontWeight="400"
        >
          {tick.val}
        </text>
      ))}
      <text x="344" y="261" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="11" fontWeight="400">
        时间 (min)
      </text>

      {/* Right parameter breakdown card */}
      <rect
        x="622"
        y="64"
        width="122"
        height="196"
        rx="8"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text x="634" y="83" fill="var(--brand-color-text)" fontSize="11" fontWeight="500">
        参数拆解公式
      </text>
      {legendItems.map((item, idx) => {
        const yBase = 104 + idx * 25.5;
        return (
          <g key={item.label}>
            <rect
              x="634"
              y={yBase - 8}
              width="9"
              height="9"
              rx="2"
              fill={item.color}
              fillOpacity={item.opacity}
            />
            <text x="649" y={yBase} fill="var(--brand-color-text)" fontSize="10.5" fontWeight="500">
              {item.label}
            </text>
            <text x="649" y={yBase + 12} fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">
              {item.sub}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function AutophagyTandemLc3Svg() {
  const normalYellowPuncta = [
    { cx: 584, cy: 90 },
    { cx: 604, cy: 114 },
    { cx: 634, cy: 82 },
  ] as const;

  const normalRedPuncta = [
    { cx: 590, cy: 106 },
    { cx: 620, cy: 98 },
    { cx: 646, cy: 114 },
    { cx: 668, cy: 88 },
    { cx: 686, cy: 104 },
    { cx: 666, cy: 118 },
  ] as const;

  const blockedYellowPuncta = [
    { cx: 454, cy: 222 },
    { cx: 472, cy: 238 },
    { cx: 486, cy: 220 },
    { cx: 500, cy: 236 },
    { cx: 516, cy: 222 },
    { cx: 528, cy: 239 },
    { cx: 462, cy: 242 },
  ] as const;

  return (
    <svg
      viewBox="0 0 760 280"
      className="h-auto w-full select-none"
      role="img"
      aria-label="mRFP-GFP-LC3 双荧光自噬流与酸性淬灭判读示意图"
      style={{ fontFamily: FONT_FAMILY }}
    >
      <defs>
        <marker
          id="autophagy-flow-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-primary)" />
        </marker>
        <marker
          id="autophagy-warn-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-warning)" />
        </marker>
      </defs>

      {/* Outer frame */}
      <rect
        x="1"
        y="1"
        width="758"
        height="278"
        rx="12"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-hairline)"
      />

      {/* Stage 1: Autophagosome (pH ~7.0) */}
      <rect
        x="16"
        y="16"
        width="210"
        height="168"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text x="121" y="36" textAnchor="middle" fill="var(--brand-color-text)" fontSize="12.5" fontWeight="500">
        ① 自噬体形成 (pH ~7.0)
      </text>
      <text x="121" y="51" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">
        中性腔室 · GFP 与 mRFP 均发光
      </text>

      {/* Double membrane autophagosome */}
      <circle
        cx="121"
        cy="101"
        r="34"
        fill="var(--brand-color-warning)"
        fillOpacity="0.14"
        stroke="var(--brand-color-border)"
        strokeWidth="1.8"
      />
      <circle
        cx="121"
        cy="101"
        r="28.5"
        fill="var(--brand-color-bg-container)"
        fillOpacity="0.7"
        stroke="var(--brand-color-primary)"
        strokeWidth="1.3"
        strokeDasharray="4 2.5"
      />

      {/* Paired intact GFP + mRFP tandem LC3 markers */}
      {[
        { x: 108, y: 92 },
        { x: 134, y: 95 },
        { x: 120, y: 114 },
      ].map((p, idx) => (
        <g key={`tandem-1-${idx}`}>
          <circle cx={p.x} cy={p.y} r="9" fill="var(--brand-color-warning)" fillOpacity="0.28" />
          <circle cx={p.x - 3.6} cy={p.y} r="3.8" fill="var(--brand-color-success)" />
          <circle cx={p.x + 3.6} cy={p.y} r="3.8" fill="var(--brand-color-error)" />
        </g>
      ))}

      <rect
        x="36"
        y="150"
        width="170"
        height="22"
        rx="6"
        fill="var(--brand-color-warning)"
        fillOpacity="0.16"
        stroke="var(--brand-color-warning)"
        strokeOpacity="0.45"
      />
      <text x="121" y="164.5" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="10.5" fontWeight="500">
        黄色斑点 · GFP⁺ / mRFP⁺
      </text>

      {/* Connector 1 -> 2: Lysosome fusion */}
      <text x="248" y="68" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
        溶酶体融合
      </text>
      <circle
        cx="248"
        cy="83"
        r="9"
        fill="var(--brand-color-error)"
        fillOpacity="0.2"
        stroke="var(--brand-color-error)"
        strokeWidth="1.2"
      />
      <text x="248" y="86.5" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="9" fontWeight="500">
        H⁺
      </text>
      <line
        x1="230"
        y1="103"
        x2="264"
        y2="103"
        stroke="var(--brand-color-primary)"
        strokeWidth="1.8"
        markerEnd="url(#autophagy-flow-arrow)"
      />
      <text x="248" y="119" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="10" fontWeight="400">
        pH 骤降
      </text>

      {/* Stage 2: Autolysosome (pH 4.5-5.0) */}
      <rect
        x="270"
        y="16"
        width="210"
        height="168"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text x="375" y="36" textAnchor="middle" fill="var(--brand-color-text)" fontSize="12.5" fontWeight="500">
        ② 自噬溶酶体 (pH 4.5–5.0)
      </text>
      <text x="375" y="51" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">
        酸性腔室 · GFP 淬灭，mRFP 稳定
      </text>

      {/* Single membrane acidic autolysosome */}
      <circle
        cx="375"
        cy="99"
        r="32"
        fill="var(--brand-color-error)"
        fillOpacity="0.14"
        stroke="var(--brand-color-error)"
        strokeWidth="1.8"
      />
      <text x="375" y="79" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="9.5" fontWeight="400">
        H⁺ 酸性环境
      </text>

      {/* Quenched GFP (hollow dashed) + bright mRFP (solid red) */}
      {[
        { x: 360, y: 96 },
        { x: 389, y: 96 },
        { x: 374, y: 114 },
      ].map((p, idx) => (
        <g key={`tandem-2-${idx}`}>
          <circle
            cx={p.x - 3.6}
            cy={p.y}
            r="3.8"
            fill="var(--brand-color-success)"
            fillOpacity="0.16"
            stroke="var(--brand-color-success-text)"
            strokeWidth="1"
            strokeDasharray="1.8 1.5"
          />
          <circle cx={p.x + 3.6} cy={p.y} r="4.2" fill="var(--brand-color-error)" />
        </g>
      ))}
      <text x="375" y="143" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">
        GFP pKa ~6.0 淬灭 · mRFP pKa ~4.5 保留
      </text>

      <rect
        x="290"
        y="150"
        width="170"
        height="22"
        rx="6"
        fill="var(--brand-color-error)"
        fillOpacity="0.16"
        stroke="var(--brand-color-error)"
        strokeOpacity="0.45"
      />
      <text x="375" y="164.5" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="10.5" fontWeight="500">
        纯红斑点 · GFP⁻ / mRFP⁺
      </text>

      {/* Connector 2 -> 3 */}
      <line
        x1="486"
        y1="103"
        x2="514"
        y2="103"
        stroke="var(--brand-color-primary)"
        strokeWidth="1.8"
        markerEnd="url(#autophagy-flow-arrow)"
      />
      <text x="500" y="119" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
        判读
      </text>

      {/* Stage 3: Fluorescence microscopy readout (normal flux) */}
      <rect
        x="520"
        y="16"
        width="224"
        height="168"
        rx="10"
        fill="var(--brand-color-bg-subtle)"
        stroke="var(--brand-color-hairline)"
      />
      <text x="632" y="36" textAnchor="middle" fill="var(--brand-color-text)" fontSize="12.5" fontWeight="500">
        ③ 荧光斑点判读（畅通）
      </text>
      <text x="632" y="51" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="10.5" fontWeight="400">
        红点显著增多，黄→红转化顺利
      </text>

      {/* Microscopy FOV preview */}
      <rect
        x="540"
        y="62"
        width="184"
        height="76"
        rx="8"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-border)"
      />
      {/* Faint cell silhouette */}
      <ellipse
        cx="632"
        cy="100"
        rx="78"
        ry="30"
        fill="var(--brand-color-primary)"
        fillOpacity="0.06"
        stroke="var(--brand-color-hairline)"
        strokeDasharray="3 3"
      />
      {normalYellowPuncta.map((pt, idx) => (
        <circle key={`ny-${idx}`} cx={pt.cx} cy={pt.cy} r="4.8" fill="var(--brand-color-warning)" />
      ))}
      {normalRedPuncta.map((pt, idx) => (
        <circle key={`nr-${idx}`} cx={pt.cx} cy={pt.cy} r="4.8" fill="var(--brand-color-error)" />
      ))}

      <rect
        x="540"
        y="150"
        width="184"
        height="22"
        rx="6"
        fill="var(--brand-color-primary)"
        fillOpacity="0.14"
        stroke="var(--brand-color-primary)"
        strokeOpacity="0.4"
      />
      <text x="632" y="164.5" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="10.5" fontWeight="500">
        自噬流畅通（降解活跃）
      </text>

      {/* Bottom comparison strip: BafA1 / CQ blockade */}
      <rect
        x="16"
        y="198"
        width="728"
        height="66"
        rx="10"
        fill="var(--brand-color-warning)"
        fillOpacity="0.08"
        stroke="var(--brand-color-warning)"
        strokeOpacity="0.5"
      />
      <text x="34" y="224" fill="var(--brand-color-warning-text)" fontSize="12" fontWeight="500">
        阻断对照：BafA1 / 氯喹 (CQ)
      </text>
      <text x="34" y="244" fill="var(--brand-color-text-secondary)" fontSize="10.5" fontWeight="400">
        抑制溶酶体酸化或阻断自噬体-溶酶体融合 → GFP 无法淬灭
      </text>

      <line
        x1="392"
        y1="231"
        x2="424"
        y2="231"
        stroke="var(--brand-color-warning)"
        strokeWidth="1.8"
        markerEnd="url(#autophagy-warn-arrow)"
      />

      {/* Blocked FOV box: crowded yellow, scarce red */}
      <rect
        x="434"
        y="209"
        width="112"
        height="44"
        rx="7"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-warning)"
        strokeOpacity="0.55"
      />
      {blockedYellowPuncta.map((pt, idx) => (
        <circle key={`by-${idx}`} cx={pt.cx} cy={pt.cy} r="4.5" fill="var(--brand-color-warning)" />
      ))}

      {/* Blockade verdict */}
      <rect
        x="560"
        y="211"
        width="168"
        height="40"
        rx="6"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-warning)"
        strokeOpacity="0.45"
      />
      <text x="644" y="228" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="11" fontWeight="500">
        大量黄点堆积 · 缺乏红点
      </text>
      <text x="644" y="243" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
        判读：自噬流受阻（非激活）
      </text>
    </svg>
  );
}

function MihcTsaCycleSvg() {
  const cardOrigins = [16, 203, 390, 577] as const;
  const cardW = 166;
  const swatchColors = [
    'var(--brand-color-primary)',
    'var(--brand-color-warning)',
    'var(--brand-color-error)',
    'var(--brand-presets-purple-5)',
    'var(--brand-presets-blue-5)',
  ] as const;

  const renderFluorStar = (cx: number, cy: number, color: string, opacity = 1) => (
    <path
      d={`M ${cx} ${cy - 6} L ${cx + 2.2} ${cy - 2.2} L ${cx + 6} ${cy} L ${cx + 2.2} ${cy + 2.2} L ${cx} ${cy + 6} L ${cx - 2.2} ${cy + 2.2} L ${cx - 6} ${cy} L ${cx - 2.2} ${cy - 2.2} Z`}
      fill={color}
      fillOpacity={opacity}
    />
  );

  return (
    <svg
      viewBox="0 0 760 280"
      className="h-auto w-full select-none"
      role="img"
      aria-label="mIHC TSA 酪胺共价沉积与热修复洗脱循环示意图"
      style={{ fontFamily: FONT_FAMILY }}
    >
      <defs>
        <marker
          id="mihc-step-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5.5"
          markerHeight="5.5"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-primary)" />
        </marker>
        <marker
          id="mihc-loop-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--brand-color-info-text)" />
        </marker>
      </defs>

      {/* Outer frame */}
      <rect
        x="1"
        y="1"
        width="758"
        height="278"
        rx="12"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-hairline)"
      />

      {/* Header */}
      <text x="24" y="34" fill="var(--brand-color-text)" fontSize="13" fontWeight="500">
        mIHC / TSA 酪胺共价沉积与热修复洗脱循环
      </text>
      <text x="24" y="50" fill="var(--brand-color-text-secondary)" fontSize="11" fontWeight="400">
        荧光基团通过共价键锚定于组织酪氨酸残基，微波洗脱旧抗体后不脱落
      </text>

      {/* 4 card backgrounds */}
      {cardOrigins.map((x, idx) => (
        <rect
          key={`card-${idx}`}
          x={x}
          y="64"
          width={cardW}
          height="152"
          rx="10"
          fill="var(--brand-color-bg-subtle)"
          stroke="var(--brand-color-hairline)"
        />
      ))}

      {/* Inter-card arrows */}
      {[182, 369, 556].map((x, idx) => (
        <line
          key={`arrow-${idx}`}
          x1={x + 2}
          y1="140"
          x2={x + 19}
          y2="140"
          stroke="var(--brand-color-primary)"
          strokeWidth="1.7"
          markerEnd="url(#mihc-step-arrow)"
        />
      ))}

      {/* CARD 1: Primary Ab + HRP Secondary Ab binding */}
      <g>
        <text x="99" y="83" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11.5" fontWeight="500">
          ① 一抗 + HRP 二抗
        </text>
        <text x="99" y="98" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
          非共价结合靶标 1
        </text>
        {/* Tissue surface */}
        <rect x="34" y="169" width="130" height="10" rx="3" fill="var(--brand-color-border)" fillOpacity="0.4" />
        {/* Flanking Tyr stalks */}
        <line x1="65" y1="169" x2="65" y2="157" stroke="var(--brand-color-text-secondary)" strokeWidth="1.4" />
        <circle cx="65" cy="155" r="3" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-text-secondary)" strokeWidth="1.2" />
        <line x1="133" y1="169" x2="133" y2="157" stroke="var(--brand-color-text-secondary)" strokeWidth="1.4" />
        <circle cx="133" cy="155" r="3" fill="var(--brand-color-bg-container)" stroke="var(--brand-color-text-secondary)" strokeWidth="1.2" />
        <text x="65" y="189" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">Tyr</text>
        <text x="133" y="189" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="9.5" fontWeight="400">Tyr</text>
        {/* Target antigen 1 */}
        <rect x="91" y="157" width="16" height="12" rx="3" fill="var(--brand-color-primary)" fillOpacity="0.28" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
        {/* Primary Y antibody */}
        <path d="M 99 156 L 99 142 M 99 142 L 88 132 M 99 142 L 110 132" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.8" strokeLinecap="round" />
        {/* Secondary HRP antibody */}
        <path d="M 110 131 L 120 121 M 120 121 L 116 112 M 120 121 L 130 117" fill="none" stroke="var(--brand-color-warning)" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="133" cy="116" r="9.2" fill="var(--brand-color-warning)" fillOpacity="0.26" stroke="var(--brand-color-warning)" strokeWidth="1.2" />
        <text x="133" y="119" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="8" fontWeight="500">HRP</text>
        <text x="99" y="205" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
          靶标识别（可逆结合）
        </text>
      </g>

      {/* CARD 2: HRP catalyzes fluorescent tyramide covalent deposition */}
      <g>
        <text x="286" y="83" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11.5" fontWeight="500">
          ② 酪胺自由基共价沉积
        </text>
        <text x="286" y="98" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
          HRP 催化荧光酪胺锚定
        </text>
        <rect x="221" y="169" width="130" height="10" rx="3" fill="var(--brand-color-border)" fillOpacity="0.4" />
        {/* Target antigen 1 */}
        <rect x="278" y="157" width="16" height="12" rx="3" fill="var(--brand-color-primary)" fillOpacity="0.28" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
        {/* Primary & Secondary Ab */}
        <path d="M 286 156 L 286 142 M 286 142 L 275 132 M 286 142 L 297 132" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M 297 131 L 307 121 M 307 121 L 303 112 M 307 121 L 317 117" fill="none" stroke="var(--brand-color-warning)" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="320" cy="116" r="9.2" fill="var(--brand-color-warning)" fillOpacity="0.26" stroke="var(--brand-color-warning)" strokeWidth="1.2" />
        <text x="320" y="119" textAnchor="middle" fill="var(--brand-color-warning-text)" fontSize="8" fontWeight="500">HRP</text>
        {/* Dashed catalytic rays */}
        <path d="M 314 123 Q 290 132 254 148 M 322 124 Q 326 136 322 148" fill="none" stroke="var(--brand-color-primary)" strokeWidth="1.1" strokeDasharray="3 2.5" />
        {/* Covalently bonded fluorophore stars on Tyr */}
        <line x1="252" y1="169" x2="252" y2="155" stroke="var(--brand-color-primary)" strokeWidth="2.1" />
        {renderFluorStar(252, 152, 'var(--brand-color-primary)')}
        <line x1="320" y1="169" x2="320" y2="155" stroke="var(--brand-color-primary)" strokeWidth="2.1" />
        {renderFluorStar(320, 152, 'var(--brand-color-primary)')}
        <text x="252" y="189" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="9.5" fontWeight="500">Ar-OH</text>
        <text x="320" y="189" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="9.5" fontWeight="500">共价键</text>
        <text x="286" y="205" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="10" fontWeight="500">
          荧光基团牢固共价锚定
        </text>
      </g>

      {/* CARD 3: HIER microwave / heat stripping */}
      <g>
        <text x="473" y="83" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11.5" fontWeight="500">
          ③ 热修复 (HIER) 洗脱
        </text>
        <text x="473" y="98" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
          剥离非共价旧抗体
        </text>
        <rect x="408" y="169" width="130" height="10" rx="3" fill="var(--brand-color-border)" fillOpacity="0.4" />
        {/* Wavy heat lines */}
        {[424, 473, 522].map((hx, idx) => (
          <path
            key={`heat-${idx}`}
            d={`M ${hx} 150 Q ${hx - 4} 142 ${hx} 135 Q ${hx + 4} 128 ${hx} 121`}
            fill="none"
            stroke="var(--brand-color-error)"
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
        ))}
        {/* Target antigen 1 exposed again */}
        <rect x="465" y="157" width="16" height="12" rx="3" fill="var(--brand-color-primary)" fillOpacity="0.24" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
        {/* Detached faded antibodies drifting upward */}
        <g opacity="0.45">
          <path d="M 465 130 L 460 120 M 460 120 L 450 116 M 460 120 L 463 110" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.5" strokeDasharray="3 2" strokeLinecap="round" />
          <path d="M 488 124 L 496 116 M 496 116 L 492 108 M 496 116 L 505 113" fill="none" stroke="var(--brand-color-warning)" strokeWidth="1.5" strokeDasharray="3 2" strokeLinecap="round" />
        </g>
        {/* Preserved covalent fluorophore stars */}
        <line x1="439" y1="169" x2="439" y2="155" stroke="var(--brand-color-primary)" strokeWidth="2.1" />
        <circle cx="439" cy="152" r="9" fill="var(--brand-color-primary)" fillOpacity="0.16" />
        {renderFluorStar(439, 152, 'var(--brand-color-primary)')}
        <line x1="507" y1="169" x2="507" y2="155" stroke="var(--brand-color-primary)" strokeWidth="2.1" />
        <circle cx="507" cy="152" r="9" fill="var(--brand-color-primary)" fillOpacity="0.16" />
        {renderFluorStar(507, 152, 'var(--brand-color-primary)')}
        <text x="473" y="189" textAnchor="middle" fill="var(--brand-color-success-text)" fontSize="9.5" fontWeight="400">
          荧光保留不脱落
        </text>
        <text x="473" y="205" textAnchor="middle" fill="var(--brand-color-error-text)" fontSize="10" fontWeight="500">
          抗体洗脱 · 信号留存
        </text>
      </g>

      {/* CARD 4: Next round same-species multiplex staining */}
      <g>
        <text x="660" y="83" textAnchor="middle" fill="var(--brand-color-text)" fontSize="11.5" fontWeight="500">
          ④ 下一轮同种属叠染
        </text>
        <text x="660" y="98" textAnchor="middle" fill="var(--brand-color-text-secondary)" fontSize="10" fontWeight="400">
          新靶标 + 新荧光素
        </text>
        <rect x="595" y="169" width="130" height="10" rx="3" fill="var(--brand-color-border)" fillOpacity="0.4" />
        {/* Preserved Target 1 + emerald fluor */}
        <rect x="619" y="157" width="14" height="12" rx="3" fill="var(--brand-color-primary)" fillOpacity="0.24" stroke="var(--brand-color-primary)" strokeWidth="1.2" />
        <line x1="606" y1="169" x2="606" y2="155" stroke="var(--brand-color-primary)" strokeWidth="2" />
        {renderFluorStar(606, 152, 'var(--brand-color-primary)')}
        <line x1="646" y1="169" x2="646" y2="155" stroke="var(--brand-color-primary)" strokeWidth="2" />
        {renderFluorStar(646, 152, 'var(--brand-color-primary)')}
        {/* New Target 2 + fresh Ab + amber fluor */}
        <rect x="687" y="157" width="14" height="12" rx="3" fill="var(--brand-color-warning)" fillOpacity="0.28" stroke="var(--brand-color-warning)" strokeWidth="1.2" />
        <path d="M 694 156 L 694 142 M 694 142 L 684 132 M 694 142 L 704 132" fill="none" stroke="var(--brand-color-text)" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="674" y1="169" x2="674" y2="155" stroke="var(--brand-color-warning)" strokeWidth="2" />
        {renderFluorStar(674, 152, 'var(--brand-color-warning)')}
        <line x1="714" y1="169" x2="714" y2="155" stroke="var(--brand-color-warning)" strokeWidth="2" />
        {renderFluorStar(714, 152, 'var(--brand-color-warning)')}
        {/* 4-7 plex + DAPI palette dots */}
        {swatchColors.map((color, idx) => (
          <circle key={`swatch-${idx}`} cx={636 + idx * 12} cy="190" r="3.6" fill={color} />
        ))}
        <text x="660" y="205" textAnchor="middle" fill="var(--brand-color-text)" fontSize="10" fontWeight="500">
          4–7 色叠染 + 末轮 DAPI
        </text>
      </g>

      {/* Cyclic return arrow from card 4 back to card 1 */}
      <path
        d="M 660 216 L 660 245 Q 660 251 654 251 L 105 251 Q 99 251 99 245 L 99 221"
        fill="none"
        stroke="var(--brand-color-info-text)"
        strokeWidth="1.6"
        strokeDasharray="5 3.5"
        markerEnd="url(#mihc-loop-arrow)"
      />
      <rect
        x="236"
        y="240"
        width="288"
        height="21"
        rx="10.5"
        fill="var(--brand-color-bg-container)"
        stroke="var(--brand-color-info-border)"
      />
      <text
        x="380"
        y="254"
        textAnchor="middle"
        fill="var(--brand-color-info-text)"
        fontSize="10.5"
        fontWeight="500"
      >
        返回步骤 ① · 更换靶标一抗循环叠染（兼容同种属）
      </text>
    </svg>
  );
}

export const schematicsGroupA: readonly ProtocolSchematicEntry[] = [
  {
    id: 'hemocytometer-grid',
    title: '血球计数板四角色区与压线计数原则',
    subtitle: '四角大方格容积换算、上左计入/下右排除边界与台盼蓝活死鉴别',
    caption:
      '标准改进型 Neubauer 血球计数板计数四角 4 个大方格（各 1 mm × 1 mm × 0.1 mm = 10⁻⁴ mL），遵循“计上不计下、计左不计右”避免重复计数；透亮未着色为活细胞，台盼蓝着色为死细胞。',
    renderSvg: () => <HemocytometerGridSvg />,
  },
  {
    id: 'organoid-dome-chip',
    title: '基质胶倒置穹顶包埋与器官芯片跨膜屏障（TEER）',
    subtitle: '3D 类器官倒置防沉底成胶与双腔流道跨膜电阻实时评估',
    caption:
      '左图展示 4℃ 液态点胶后立即翻转培养板于 37℃ 聚合，避免类器官贴壁沉底；右图为双腔微流控器官芯片截面，通过电极测量扣除空白后的跨膜电阻（TEER = (R总 − R空白) × 膜面积）。',
    renderSvg: () => <OrganoidDomeChipSvg />,
  },
  {
    id: 'seahorse-mito-stress',
    title: 'Seahorse XF 线粒体压力测试 OCR 动力学曲线',
    subtitle: 'Oligomycin、FCCP 与 Rotenone/Antimycin A 序贯注入解析呼吸参数',
    caption:
      '依次注入 Oligomycin 阻断 ATP 合酶（下降部分为 ATP 偶联呼吸）、FCCP 解偶联剂诱发最大呼吸、Rotenone + Antimycin A 阻断复合物 I/III 确定非线粒体耗氧基线，进而定量拆解质子漏与备用呼吸潜能。',
    renderSvg: () => <SeahorseMitoStressSvg />,
  },
  {
    id: 'autophagy-tandem-lc3',
    title: 'mRFP-GFP-LC3 双荧光自噬流与酸性淬灭判读',
    subtitle: '利用 GFP 与 mRFP 的 pKa 差异区分中性自噬体与酸性自噬溶酶体',
    caption:
      '自噬体（pH ~7.0）中 GFP 与 mRFP 共发光呈黄色斑点；与溶酶体融合酸化（pH 4.5–5.0）后 GFP 酸性淬灭而 mRFP 保留呈纯红斑点。使用 BafA1/CQ 阻断时黄点大量堆积且缺乏红点，提示自噬流受阻。',
    renderSvg: () => <AutophagyTandemLc3Svg />,
  },
  {
    id: 'mihc-tsa-cycle',
    title: 'mIHC / TSA 酪胺共价沉积与热修复洗脱循环',
    subtitle: '酪胺自由基共价锚定实现 4–7 色同种属一抗多轮叠染',
    caption:
      'HRP 催化荧光酪胺形成自由基并与靶标周围酪氨酸残基（Ar-OH）共价结合，后续经微波或热修复（HIER）剥离非共价抗体时荧光信号保留不脱落，从而支持同种属一抗循环叠染并最终以 DAPI 复染封片。',
    renderSvg: () => <MihcTsaCycleSvg />,
  },
];
