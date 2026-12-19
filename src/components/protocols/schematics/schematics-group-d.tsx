import type { ProtocolSchematicEntry } from './schematic-types';

const BG = 'var(--brand-color-bg-container)';
const BG_SUBTLE = 'var(--brand-color-bg-subtle)';
const BORDER = 'var(--brand-color-border)';
const HAIRLINE = 'var(--brand-color-hairline)';
const TEXT = 'var(--brand-color-text)';
const TEXT_SEC = 'var(--brand-color-text-secondary)';
const PRIMARY = 'var(--brand-color-primary)';
const WARNING = 'var(--brand-color-warning)';
const ERROR = 'var(--brand-color-error)';
const SUCCESS = 'var(--brand-color-success)';

export const schematicsGroupD: readonly ProtocolSchematicEntry[] = [
  {
    id: 'mouse-dosing-routes',
    title: '实验小鼠四种常用给药途径进针角度与容积上限对比',
    subtitle: 'IP · IV · PO · SC 解剖定位、进针方向与单次给药容积控制',
    caption:
      '腹腔、尾静脉、经口灌胃与皮下四类常用给药途径须严格控制进针角度、解剖避让区与按体重折算的单次最大给药容积，减少组织外渗与误伤风险。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="实验小鼠四种常用给药途径进针角度与容积上限对比：腹腔注射、尾静脉注射、经口灌胃与皮下注射"
      >
        <defs>
          <marker
            id="d1-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={PRIMARY} />
          </marker>
          <marker
            id="d1-arrow-sec"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.2 L 7 4 L 0 6.8 z" fill={TEXT_SEC} />
          </marker>
        </defs>

        <rect x="0" y="0" width="760" height="280" rx="10" fill={BG} />

        <text
          x="380"
          y="21"
          textAnchor="middle"
          fontSize="12.5"
          fontWeight="500"
          fill={TEXT}
        >
          实验小鼠四种常用给药途径进针角度与容积上限对比
        </text>

        {/* ========== CARD 1: 腹腔注射 (IP) ========== */}
        <g>
          <rect x="16" y="34" width="173" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <rect x="26" y="43" width="26" height="16" rx="4" fill={PRIMARY} fillOpacity="0.18" stroke={PRIMARY} strokeWidth="0.7" />
          <text x="39" y="54.5" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={PRIMARY}>
            IP
          </text>
          <text x="58" y="55" fontSize="11" fontWeight="500" fill={TEXT}>
            腹腔注射
          </text>
          <text x="179" y="54.5" textAnchor="end" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            头低臀高
          </text>
          <line x1="26" y1="66" x2="179" y2="66" stroke={HAIRLINE} strokeWidth="1" />

          {/* Tilted supine mouse silhouette */}
          <g transform="translate(102, 134) rotate(-14)">
            {/* Tail */}
            <path d="M 46 2 C 58 6, 65 -4, 70 -14" fill="none" stroke={BORDER} strokeWidth="1.8" strokeLinecap="round" />
            {/* Hind & fore legs */}
            <ellipse cx="32" cy="-21" rx="8" ry="4" fill={BG} stroke={BORDER} strokeWidth="0.9" />
            <ellipse cx="32" cy="21" rx="8" ry="4" fill={BG} stroke={BORDER} strokeWidth="0.9" />
            <ellipse cx="-24" cy="-19" rx="6" ry="3.5" fill={BG} stroke={BORDER} strokeWidth="0.9" />
            <ellipse cx="-24" cy="19" rx="6" ry="3.5" fill={BG} stroke={BORDER} strokeWidth="0.9" />
            {/* Ears */}
            <circle cx="-42" cy="-12" r="5" fill={BG} stroke={BORDER} strokeWidth="0.9" />
            <circle cx="-42" cy="12" r="5" fill={BG} stroke={BORDER} strokeWidth="0.9" />
            {/* Body */}
            <ellipse cx="6" cy="0" rx="40" ry="24" fill={BG} stroke={BORDER} strokeWidth="1.2" />
            {/* Head */}
            <ellipse cx="-37" cy="0" rx="13" ry="11" fill={BG} stroke={BORDER} strokeWidth="1.2" />
            <circle cx="-48" cy="0" r="1.4" fill={TEXT_SEC} />

            {/* Abdominal quadrant overlay */}
            <line x1="-10" y1="0" x2="40" y2="0" stroke={HAIRLINE} strokeWidth="0.8" strokeDasharray="2 2" />
            <line x1="15" y1="-21" x2="15" y2="21" stroke={HAIRLINE} strokeWidth="0.8" strokeDasharray="2 2" />

            {/* Left-side cecum (avoid) */}
            <path
              d="M 18 -4 C 24 -16, 36 -14, 34 -4 C 31 -1, 22 -1, 18 -4 Z"
              fill={WARNING}
              fillOpacity="0.22"
              stroke={WARNING}
              strokeWidth="0.9"
            />
            {/* Midline bladder (avoid) */}
            <ellipse cx="34" cy="0" rx="5.5" ry="4" fill={ERROR} fillOpacity="0.22" stroke={ERROR} strokeWidth="0.9" />
            {/* Right lower quadrant safe zone */}
            <path
              d="M 15 1 L 34 1 C 32 14, 24 19, 15 20 Z"
              fill={SUCCESS}
              fillOpacity="0.24"
              stroke={SUCCESS}
              strokeWidth="0.9"
              strokeDasharray="2 1.5"
            />
          </g>

          {/* Organ micro-labels */}
          <text x="131" y="95" fontSize="8" fontWeight="400" fill={WARNING}>
            避开盲肠
          </text>
          <line x1="130" y1="98" x2="128" y2="115" stroke={WARNING} strokeWidth="0.7" />
          <text x="150" y="128" fontSize="8" fontWeight="400" fill={ERROR}>
            膀胱
          </text>
          <line x1="149" y1="126" x2="137" y2="126" stroke={ERROR} strokeWidth="0.7" />

          {/* Reference plane + 30-45 deg syringe entering RLQ */}
          <line x1="126" y1="142" x2="164" y2="142" stroke={TEXT_SEC} strokeWidth="0.7" strokeDasharray="2 2" />
          <path d="M 140 142 A 16 16 0 0 1 136 151" fill="none" stroke={PRIMARY} strokeWidth="0.9" />
          <text x="145" y="151" fontSize="7.8" fontWeight="500" fill={PRIMARY}>
            30°–45°
          </text>
          {/* Needle */}
          <line x1="124" y1="140" x2="143" y2="159" stroke={TEXT} strokeWidth="1.4" strokeLinecap="round" />
          <rect
            x="143"
            y="155"
            width="22"
            height="7"
            rx="1.5"
            transform="rotate(45 143 158.5)"
            fill={PRIMARY}
            fillOpacity="0.20"
            stroke={PRIMARY}
            strokeWidth="1"
          />
          <line x1="158" y1="174" x2="165" y2="181" stroke={PRIMARY} strokeWidth="1.6" strokeLinecap="round" />
          <text x="30" y="96" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            头低仰卧
          </text>
          <line x1="28" y1="100" x2="54" y2="112" stroke={TEXT_SEC} strokeWidth="0.7" strokeDasharray="2 1.5" />
          <text x="28" y="185" fontSize="8" fontWeight="500" fill={SUCCESS}>
            右下腹安全区
          </text>
          <line x1="78" y1="181" x2="120" y2="143" stroke={SUCCESS} strokeWidth="0.7" />

          {/* Footer specs */}
          <line x1="26" y1="199" x2="179" y2="199" stroke={HAIRLINE} strokeWidth="1" />
          <text x="102.5" y="214" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={TEXT}>
            右下腹象限 30°–45°
          </text>
          <text x="102.5" y="229" textAnchor="middle" fontSize="8.5" fontWeight="400" fill={TEXT_SEC}>
            避开左侧盲肠与中线膀胱
          </text>
          <rect x="44" y="238" width="117" height="19" rx="9.5" fill={PRIMARY} fillOpacity="0.16" stroke={PRIMARY} strokeWidth="0.8" />
          <text x="102.5" y="250.5" textAnchor="middle" fontSize="9" fontWeight="500" fill={PRIMARY}>
            ≤ 10 mL/kg
          </text>
        </g>

        {/* ========== CARD 2: 尾静脉注射 (IV) ========== */}
        <g>
          <rect x="201" y="34" width="173" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <rect x="211" y="43" width="26" height="16" rx="4" fill={WARNING} fillOpacity="0.18" stroke={WARNING} strokeWidth="0.7" />
          <text x="224" y="54.5" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={WARNING}>
            IV
          </text>
          <text x="243" y="55" fontSize="11" fontWeight="500" fill={TEXT}>
            尾静脉注射
          </text>
          <text x="364" y="54.5" textAnchor="end" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            双侧平行
          </text>
          <line x1="211" y1="66" x2="364" y2="66" stroke={HAIRLINE} strokeWidth="1" />

          {/* Warm water vasodilation badge */}
          <rect x="213" y="75" width="112" height="18" rx="4" fill={WARNING} fillOpacity="0.15" stroke={WARNING} strokeWidth="0.7" />
          <path d="M 220 84 q 2.5 -3 5 0 t 5 0" fill="none" stroke={WARNING} strokeWidth="1" />
          <text x="234" y="87" fontSize="8.2" fontWeight="400" fill={WARNING}>
            38–42℃ 温水扩血管
          </text>

          {/* Dorsal tail schematic (proximal left -> distal right) */}
          <text x="215" y="109" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            近心端
          </text>
          <text x="358" y="109" textAnchor="end" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            远心端
          </text>
          <path
            d="M 213 116 L 357 122 L 357 136 L 213 142 Z"
            fill={BG}
            stroke={BORDER}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Central artery (subtle dashed) */}
          <line x1="216" y1="129" x2="354" y2="129" stroke={HAIRLINE} strokeWidth="1.1" strokeDasharray="3 2" />
          {/* Upper lateral tail vein */}
          <path d="M 215 120 L 354 125" fill="none" stroke={PRIMARY} strokeWidth="2.4" strokeOpacity="0.65" strokeLinecap="round" />
          {/* Lower lateral tail vein (target) */}
          <path d="M 215 138 L 354 133" fill="none" stroke={PRIMARY} strokeWidth="2.6" strokeLinecap="round" />
          <text x="290" y="114.5" textAnchor="middle" fontSize="7.4" fontWeight="400" fill={PRIMARY}>
            侧尾静脉
          </text>

          {/* Distal -> proximal arrow */}
          <line x1="330" y1="104" x2="250" y2="104" stroke={PRIMARY} strokeWidth="1" markerEnd="url(#d1-arrow-primary)" />

          {/* Needle entering lower vein at <15 deg */}
          <line x1="286" y1="136" x2="336" y2="147" stroke={TEXT} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M 304 136 A 18 18 0 0 1 302 141" fill="none" stroke={WARNING} strokeWidth="0.9" />
          <text x="282" y="157" textAnchor="end" fontSize="8.5" fontWeight="500" fill={WARNING}>
            &lt; 15° 平行进针
          </text>
          {/* Syringe hub flashback indicator */}
          <rect
            x="336"
            y="143"
            width="28"
            height="8"
            rx="1.5"
            transform="rotate(12 336 147)"
            fill={WARNING}
            fillOpacity="0.20"
            stroke={WARNING}
            strokeWidth="1"
          />
          <circle cx="337" cy="147.2" r="2.2" fill={ERROR} fillOpacity="0.7" />
          <text x="336" y="172" textAnchor="middle" fontSize="8" fontWeight="400" fill={SUCCESS}>
            无阻力 · 回血通畅
          </text>
          <line x1="337" y1="163" x2="337" y2="152" stroke={SUCCESS} strokeWidth="0.7" strokeDasharray="1.5 1.5" />

          {/* Small cross-section inset */}
          <g transform="translate(239, 173)">
            <circle cx="0" cy="0" r="14" fill={BG} stroke={BORDER} strokeWidth="1" />
            <circle cx="0" cy="0" r="4" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="0.7" />
            <circle cx="-8.5" cy="0" r="2.2" fill={PRIMARY} />
            <circle cx="8.5" cy="0" r="2.2" fill={PRIMARY} />
            <circle cx="0" cy="8.5" r="1.8" fill={ERROR} fillOpacity="0.55" />
            <text x="20" y="3" fontSize="7.6" fontWeight="400" fill={TEXT_SEC}>
              尾横切面
            </text>
          </g>

          {/* Footer specs */}
          <line x1="211" y1="199" x2="364" y2="199" stroke={HAIRLINE} strokeWidth="1" />
          <text x="287.5" y="214" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={TEXT}>
            两侧尾静脉平行 &lt;15°
          </text>
          <text x="287.5" y="229" textAnchor="middle" fontSize="8.5" fontWeight="400" fill={TEXT_SEC}>
            由远心端向近心端进针
          </text>
          <rect x="224" y="238" width="127" height="19" rx="9.5" fill={WARNING} fillOpacity="0.16" stroke={WARNING} strokeWidth="0.8" />
          <text x="287.5" y="250.5" textAnchor="middle" fontSize="9" fontWeight="500" fill={WARNING}>
            ≤ 5 mL/kg 缓推
          </text>
        </g>

        {/* ========== CARD 3: 经口灌胃 (PO) ========== */}
        <g>
          <rect x="386" y="34" width="173" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <rect x="396" y="43" width="26" height="16" rx="4" fill={PRIMARY} fillOpacity="0.18" stroke={PRIMARY} strokeWidth="0.7" />
          <text x="409" y="54.5" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={PRIMARY}>
            PO
          </text>
          <text x="428" y="55" fontSize="11" fontWeight="500" fill={TEXT}>
            经口灌胃
          </text>
          <text x="549" y="54.5" textAnchor="end" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            圆头灌胃针
          </text>
          <line x1="396" y1="66" x2="549" y2="66" stroke={HAIRLINE} strokeWidth="1" />

          {/* Sagittal profile of upright mouse head/neck/chest */}
          <path
            d="M 466 86 C 456 84, 446 92, 448 101 C 450 107, 456 109, 454 118 C 446 135, 444 166, 454 188 L 498 188 C 508 164, 504 128, 492 110 C 490 98, 482 86, 466 86 Z"
            fill={BG}
            stroke={BORDER}
            strokeWidth="1.2"
          />
          {/* Ear & eye */}
          <circle cx="481" cy="92" r="4.5" fill={BG} stroke={BORDER} strokeWidth="0.9" />
          <circle cx="461" cy="93" r="1.6" fill={TEXT_SEC} />
          {/* Trachea (anterior, avoid) */}
          <path d="M 463 111 L 463 145" fill="none" stroke={ERROR} strokeWidth="3.5" strokeOpacity="0.22" />
          <path d="M 463 112 L 463 144" fill="none" stroke={ERROR} strokeWidth="1" strokeDasharray="2 2.5" />
          <text x="433" y="138" textAnchor="end" fontSize="8" fontWeight="400" fill={ERROR}>
            气管×
          </text>
          <line x1="435" y1="135" x2="461" y2="132" stroke={ERROR} strokeWidth="0.7" />
          {/* Esophagus (posterior, target) */}
          <path d="M 472 108 C 474 126, 476 144, 475 162" fill="none" stroke={PRIMARY} strokeWidth="4.2" strokeOpacity="0.20" />
          <path d="M 472 108 C 474 126, 476 144, 475 162" fill="none" stroke={PRIMARY} strokeWidth="1" />
          {/* Stomach */}
          <path
            d="M 466 164 C 464 159, 486 158, 490 166 C 493 176, 478 183, 468 178 C 462 175, 462 169, 466 164 Z"
            fill={SUCCESS}
            fillOpacity="0.20"
            stroke={SUCCESS}
            strokeWidth="1"
          />
          <text x="478" y="174" textAnchor="middle" fontSize="7.6" fontWeight="500" fill={SUCCESS}>
            胃
          </text>

          {/* Ball-tipped gavage needle sliding along posterior pharyngeal wall */}
          <line x1="452" y1="76" x2="473" y2="147" stroke={TEXT} strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="473.5" cy="148.5" r="2.7" fill={PRIMARY} stroke={TEXT} strokeWidth="0.6" />
          <text x="424" y="84" textAnchor="middle" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            圆头针
          </text>

          {/* Pre-measurement bracket: mouth corner -> last rib */}
          <line x1="513" y1="101" x2="513" y2="177" stroke={PRIMARY} strokeWidth="0.9" markerStart="url(#d1-arrow-sec)" markerEnd="url(#d1-arrow-sec)" />
          <line x1="452" y1="101" x2="517" y2="101" stroke={HAIRLINE} strokeWidth="0.7" strokeDasharray="2 2" />
          <line x1="490" y1="177" x2="517" y2="177" stroke={HAIRLINE} strokeWidth="0.7" strokeDasharray="2 2" />
          <text x="519" y="104" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            口角
          </text>
          <text x="519" y="140" fontSize="8" fontWeight="500" fill={PRIMARY}>
            预量
          </text>
          <text x="519" y="150" fontSize="8" fontWeight="500" fill={PRIMARY}>
            长度
          </text>
          <text x="519" y="180" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            末肋
          </text>

          {/* Footer specs */}
          <line x1="396" y1="199" x2="549" y2="199" stroke={HAIRLINE} strokeWidth="1" />
          <text x="472.5" y="214" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={TEXT}>
            口角至末肋预量长度
          </text>
          <text x="472.5" y="229" textAnchor="middle" fontSize="8.5" fontWeight="400" fill={TEXT_SEC}>
            沿咽后壁滑入食管防入气管
          </text>
          <rect x="414" y="238" width="117" height="19" rx="9.5" fill={PRIMARY} fillOpacity="0.16" stroke={PRIMARY} strokeWidth="0.8" />
          <text x="472.5" y="250.5" textAnchor="middle" fontSize="9" fontWeight="500" fill={PRIMARY}>
            ≤ 10 mL/kg
          </text>
        </g>

        {/* ========== CARD 4: 皮下注射 (SC) ========== */}
        <g>
          <rect x="571" y="34" width="173" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <rect x="581" y="43" width="26" height="16" rx="4" fill={SUCCESS} fillOpacity="0.18" stroke={SUCCESS} strokeWidth="0.7" />
          <text x="594" y="54.5" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={SUCCESS}>
            SC
          </text>
          <text x="613" y="55" fontSize="11" fontWeight="500" fill={TEXT}>
            皮下注射
          </text>
          <text x="734" y="54.5" textAnchor="end" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            颈背帐篷
          </text>
          <line x1="581" y1="66" x2="734" y2="66" stroke={HAIRLINE} strokeWidth="1" />

          {/* Muscle layer base */}
          <rect x="588" y="160" width="138" height="20" rx="2" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="1" />
          <text x="657" y="173.5" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={TEXT_SEC}>
            颈背部肌肉层
          </text>

          {/* Loose subcutaneous pocket (triangular tent) */}
          <path
            d="M 594 159 C 618 156, 636 108, 652 108 C 668 108, 686 156, 710 159 Z"
            fill={SUCCESS}
            fillOpacity="0.20"
            stroke="none"
          />
          {/* Skin fold outer line */}
          <path
            d="M 588 159 C 614 158, 633 102, 652 102 C 671 102, 690 158, 718 159"
            fill="none"
            stroke={TEXT}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Inner dermis thickness cue */}
          <path
            d="M 594 159 C 618 156, 636 108, 652 108 C 668 108, 686 156, 710 159"
            fill="none"
            stroke={SUCCESS}
            strokeWidth="1"
            strokeDasharray="2.5 2"
          />

          {/* Stylized gentle pinch fingers at apex */}
          <path d="M 637 88 Q 645 96 647 104" fill="none" stroke={TEXT_SEC} strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 667 88 Q 659 96 657 104" fill="none" stroke={TEXT_SEC} strokeWidth="1.2" strokeLinecap="round" />
          <text x="652" y="84" textAnchor="middle" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            轻捏起三角帐篷
          </text>

          {/* Subcutaneous space label */}
          <text x="652" y="149" textAnchor="middle" fontSize="8" fontWeight="500" fill={SUCCESS}>
            皮下疏松层
          </text>

          {/* Injected fluid bleb */}
          <ellipse cx="645" cy="133" rx="6" ry="4" fill={PRIMARY} fillOpacity="0.24" stroke={PRIMARY} strokeWidth="0.9" />

          {/* Reference dashed base line + 15-20 deg needle */}
          <line x1="652" y1="136" x2="725" y2="136" stroke={TEXT_SEC} strokeWidth="0.7" strokeDasharray="2 2" />
          <path d="M 696 136 A 20 20 0 0 1 695 142" fill="none" stroke={SUCCESS} strokeWidth="0.9" />
          <text x="716" y="128" textAnchor="middle" fontSize="8.2" fontWeight="500" fill={SUCCESS}>
            15°–20°
          </text>
          <line x1="649" y1="134" x2="704" y2="149" stroke={TEXT} strokeWidth="1.4" strokeLinecap="round" />
          <rect
            x="704"
            y="145"
            width="24"
            height="8"
            rx="1.5"
            transform="rotate(15 704 149)"
            fill={SUCCESS}
            fillOpacity="0.20"
            stroke={SUCCESS}
            strokeWidth="1"
          />

          {/* Footer specs */}
          <line x1="581" y1="199" x2="734" y2="199" stroke={HAIRLINE} strokeWidth="1" />
          <text x="657.5" y="214" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={TEXT}>
            平行基底 15°–20°
          </text>
          <text x="657.5" y="229" textAnchor="middle" fontSize="8.5" fontWeight="400" fill={TEXT_SEC}>
            刺入颈背皮下疏松层无阻力
          </text>
          <rect x="599" y="238" width="117" height="19" rx="9.5" fill={SUCCESS} fillOpacity="0.16" stroke={SUCCESS} strokeWidth="0.8" />
          <text x="657.5" y="250.5" textAnchor="middle" fontSize="9" fontWeight="500" fill={SUCCESS}>
            ≤ 10 mL/kg
          </text>
        </g>
      </svg>
    ),
  },

  {
    id: 'stereotaxic-patch-clamp',
    title: '小鼠脑立体定位 Bregma/Lambda 调平与脑片全细胞膜片钳高阻封接',
    subtitle: '颅骨立体定位基准坐标系（左）与神经元全细胞封接三态演进（右）',
    caption:
      '立体定位注射需完成前后囟及左右对称点水平调平并在注毕留针防回流；脑片全细胞膜片钳在充氧 aCSF 灌流下依序执行正压接近、高阻封接与负压破膜。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="小鼠脑立体定位前囟后囟调平与脑片全细胞膜片钳高阻封接三态演进示意图"
      >
        <defs>
          <marker
            id="d2-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={PRIMARY} />
          </marker>
          <marker
            id="d2-arrow-warning"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={WARNING} />
          </marker>
          <marker
            id="d2-arrow-success"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={SUCCESS} />
          </marker>
          <marker
            id="d2-arrow-sec"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={TEXT_SEC} />
          </marker>
        </defs>

        <rect x="0" y="0" width="760" height="280" rx="10" fill={BG} />

        <text x="380" y="21" textAnchor="middle" fontSize="12.5" fontWeight="500" fill={TEXT}>
          小鼠脑立体定位 Bregma/Lambda 调平与脑片全细胞膜片钳高阻封接
        </text>

        {/* ========== LEFT PANEL: 颅骨立体定位基准坐标系 ========== */}
        <g>
          <rect x="16" y="34" width="328" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <text x="28" y="54" fontSize="11" fontWeight="500" fill={TEXT}>
            颅骨立体定位基准坐标系
          </text>
          <rect x="256" y="42" width="76" height="17" rx="4" fill={PRIMARY} fillOpacity="0.14" stroke={PRIMARY} strokeWidth="0.6" />
          <text x="294" y="53.5" textAnchor="middle" fontSize="8.5" fontWeight="400" fill={PRIMARY}>
            俯视背侧观
          </text>
          <line x1="26" y1="64" x2="334" y2="64" stroke={HAIRLINE} strokeWidth="1" />

          {/* Coordinate axis triad */}
          <g transform="translate(36, 98)">
            <line x1="0" y1="16" x2="0" y2="-16" stroke={TEXT_SEC} strokeWidth="1" markerEnd="url(#d2-arrow-sec)" />
            <line x1="0" y1="16" x2="32" y2="16" stroke={TEXT_SEC} strokeWidth="1" markerEnd="url(#d2-arrow-sec)" />
            <text x="0" y="-20" textAnchor="middle" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
              +AP
            </text>
            <text x="36" y="19" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
              +ML
            </text>
          </g>

          {/* Dorsal mouse skull schematic */}
          <g transform="translate(152, 134)">
            {/* Ear bars */}
            <polygon points="-60,-6 -48,-2 -48,14 -60,18" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="0.9" />
            <polygon points="60,-6 48,-2 48,14 60,18" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="0.9" />
            <text x="-54" y="29" textAnchor="middle" fontSize="7.4" fontWeight="400" fill={TEXT_SEC}>
              耳棒
            </text>
            <text x="54" y="29" textAnchor="middle" fontSize="7.4" fontWeight="400" fill={TEXT_SEC}>
              耳棒
            </text>

            {/* Skull contour */}
            <path
              d="M 0 -58 C -14 -58, -19 -42, -24 -30 C -39 -22, -48 -4, -46 18 C -44 38, -28 52, 0 54 C 28 52, 44 38, 46 18 C 48 -4, 39 -22, 24 -30 C 19 -42, 14 -58, 0 -58 Z"
              fill={BG}
              stroke={BORDER}
              strokeWidth="1.4"
            />
            {/* Nasal/frontal outline */}
            <path d="M -21 -28 C -12 -24, 12 -24, 21 -28" fill="none" stroke={HAIRLINE} strokeWidth="0.9" />

            {/* Sagittal suture */}
            <line x1="0" y1="-55" x2="0" y2="28" stroke={TEXT_SEC} strokeWidth="1.2" />
            {/* Coronal suture */}
            <path d="M -38 -15 C -20 -20, -10 -20, 0 -22 C 10 -20, 20 -20, 38 -15" fill="none" stroke={TEXT_SEC} strokeWidth="1.1" />
            {/* Lambdoid suture */}
            <path d="M -36 42 C -22 36, -10 31, 0 28 C 10 31, 22 36, 36 42" fill="none" stroke={TEXT_SEC} strokeWidth="1.1" />

            {/* Symmetric left/right Z-check line */}
            <line x1="-29" y1="3" x2="29" y2="3" stroke={SUCCESS} strokeWidth="1" strokeDasharray="2.5 2" />
            <circle cx="-29" cy="3" r="3" fill={SUCCESS} fillOpacity="0.24" stroke={SUCCESS} strokeWidth="1.2" />
            <circle cx="29" cy="3" r="3" fill={SUCCESS} fillOpacity="0.24" stroke={SUCCESS} strokeWidth="1.2" />
            <text x="-29" y="-4" textAnchor="middle" fontSize="7.4" fontWeight="400" fill={SUCCESS}>
              L
            </text>
            <text x="29" y="-4" textAnchor="middle" fontSize="7.4" fontWeight="400" fill={SUCCESS}>
              R
            </text>

            {/* Bregma bullseye */}
            <circle cx="0" cy="-22" r="6.5" fill={PRIMARY} fillOpacity="0.18" stroke={PRIMARY} strokeWidth="1" />
            <circle cx="0" cy="-22" r="2.6" fill={PRIMARY} />

            {/* Lambda marker */}
            <circle cx="0" cy="28" r="5" fill={WARNING} fillOpacity="0.20" stroke={WARNING} strokeWidth="1" />
            <circle cx="0" cy="28" r="2" fill={WARNING} />
          </g>

          {/* Leader callouts on right side of skull */}
          <line x1="159" y1="112" x2="218" y2="96" stroke={PRIMARY} strokeWidth="0.9" />
          <text x="222" y="94" fontSize="9.5" fontWeight="500" fill={PRIMARY}>
            前囟 Bregma
          </text>
          <text x="222" y="106" fontSize="8.5" fontWeight="400" fill={TEXT_SEC}>
            (0, 0, 0) 原点
          </text>

          <line x1="184" y1="137" x2="220" y2="137" stroke={SUCCESS} strokeWidth="0.9" />
          <text x="224" y="135" fontSize="8.5" fontWeight="500" fill={SUCCESS}>
            左右对称点
          </text>
          <text x="224" y="147" fontSize="8.2" fontWeight="400" fill={TEXT_SEC}>
            ΔZ ≤ 0.05 mm
          </text>

          <line x1="158" y1="162" x2="218" y2="174" stroke={WARNING} strokeWidth="0.9" />
          <text x="222" y="172" fontSize="9.5" fontWeight="500" fill={WARNING}>
            后囟 Lambda
          </text>
          <text x="222" y="184" fontSize="8.2" fontWeight="400" fill={TEXT_SEC}>
            沿矢状缝对齐
          </text>

          {/* Bottom leveling criteria box */}
          <rect x="26" y="200" width="308" height="56" rx="6" fill={BG} stroke={HAIRLINE} strokeWidth="1" />
          <text x="36" y="216" fontSize="8.8" fontWeight="500" fill={TEXT}>
            调平要求：|Z_Bregma − Z_Lambda| ≤ 0.05 mm
          </text>
          <text x="36" y="232" fontSize="8.5" fontWeight="400" fill={TEXT_SEC}>
            左右对称点 ΔZ ≤ 0.05 mm · 确保双侧脑区镜像一致
          </text>
          <text x="36" y="248" fontSize="8.8" fontWeight="500" fill={PRIMARY}>
            注射完毕后留针 5–10 min，缓慢提针防止药液沿针道回流
          </text>
        </g>

        {/* ========== RIGHT PANEL: 脑片全细胞膜片钳封接演进 ========== */}
        <g>
          <rect x="360" y="34" width="384" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <text x="374" y="54" fontSize="11" fontWeight="500" fill={TEXT}>
            脑片全细胞膜片钳封接演进
          </text>
          <rect x="538" y="42" width="194" height="17" rx="4" fill={PRIMARY} fillOpacity="0.14" stroke={PRIMARY} strokeWidth="0.6" />
          <text x="635" y="53.5" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={PRIMARY}>
            3–6 MΩ · 95% O₂ / 5% CO₂ aCSF 灌流
          </text>
          <line x1="370" y1="64" x2="734" y2="64" stroke={HAIRLINE} strokeWidth="1" />

          {/* Continuous perfusion stream indicator */}
          <line x1="378" y1="74" x2="722" y2="74" stroke={PRIMARY} strokeWidth="0.9" strokeOpacity="0.45" strokeDasharray="4 3" markerEnd="url(#d2-arrow-primary)" />
          <text x="378" y="71.5" fontSize="7.4" fontWeight="400" fill={PRIMARY}>
            aCSF 持续灌流
          </text>

          {/* State 1: 正压接近防堵 */}
          <g>
            <rect x="374" y="83" width="108" height="132" rx="6" fill={BG} stroke={BORDER} strokeWidth="1" />
            <rect x="382" y="90" width="92" height="17" rx="4" fill={WARNING} fillOpacity="0.16" />
            <text x="428" y="101.5" textAnchor="middle" fontSize="8.5" fontWeight="500" fill={WARNING}>
              1. 正压接近防堵
            </text>
            {/* Micropipette */}
            <polygon points="421,113 435,113 431,148 425,148" fill={BG_SUBTLE} stroke={TEXT} strokeWidth="1" />
            {/* Positive pressure outward arrow */}
            <line x1="428" y1="126" x2="428" y2="145" stroke={WARNING} strokeWidth="1.2" markerEnd="url(#d2-arrow-warning)" />
            <text x="441" y="131" fontSize="8" fontWeight="500" fill={WARNING}>
              +P
            </text>
            {/* Buffer jet lines */}
            <line x1="424" y1="150" x2="418" y2="156" stroke={WARNING} strokeWidth="0.9" />
            <line x1="432" y1="150" x2="438" y2="156" stroke={WARNING} strokeWidth="0.9" />
            {/* Neuron soma with subtle dimple */}
            <path
              d="M 401 180 C 401 163, 417 159, 428 163 C 439 159, 455 163, 455 180 C 455 193, 443 197, 428 197 C 413 197, 401 193, 401 180 Z"
              fill={BG_SUBTLE}
              stroke={BORDER}
              strokeWidth="1.2"
            />
            <circle cx="428" cy="180" r="7" fill={BG} stroke={HAIRLINE} strokeWidth="0.9" />
            {/* Dendrite hints */}
            <line x1="401" y1="181" x2="391" y2="188" stroke={BORDER} strokeWidth="1" />
            <line x1="455" y1="181" x2="465" y2="188" stroke={BORDER} strokeWidth="1" />
            <text x="428" y="209" textAnchor="middle" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
              正压吹扫保持尖端洁净
            </text>
          </g>

          {/* Transition Arrow 1 -> 2 */}
          <line x1="485" y1="149" x2="495" y2="149" stroke={PRIMARY} strokeWidth="1.2" markerEnd="url(#d2-arrow-primary)" />

          {/* State 2: 高阻封接 (Gigaseal) */}
          <g>
            <rect x="498" y="83" width="108" height="132" rx="6" fill={BG} stroke={PRIMARY} strokeWidth="1" />
            <rect x="506" y="90" width="92" height="17" rx="4" fill={PRIMARY} fillOpacity="0.18" />
            <text x="552" y="101.5" textAnchor="middle" fontSize="8.5" fontWeight="500" fill={PRIMARY}>
              2. 高阻封接
            </text>
            {/* Micropipette tightly sealed on membrane */}
            <polygon points="545,113 559,113 555,158 549,158" fill={PRIMARY} fillOpacity="0.14" stroke={TEXT} strokeWidth="1" />
            <text x="572" y="131" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
              释放 +P
            </text>
            {/* Omega seal contact halo */}
            <path d="M 547 159 C 549 154, 555 154, 557 159" fill="none" stroke={PRIMARY} strokeWidth="2.2" />
            <circle cx="548" cy="158" r="2.2" fill={PRIMARY} fillOpacity="0.65" />
            <circle cx="556" cy="158" r="2.2" fill={PRIMARY} fillOpacity="0.65" />
            {/* Neuron soma intact */}
            <path
              d="M 525 180 C 525 164, 537 158, 552 158 C 567 158, 579 164, 579 180 C 579 193, 567 197, 552 197 C 537 197, 525 193, 525 180 Z"
              fill={BG_SUBTLE}
              stroke={BORDER}
              strokeWidth="1.2"
            />
            <circle cx="552" cy="180" r="7" fill={BG} stroke={HAIRLINE} strokeWidth="0.9" />
            <line x1="525" y1="181" x2="515" y2="188" stroke={BORDER} strokeWidth="1" />
            <line x1="579" y1="181" x2="589" y2="188" stroke={BORDER} strokeWidth="1" />
            <rect x="526" y="140" width="52" height="14" rx="7" fill={PRIMARY} fillOpacity="0.16" stroke={PRIMARY} strokeWidth="0.6" />
            <text x="552" y="150" textAnchor="middle" fontSize="8" fontWeight="500" fill={PRIMARY}>
              ≥ 1 GΩ
            </text>
            <text x="552" y="209" textAnchor="middle" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
              Gigaseal 高阻封接
            </text>
          </g>

          {/* Transition Arrow 2 -> 3 */}
          <line x1="609" y1="149" x2="619" y2="149" stroke={SUCCESS} strokeWidth="1.2" markerEnd="url(#d2-arrow-success)" />

          {/* State 3: 全细胞模式 (Whole-Cell) */}
          <g>
            <rect x="622" y="83" width="110" height="132" rx="6" fill={BG} stroke={SUCCESS} strokeWidth="1" />
            <rect x="630" y="90" width="94" height="17" rx="4" fill={SUCCESS} fillOpacity="0.18" />
            <text x="677" y="101.5" textAnchor="middle" fontSize="8.5" fontWeight="500" fill={SUCCESS}>
              3. Whole-Cell
            </text>
            {/* Micropipette open lumen continuous with cytoplasm */}
            <path
              d="M 670 113 L 684 113 L 680 159 L 674 159 Z"
              fill={SUCCESS}
              fillOpacity="0.22"
              stroke="none"
            />
            <line x1="670" y1="113" x2="674" y2="159" stroke={TEXT} strokeWidth="1" />
            <line x1="684" y1="113" x2="680" y2="159" stroke={TEXT} strokeWidth="1" />
            {/* Brief negative suction arrow upward */}
            <line x1="677" y1="146" x2="677" y2="124" stroke={SUCCESS} strokeWidth="1.2" markerEnd="url(#d2-arrow-success)" />
            <text x="692" y="131" fontSize="8" fontWeight="500" fill={SUCCESS}>
              −P
            </text>
            {/* Neuron soma with continuous cytoplasm fill & ruptured opening at apex */}
            <path
              d="M 674 158 C 660 159, 650 165, 650 180 C 650 193, 662 197, 677 197 C 692 197, 704 193, 704 180 C 704 165, 694 159, 680 158"
              fill={SUCCESS}
              fillOpacity="0.22"
              stroke={SUCCESS}
              strokeWidth="1.3"
            />
            <circle cx="677" cy="180" r="7" fill={BG} stroke={SUCCESS} strokeOpacity="0.6" strokeWidth="0.9" />
            <line x1="650" y1="181" x2="640" y2="188" stroke={SUCCESS} strokeOpacity="0.7" strokeWidth="1" />
            <line x1="704" y1="181" x2="714" y2="188" stroke={SUCCESS} strokeOpacity="0.7" strokeWidth="1" />
            <text x="677" y="209" textAnchor="middle" fontSize="7.5" fontWeight="500" fill={SUCCESS}>
              短促负压破膜 · Rs&lt;20 MΩ
            </text>
          </g>

          {/* Bottom Resistance & Current trace summary bar */}
          <rect x="374" y="222" width="358" height="34" rx="6" fill={BG} stroke={HAIRLINE} strokeWidth="1" />
          {/* Mini schematic stair-step resistance trace */}
          <polyline
            points="386,246 426,246 426,232 490,232 490,242 528,242"
            fill="none"
            stroke={PRIMARY}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="406" cy="246" r="2.2" fill={WARNING} />
          <circle cx="458" cy="232" r="2.2" fill={PRIMARY} />
          <circle cx="509" cy="242" r="2.2" fill={SUCCESS} />
          <text x="542" y="236" fontSize="8.3" fontWeight="500" fill={TEXT}>
            3–6 MΩ → ≥ 1 GΩ → Rs &lt; 20 MΩ
          </text>
          <text x="542" y="249" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            漏电流小且串联电阻稳定方可记录
          </text>
        </g>
      </svg>
    ),
  },

  {
    id: 'zebrafish-one-cell-injection',
    title: '斑马鱼受精卵一细胞期显微注射解剖定位与液滴标定',
    subtitle: '受精后 15–45 min 卵裂前注射窗口（左）与矿物油液滴体积标定（右）',
    caption:
      '一细胞期显微注射需依试剂性质选择胚盘细胞质或卵黄-胚盘交界处导入，并在正式注射前利用台式测微尺将球形液滴直径标定至 0.5–2.0 nL 安全范围内。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="斑马鱼受精卵一细胞期显微注射解剖定位与矿物油球形液滴体积标定示意图"
      >
        <defs>
          <marker
            id="d3-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.8"
            markerHeight="4.8"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={PRIMARY} />
          </marker>
          <marker
            id="d3-arrow-success"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={SUCCESS} />
          </marker>
        </defs>

        <rect x="0" y="0" width="760" height="280" rx="10" fill={BG} />

        <text x="380" y="21" textAnchor="middle" fontSize="12.5" fontWeight="500" fill={TEXT}>
          斑马鱼受精卵一细胞期显微注射解剖定位与液滴标定
        </text>

        {/* ========== LEFT PANEL: 1-Cell Embryo Anatomy & Injection Targets ========== */}
        <g>
          <rect x="16" y="34" width="422" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <text x="28" y="54" fontSize="11" fontWeight="500" fill={TEXT}>
            一细胞期胚胎解剖与注射靶点
          </text>
          <rect x="266" y="42" width="160" height="17" rx="4" fill={PRIMARY} fillOpacity="0.14" stroke={PRIMARY} strokeWidth="0.6" />
          <text x="346" y="53.5" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={PRIMARY}>
            受精后 15–45 min 卵裂前窗口
          </text>
          <line x1="26" y1="64" x2="428" y2="64" stroke={HAIRLINE} strokeWidth="1" />

          {/* Chorion label */}
          <text x="227" y="83" textAnchor="middle" fontSize="8.8" fontWeight="400" fill={TEXT_SEC}>
            绒毛膜 (Chorion)
          </text>

          {/* Outer Chorion */}
          <circle cx="227" cy="156" r="66" fill={BG} fillOpacity="0.88" stroke={BORDER} strokeWidth="1.4" />
          {/* Perivitelline subtle ring */}
          <circle cx="227" cy="156" r="62" fill="none" stroke={HAIRLINE} strokeWidth="0.7" strokeDasharray="3 3" />

          {/* Yolk Sac */}
          <circle cx="227" cy="172" r="40" fill={WARNING} fillOpacity="0.18" stroke={WARNING} strokeWidth="1.2" />
          <text x="227" y="177" textAnchor="middle" fontSize="9.2" fontWeight="500" fill={WARNING}>
            卵黄囊
          </text>
          <text x="227" y="190" textAnchor="middle" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            (Yolk)
          </text>

          {/* Blastodisc (1-Cell dome sitting on animal pole of yolk) */}
          <path
            d="M 190 156 C 188 122, 206 105, 227 105 C 248 105, 266 122, 264 156 C 254 140, 241 132, 227 132 C 213 132, 200 140, 190 156 Z"
            fill={PRIMARY}
            fillOpacity="0.22"
            stroke={PRIMARY}
            strokeWidth="1.3"
          />
          <ellipse cx="227" cy="121" rx="7" ry="4.5" fill={BG} stroke={PRIMARY} strokeWidth="0.8" />
          <text x="227" y="123.5" textAnchor="middle" fontSize="7.2" fontWeight="500" fill={PRIMARY}>
            核
          </text>
          <text x="227" y="100" textAnchor="middle" fontSize="8.2" fontWeight="500" fill={PRIMARY}>
            胚盘细胞 (1-Cell)
          </text>

          {/* Cytoplasmic streaming arrows (from yolk-blastodisc interface into blastodisc) */}
          <path d="M 244 139 Q 246 130 241 122" fill="none" stroke={SUCCESS} strokeWidth="1" strokeDasharray="2 1.5" markerEnd="url(#d3-arrow-success)" />
          <path d="M 210 139 Q 208 130 213 122" fill="none" stroke={SUCCESS} strokeWidth="1" strokeDasharray="2 1.5" markerEnd="url(#d3-arrow-success)" />

          {/* Needle A: Direct Blastodisc Cytoplasm (left) */}
          <polygon points="122,94 128,89 208,118 206,122" fill={PRIMARY} fillOpacity="0.22" stroke={TEXT} strokeWidth="1" />
          <circle cx="209" cy="120.5" r="2.6" fill={PRIMARY} />

          {/* Needle B: Yolk-Blastodisc Interface (right) */}
          <polygon points="332,146 330,139 249,137 248,141" fill={SUCCESS} fillOpacity="0.22" stroke={TEXT} strokeWidth="1" />
          <circle cx="247" cy="139" r="2.6" fill={SUCCESS} />

          {/* Left Callout Box (Blastodisc Cytoplasm) */}
          <rect x="26" y="114" width="122" height="58" rx="6" fill={BG} stroke={PRIMARY} strokeWidth="0.9" />
          <text x="34" y="129" fontSize="9.2" fontWeight="500" fill={PRIMARY}>
            细胞质直接注射
          </text>
          <text x="34" y="143" fontSize="8.1" fontWeight="400" fill={TEXT_SEC}>
            适用：Cas9 RNP
          </text>
          <text x="34" y="156" fontSize="8.1" fontWeight="400" fill={TEXT_SEC}>
            mRNA / 质粒 DNA
          </text>
          <line x1="148" y1="126" x2="162" y2="108" stroke={PRIMARY} strokeWidth="0.8" />

          {/* Right Callout Box (Yolk-Blastodisc Interface) */}
          <rect x="304" y="156" width="124" height="62" rx="6" fill={BG} stroke={SUCCESS} strokeWidth="0.9" />
          <text x="312" y="171" fontSize="9" fontWeight="500" fill={SUCCESS}>
            卵黄-胚盘交界处注射
          </text>
          <text x="312" y="185" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            适用：Morpholino / mRNA
          </text>
          <text x="312" y="198" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            借细胞质流快速导入
          </text>
          <text x="312" y="210" fontSize="7.6" fontWeight="400" fill={SUCCESS}>
            操作容错率更高
          </text>
          <line x1="336" y1="156" x2="314" y2="144" stroke={SUCCESS} strokeWidth="0.8" />

          {/* Bottom note bar */}
          <rect x="26" y="232" width="402" height="24" rx="5" fill={BG} stroke={HAIRLINE} strokeWidth="0.9" />
          <text x="227" y="247" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={TEXT_SEC}>
            斜角锋利玻针一次穿透绒毛膜 · 动物极朝上摆放利于稳固持针
          </text>
        </g>

        {/* ========== RIGHT PANEL: Mineral Oil Droplet Calibration ========== */}
        <g>
          <rect x="454" y="34" width="290" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <text x="468" y="54" fontSize="11" fontWeight="500" fill={TEXT}>
            矿物油球形液滴体积标定
          </text>
          <rect x="646" y="42" width="86" height="17" rx="4" fill={WARNING} fillOpacity="0.14" stroke={WARNING} strokeWidth="0.6" />
          <text x="689" y="53.5" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={WARNING}>
            台式测微尺标定
          </text>
          <line x1="464" y1="64" x2="734" y2="64" stroke={HAIRLINE} strokeWidth="1" />

          {/* Microscope Mineral Oil Chamber */}
          <rect x="470" y="75" width="258" height="114" rx="6" fill={BG} stroke={BORDER} strokeWidth="1" />
          <text x="480" y="89" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            矿物油视野 (Mineral Oil)
          </text>

          {/* Microneedle tip just released droplet */}
          <polygon points="712,75 724,75 636,102 634,98" fill={BG_SUBTLE} stroke={TEXT_SEC} strokeWidth="0.9" />

          {/* Spherical aqueous droplet (~125 μm = 70 px diameter; 25 μm = 14 px) */}
          <circle cx="590" cy="122" r="35" fill={PRIMARY} fillOpacity="0.20" stroke={PRIMARY} strokeWidth="1.4" />
          {/* Specular lens highlight */}
          <path d="M 571 108 A 23 23 0 0 1 590 98" fill="none" stroke={BG} strokeWidth="2.2" strokeLinecap="round" strokeOpacity="0.85" />
          {/* Horizontal caliper diameter indicator */}
          <line x1="556" y1="122" x2="624" y2="122" stroke={PRIMARY} strokeWidth="1" markerStart="url(#d3-arrow-primary)" markerEnd="url(#d3-arrow-primary)" />
          <rect x="566" y="114" width="48" height="14" rx="3" fill={BG} fillOpacity="0.85" />
          <text x="590" y="124" textAnchor="middle" fontSize="8.8" fontWeight="500" fill={PRIMARY}>
            ~125 μm
          </text>
          <text x="678" y="125" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={TEXT}>
            ≈ 1.0 nL
          </text>
          <text x="678" y="138" textAnchor="middle" fontSize="7.6" fontWeight="400" fill={TEXT_SEC}>
            V = 4/3 π r³
          </text>

          {/* Vertical projection guides to exact 0 μm and 125 μm ticks */}
          <line x1="555" y1="124" x2="555" y2="167" stroke={PRIMARY} strokeWidth="0.8" strokeDasharray="2 2" />
          <line x1="625" y1="124" x2="625" y2="167" stroke={PRIMARY} strokeWidth="0.8" strokeDasharray="2 2" />

          {/* Stage Micrometer Scale (proportional: 25 μm = 14 px, 0 μm aligned at x=555, 125 μm at x=625) */}
          <line x1="488" y1="167" x2="690" y2="167" stroke={TEXT} strokeWidth="1.1" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
            const tx = 555 + i * 14;
            const major = i % 2 === 0;
            const isTarget = i === 5;
            const showLabel = i === 0 || i === 2 || i === 5 || i === 8;
            return (
              <g key={i}>
                <line
                  x1={tx}
                  y1={isTarget ? 158 : major ? 160 : 163}
                  x2={tx}
                  y2="167"
                  stroke={isTarget ? PRIMARY : TEXT}
                  strokeWidth={isTarget ? 1.3 : major ? 1 : 0.7}
                />
                {showLabel && (
                  <text
                    x={tx}
                    y="180"
                    textAnchor="middle"
                    fontSize="7.5"
                    fontWeight={isTarget ? '500' : '400'}
                    fill={isTarget ? PRIMARY : TEXT_SEC}
                  >
                    {i * 25}
                  </text>
                )}
              </g>
            );
          })}
          {/* Reference ticks left of 0 μm */}
          {[-1, -2, -3, -4].map((i) => (
            <line key={i} x1={555 + i * 14} y1={i % 2 === 0 ? 161 : 163} x2={555 + i * 14} y2={167} stroke={HAIRLINE} strokeWidth="0.8" />
          ))}
          <text x="698" y="180" fontSize="7.5" fontWeight="400" fill={TEXT_SEC}>
            μm
          </text>

          {/* Bottom Volume Progression Gauge */}
          <rect x="470" y="198" width="258" height="58" rx="6" fill={BG} stroke={HAIRLINE} strokeWidth="1" />
          <text x="480" y="213" fontSize="8.8" fontWeight="500" fill={TEXT}>
            单胚推荐注射量：0.5 – 2.0 nL
          </text>
          <rect x="632" y="201" width="88" height="16" rx="8" fill={ERROR} fillOpacity="0.14" stroke={ERROR} strokeWidth="0.6" />
          <text x="676" y="212" textAnchor="middle" fontSize="7.8" fontWeight="500" fill={ERROR}>
            ≤ 胚体总容积 10%
          </text>

          {/* 3 calibration droplet sizes */}
          <circle cx="502" cy="233" r="6" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="1" />
          <text x="514" y="232" fontSize="8" fontWeight="400" fill={TEXT_SEC}>
            0.5 nL
          </text>
          <text x="514" y="244" fontSize="7.3" fontWeight="400" fill={TEXT_SEC}>
            ~100 μm
          </text>

          <circle cx="576" cy="233" r="8" fill={PRIMARY} fillOpacity="0.22" stroke={PRIMARY} strokeWidth="1.2" />
          <text x="590" y="232" fontSize="8.2" fontWeight="500" fill={PRIMARY}>
            1.0 nL
          </text>
          <text x="590" y="244" fontSize="7.3" fontWeight="400" fill={PRIMARY}>
            ~125 μm
          </text>

          <circle cx="655" cy="233" r="10" fill={WARNING} fillOpacity="0.20" stroke={WARNING} strokeWidth="1.1" />
          <text x="671" y="232" fontSize="8" fontWeight="500" fill={WARNING}>
            2.0 nL
          </text>
          <text x="671" y="244" fontSize="7.3" fontWeight="400" fill={TEXT_SEC}>
            ~156 μm
          </text>
        </g>
      </svg>
    ),
  },

  {
    id: 'drosophila-gal4-uas',
    title: '果蝇 GAL4 / UAS 二元时空条件遗传表达杂交体系',
    subtitle: '亲本品系独立静默维持 · 处女蝇收集 · F1 特异性转录激活与温度调控',
    caption:
      '驱动品系（Driver）与响应品系（Responder）在单独饲养时互不干扰；经杂交获得的 F1 双转基因子代仅在 GAL4 表达组织中激活下游 UAS 靶基因，且可通过温度梯度微调表达强度。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="果蝇 GAL4 与 UAS 二元时空条件遗传表达杂交体系及温度梯度调控示意图"
      >
        <defs>
          <marker
            id="d4-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={PRIMARY} />
          </marker>
          <marker
            id="d4-arrow-success"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={SUCCESS} />
          </marker>
        </defs>

        <rect x="0" y="0" width="760" height="280" rx="10" fill={BG} />

        <text x="380" y="21" textAnchor="middle" fontSize="12.5" fontWeight="500" fill={TEXT}>
          果蝇 GAL4 / UAS 二元时空条件遗传表达杂交体系
        </text>

        {/* ========== PARENT 1: Driver Line ========== */}
        <g>
          <rect x="18" y="34" width="330" height="90" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={PRIMARY} strokeWidth="1" />
          <rect x="28" y="43" width="24" height="16" rx="4" fill={PRIMARY} fillOpacity="0.18" />
          <text x="40" y="54.5" textAnchor="middle" fontSize="8.8" fontWeight="500" fill={PRIMARY}>
            P1
          </text>
          <text x="58" y="55" fontSize="10.5" fontWeight="500" fill={TEXT}>
            驱动品系 Driver Line
          </text>
          <rect x="234" y="43" width="104" height="16" rx="8" fill={WARNING} fillOpacity="0.16" stroke={WARNING} strokeWidth="0.6" />
          <text x="286" y="54" textAnchor="middle" fontSize="7.8" fontWeight="400" fill={WARNING}>
            处女蝇 &lt;8h @25℃
          </text>

          {/* DNA backbone */}
          <line x1="28" y1="84" x2="338" y2="84" stroke={BORDER} strokeWidth="1.5" />
          {/* Enhancer/Promoter box */}
          <rect x="34" y="70" width="144" height="28" rx="5" fill={BG} stroke={PRIMARY} strokeWidth="1.1" />
          <text x="106" y="88" textAnchor="middle" fontSize="8.8" fontWeight="500" fill={TEXT}>
            组织特异性增强子 / 启动子
          </text>
          {/* Bent promoter arrow */}
          <path d="M 183 84 L 183 70 L 204 70" fill="none" stroke={PRIMARY} strokeWidth="1.2" markerEnd="url(#d4-arrow-primary)" />
          {/* GAL4 gene box */}
          <rect x="210" y="70" width="120" height="28" rx="5" fill={PRIMARY} fillOpacity="0.20" stroke={PRIMARY} strokeWidth="1.2" />
          <text x="270" y="88" textAnchor="middle" fontSize="9.2" fontWeight="500" fill={PRIMARY}>
            GAL4 转录激活因子
          </text>

          <text x="183" y="114" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={TEXT_SEC}>
            单独饲养：仅在目标组织产生 GAL4 蛋白，无靶基因效应
          </text>
        </g>

        {/* ========== CROSS SYMBOL × ========== */}
        <g>
          <circle cx="380" cy="79" r="17" fill={BG} stroke={BORDER} strokeWidth="1.1" />
          <text x="380" y="84.5" textAnchor="middle" fontSize="18" fontWeight="400" fill={TEXT}>
            ×
          </text>
        </g>

        {/* ========== PARENT 2: Responder Line ========== */}
        <g>
          <rect x="412" y="34" width="330" height="90" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <rect x="422" y="43" width="24" height="16" rx="4" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="0.6" />
          <text x="434" y="54.5" textAnchor="middle" fontSize="8.8" fontWeight="500" fill={TEXT_SEC}>
            P2
          </text>
          <text x="452" y="55" fontSize="10.5" fontWeight="500" fill={TEXT}>
            报告 / 效应品系 Responder Line
          </text>
          <rect x="652" y="43" width="80" height="16" rx="8" fill={ERROR} fillOpacity="0.14" stroke={ERROR} strokeWidth="0.6" />
          <text x="692" y="54" textAnchor="middle" fontSize="7.8" fontWeight="400" fill={ERROR}>
            无 GAL4 静默
          </text>

          {/* DNA backbone */}
          <line x1="422" y1="84" x2="732" y2="84" stroke={BORDER} strokeWidth="1.5" />
          {/* 5x UAS box */}
          <rect x="428" y="70" width="134" height="28" rx="5" fill={BG} stroke={BORDER} strokeWidth="1.1" strokeDasharray="3 2" />
          <text x="495" y="88" textAnchor="middle" fontSize="9" fontWeight="500" fill={TEXT_SEC}>
            5× UAS 上游激活序列
          </text>
          {/* Blocked promoter T-bar */}
          <line x1="567" y1="84" x2="588" y2="84" stroke={ERROR} strokeWidth="1.3" />
          <line x1="588" y1="74" x2="588" y2="94" stroke={ERROR} strokeWidth="1.8" />
          {/* Target gene box */}
          <rect x="596" y="70" width="130" height="28" rx="5" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="1.1" />
          <text x="661" y="88" textAnchor="middle" fontSize="9" fontWeight="400" fill={TEXT_SEC}>
            靶基因 / RNAi / GFP
          </text>

          <text x="577" y="114" textAnchor="middle" fontSize="8.2" fontWeight="400" fill={TEXT_SEC}>
            单独饲养：无 GAL4 结合，下游序列保持转录静默
          </text>
        </g>

        {/* ========== CONVERGING CROSS ARROWS -> F1 ========== */}
        <path d="M 183 124 L 183 136 L 380 136" fill="none" stroke={TEXT_SEC} strokeWidth="1.1" />
        <path d="M 577 124 L 577 136 L 380 136" fill="none" stroke={TEXT_SEC} strokeWidth="1.1" />
        <line x1="380" y1="136" x2="380" y2="152" stroke={SUCCESS} strokeWidth="1.4" markerEnd="url(#d4-arrow-success)" />
        <rect x="341" y="128" width="78" height="15" rx="7.5" fill={BG} stroke={HAIRLINE} strokeWidth="0.8" />
        <text x="380" y="138.5" textAnchor="middle" fontSize="7.8" fontWeight="500" fill={TEXT}>
          杂交 → F1
        </text>

        {/* ========== BOTTOM PANEL: F1 Double-Transgenic Progeny ========== */}
        <g>
          <rect x="18" y="155" width="724" height="111" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={SUCCESS} strokeWidth="1" />
          <rect x="30" y="164" width="26" height="16" rx="4" fill={SUCCESS} fillOpacity="0.18" />
          <text x="43" y="175.5" textAnchor="middle" fontSize="8.8" fontWeight="500" fill={SUCCESS}>
            F1
          </text>
          <text x="62" y="176" fontSize="10.5" fontWeight="500" fill={TEXT}>
            F1 子代双转基因果蝇：仅在目标细胞 / 组织中特异性激活时空转录
          </text>

          {/* Active target cell box */}
          <rect x="30" y="187" width="302" height="69" rx="6" fill={BG} stroke={SUCCESS} strokeWidth="1" />
          <text x="40" y="200" fontSize="8.2" fontWeight="500" fill={SUCCESS}>
            目标组织 / 细胞（GAL4 阳性）
          </text>

          {/* Upper mini cassette: Enhancer -> GAL4 */}
          <rect x="40" y="206" width="84" height="16" rx="4" fill={PRIMARY} fillOpacity="0.14" stroke={PRIMARY} strokeWidth="0.8" />
          <text x="82" y="217" textAnchor="middle" fontSize="7.8" fontWeight="400" fill={PRIMARY}>
            增强子 / 启动子
          </text>
          <line x1="125" y1="214" x2="140" y2="214" stroke={PRIMARY} strokeWidth="1" markerEnd="url(#d4-arrow-primary)" />
          <rect x="142" y="206" width="44" height="16" rx="4" fill={PRIMARY} fillOpacity="0.22" stroke={PRIMARY} strokeWidth="0.8" />
          <text x="164" y="217" textAnchor="middle" fontSize="8" fontWeight="500" fill={PRIMARY}>
            GAL4
          </text>

          {/* GAL4 dimer binding routed cleanly through inter-row corridor into UAS */}
          <path
            d="M 186 214 L 204 214 Q 209 214 209 219 L 209 223 Q 209 228 204 228 L 81 228 Q 76 228 76 232"
            fill="none"
            stroke={PRIMARY}
            strokeWidth="1.05"
            strokeDasharray="2.5 1.8"
            markerEnd="url(#d4-arrow-primary)"
          />
          <g transform="translate(226, 214)">
            <ellipse cx="-3" cy="0" rx="4.5" ry="3.6" fill={PRIMARY} fillOpacity="0.24" stroke={PRIMARY} strokeWidth="0.9" />
            <ellipse cx="3.5" cy="0" rx="4.5" ry="3.6" fill={PRIMARY} fillOpacity="0.24" stroke={PRIMARY} strokeWidth="0.9" />
            <text x="13" y="3" fontSize="7.8" fontWeight="500" fill={PRIMARY}>
              GAL4 二聚体结合 UAS
            </text>
          </g>

          {/* Lower mini cassette: 5x UAS -> Target active */}
          <rect x="40" y="234" width="72" height="16" rx="4" fill={SUCCESS} fillOpacity="0.20" stroke={SUCCESS} strokeWidth="0.9" />
          <text x="76" y="245" textAnchor="middle" fontSize="8" fontWeight="500" fill={SUCCESS}>
            5× UAS
          </text>
          <path d="M 116 242 L 116 234 L 136 234" fill="none" stroke={SUCCESS} strokeWidth="1.1" markerEnd="url(#d4-arrow-success)" />
          <rect x="140" y="234" width="118" height="16" rx="4" fill={SUCCESS} fillOpacity="0.22" stroke={SUCCESS} strokeWidth="0.9" />
          <text x="199" y="245" textAnchor="middle" fontSize="8" fontWeight="500" fill={SUCCESS}>
            靶基因 / RNAi / GFP
          </text>
          <rect x="265" y="234" width="56" height="16" rx="8" fill={SUCCESS} fillOpacity="0.18" stroke={SUCCESS} strokeWidth="0.7" />
          <text x="293" y="245" textAnchor="middle" fontSize="7.6" fontWeight="500" fill={SUCCESS}>
            转录激活
          </text>

          {/* Non-target cell contrast box */}
          <rect x="344" y="187" width="144" height="69" rx="6" fill={BG} stroke={BORDER} strokeWidth="1" strokeDasharray="3 2" />
          <text x="354" y="200" fontSize="8.2" fontWeight="500" fill={TEXT_SEC}>
            非目标组织（GAL4 阴性）
          </text>
          <rect x="354" y="211" width="54" height="18" rx="4" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="0.8" />
          <text x="381" y="223" textAnchor="middle" fontSize="7.6" fontWeight="400" fill={TEXT_SEC}>
            5× UAS
          </text>
          <line x1="410" y1="220" x2="420" y2="220" stroke={ERROR} strokeWidth="1.1" />
          <line x1="420" y1="213" x2="420" y2="227" stroke={ERROR} strokeWidth="1.5" />
          <rect x="425" y="211" width="52" height="18" rx="4" fill={BG_SUBTLE} stroke={BORDER} strokeWidth="0.8" />
          <text x="451" y="223" textAnchor="middle" fontSize="7.6" fontWeight="400" fill={TEXT_SEC}>
            静默
          </text>
          <text x="416" y="246" textAnchor="middle" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            无背景泄漏表达
          </text>

          {/* Temperature control ladder */}
          <rect x="500" y="187" width="230" height="69" rx="6" fill={BG} stroke={HAIRLINE} strokeWidth="1" />
          <text x="510" y="200" fontSize="8.2" fontWeight="500" fill={TEXT}>
            温度梯度调节 GAL4 表达强度
          </text>
          {/* 3-segment temperature bar */}
          <rect x="510" y="207" width="68" height="20" rx="4" fill={PRIMARY} fillOpacity="0.14" stroke={PRIMARY} strokeWidth="0.7" />
          <text x="544" y="220" textAnchor="middle" fontSize="8" fontWeight="500" fill={PRIMARY}>
            18℃ 低表达
          </text>
          <rect x="582" y="207" width="64" height="20" rx="4" fill={SUCCESS} fillOpacity="0.18" stroke={SUCCESS} strokeWidth="0.7" />
          <text x="614" y="220" textAnchor="middle" fontSize="8" fontWeight="500" fill={SUCCESS}>
            25℃ 标准
          </text>
          <rect x="650" y="207" width="70" height="20" rx="4" fill={WARNING} fillOpacity="0.22" stroke={WARNING} strokeWidth="0.7" />
          <text x="685" y="220" textAnchor="middle" fontSize="8" fontWeight="500" fill={WARNING}>
            29℃ 高表达
          </text>
          <text x="510" y="241" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            29℃ 可解除 GAL80ts 温敏抑制，实现时相开关
          </text>
          <text x="510" y="251" fontSize="7.5" fontWeight="400" fill={TEXT_SEC}>
            （25℃ 收集羽化 8h 内处女蝇避开早交）
          </text>
        </g>
      </svg>
    ),
  },

  {
    id: 'plant-protoplast-agro',
    title: '植物叶肉原生质体 PEG 转化与本氏烟草同叶四象限农杆菌对照布局',
    subtitle: '酶解去壁与 PEG/Ca²⁺ 瞬时转化流程（左）及同叶四象限配对浸润设计（右）',
    caption:
      '叶肉原生质体经双酶解与高渗甘露醇稳渗后借 40% PEG4000/Ca²⁺ 摄取外源质粒；本氏烟草同叶四象限布局可在同一叶片内同步完成实验组与对照配对，消除叶龄差异。',
    renderSvg: () => (
      <svg
        viewBox="0 0 760 280"
        className="h-auto w-full select-none"
        role="img"
        aria-label="植物叶肉原生质体 PEG 转化流程与本氏烟草同叶四象限农杆菌对照浸润布局示意图"
      >
        <defs>
          <marker
            id="d5-arrow-primary"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.8"
            markerHeight="4.8"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={PRIMARY} />
          </marker>
          <marker
            id="d5-arrow-success"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="4.8"
            markerHeight="4.8"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" fill={SUCCESS} />
          </marker>
        </defs>

        <rect x="0" y="0" width="760" height="280" rx="10" fill={BG} />

        <text x="380" y="21" textAnchor="middle" fontSize="12.5" fontWeight="500" fill={TEXT}>
          植物叶肉原生质体 PEG 转化与本氏烟草同叶四象限农杆菌对照布局
        </text>

        {/* ========== LEFT PANEL: Protoplast PEG Transformation ========== */}
        <g>
          <rect x="16" y="34" width="360" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <text x="28" y="54" fontSize="11" fontWeight="500" fill={TEXT}>
            叶肉原生质体 PEG 瞬时转化流程
          </text>
          <line x1="26" y1="64" x2="366" y2="64" stroke={HAIRLINE} strokeWidth="1" />

          {/* Step 1: Leaf Strip Digestion */}
          <g>
            <rect x="28" y="75" width="98" height="142" rx="6" fill={BG} stroke={BORDER} strokeWidth="1" />
            <rect x="36" y="83" width="82" height="16" rx="4" fill={SUCCESS} fillOpacity="0.14" />
            <text x="77" y="94" textAnchor="middle" fontSize="8.4" fontWeight="500" fill={SUCCESS}>
              1. 酶解去壁
            </text>
            {/* Leaf blade sliced into parallel strips */}
            <g transform="translate(77, 132)">
              <ellipse cx="0" cy="0" rx="28" ry="18" fill={SUCCESS} fillOpacity="0.16" stroke={SUCCESS} strokeWidth="1" strokeDasharray="2 1.5" />
              <line x1="-22" y1="-12" x2="-22" y2="12" stroke={BG} strokeWidth="2.4" />
              <line x1="-11" y1="-16" x2="-11" y2="16" stroke={BG} strokeWidth="2.4" />
              <line x1="0" y1="-17" x2="0" y2="17" stroke={BG} strokeWidth="2.4" />
              <line x1="11" y1="-16" x2="11" y2="16" stroke={BG} strokeWidth="2.4" />
              <line x1="22" y1="-12" x2="22" y2="12" stroke={BG} strokeWidth="2.4" />
              {/* Tiny scissors / enzyme dots */}
              <circle cx="-16" cy="-4" r="1.5" fill={WARNING} />
              <circle cx="6" cy="5" r="1.5" fill={WARNING} />
              <circle cx="16" cy="-6" r="1.5" fill={WARNING} />
            </g>
            <text x="77" y="168" textAnchor="middle" fontSize="7.9" fontWeight="500" fill={TEXT}>
              纤维素酶 R-10
            </text>
            <text x="77" y="182" textAnchor="middle" fontSize="7.9" fontWeight="500" fill={TEXT}>
              + 离析酶 R-10
            </text>
            <text x="77" y="198" textAnchor="middle" fontSize="7.6" fontWeight="400" fill={TEXT_SEC}>
              0.4 M 甘露醇稳渗
            </text>
            <text x="77" y="210" textAnchor="middle" fontSize="7.2" fontWeight="400" fill={TEXT_SEC}>
              避光温和震荡
            </text>
          </g>

          {/* Arrow 1 -> 2 */}
          <line x1="128" y1="146" x2="138" y2="146" stroke={SUCCESS} strokeWidth="1.2" markerEnd="url(#d5-arrow-success)" />

          {/* Step 2: Cell-wall-free Protoplast + PEG4000 / Ca2+ Plasmid Uptake */}
          <g>
            <rect x="140" y="75" width="112" height="142" rx="6" fill={BG} stroke={PRIMARY} strokeWidth="1" />
            <rect x="148" y="83" width="96" height="16" rx="4" fill={PRIMARY} fillOpacity="0.16" />
            <text x="196" y="94" textAnchor="middle" fontSize="8.4" fontWeight="500" fill={PRIMARY}>
              2. PEG / Ca²⁺ 转化
            </text>
            {/* Spherical Protoplast (no rigid cell wall) */}
            <circle cx="196" cy="133" r="24" fill={SUCCESS} fillOpacity="0.16" stroke={SUCCESS} strokeWidth="1.3" />
            {/* Central vacuole */}
            <circle cx="199" cy="135" r="10" fill={BG} fillOpacity="0.65" stroke={HAIRLINE} strokeWidth="0.8" />
            {/* Nucleus */}
            <circle cx="184" cy="128" r="5" fill={PRIMARY} fillOpacity="0.22" stroke={PRIMARY} strokeWidth="0.8" />
            {/* Chloroplasts */}
            <ellipse cx="196" cy="116" rx="3.8" ry="2.2" fill={SUCCESS} fillOpacity="0.45" />
            <ellipse cx="211" cy="125" rx="3.4" ry="2" fill={SUCCESS} fillOpacity="0.45" />
            <ellipse cx="186" cy="147" rx="3.6" ry="2" fill={SUCCESS} fillOpacity="0.45" />
            <ellipse cx="207" cy="147" rx="3.6" ry="2" fill={SUCCESS} fillOpacity="0.45" />
            {/* Entering plasmid rings */}
            <circle cx="163" cy="119" r="3.8" fill="none" stroke={PRIMARY} strokeWidth="1.2" />
            <line x1="167" y1="122" x2="177" y2="128" stroke={PRIMARY} strokeWidth="1" markerEnd="url(#d5-arrow-primary)" />
            <circle cx="229" cy="116" r="3.4" fill="none" stroke={PRIMARY} strokeWidth="1.2" />
            <line x1="226" y1="118" x2="217" y2="124" stroke={PRIMARY} strokeWidth="1" markerEnd="url(#d5-arrow-primary)" />

            <text x="196" y="168" textAnchor="middle" fontSize="7.9" fontWeight="500" fill={TEXT}>
              无壁球形原生质体
            </text>
            <text x="196" y="182" textAnchor="middle" fontSize="8" fontWeight="500" fill={PRIMARY}>
              40% PEG4000 + Ca²⁺
            </text>
            <text x="196" y="198" textAnchor="middle" fontSize="7.6" fontWeight="400" fill={TEXT_SEC}>
              驱动外源质粒跨膜摄取
            </text>
            <text x="196" y="210" textAnchor="middle" fontSize="7.2" fontWeight="400" fill={TEXT_SEC}>
              W5 洗涤终止转化
            </text>
          </g>

          {/* Arrow 2 -> 3 */}
          <line x1="254" y1="146" x2="264" y2="146" stroke={PRIMARY} strokeWidth="1.2" markerEnd="url(#d5-arrow-primary)" />

          {/* Step 3: Expression & Readout */}
          <g>
            <rect x="266" y="75" width="98" height="142" rx="6" fill={BG} stroke={BORDER} strokeWidth="1" />
            <rect x="274" y="83" width="82" height="16" rx="4" fill={WARNING} fillOpacity="0.16" />
            <text x="315" y="94" textAnchor="middle" fontSize="8.4" fontWeight="500" fill={WARNING}>
              3. 孵育检测
            </text>
            {/* Expressing glowing protoplast */}
            <circle cx="315" cy="133" r="24" fill={PRIMARY} fillOpacity="0.14" stroke={PRIMARY} strokeWidth="1.1" strokeDasharray="3 2" />
            <circle cx="315" cy="133" r="18" fill={SUCCESS} fillOpacity="0.22" stroke={SUCCESS} strokeWidth="1.2" />
            <circle cx="315" cy="133" r="6" fill={WARNING} fillOpacity="0.28" stroke={WARNING} strokeWidth="1" />
            {/* Expression burst ticks */}
            <line x1="315" y1="103" x2="315" y2="108" stroke={WARNING} strokeWidth="1.1" strokeLinecap="round" />
            <line x1="337" y1="112" x2="333" y2="116" stroke={WARNING} strokeWidth="1.1" strokeLinecap="round" />
            <line x1="293" y1="112" x2="297" y2="116" stroke={WARNING} strokeWidth="1.1" strokeLinecap="round" />

            <text x="315" y="168" textAnchor="middle" fontSize="8" fontWeight="500" fill={WARNING}>
              12–16h 弱光孵育
            </text>
            <text x="315" y="182" textAnchor="middle" fontSize="7.9" fontWeight="400" fill={TEXT}>
              亚细胞定位
            </text>
            <text x="315" y="196" textAnchor="middle" fontSize="7.9" fontWeight="400" fill={TEXT}>
              双荧光素酶定量
            </text>
            <text x="315" y="210" textAnchor="middle" fontSize="7.2" fontWeight="400" fill={TEXT_SEC}>
              WI 缓冲液维持渗透压
            </text>
          </g>

          {/* Bottom QC strip */}
          <rect x="28" y="227" width="336" height="27" rx="5" fill={BG} stroke={HAIRLINE} strokeWidth="0.9" />
          <text x="196" y="244" textAnchor="middle" fontSize="8.1" fontWeight="400" fill={TEXT_SEC}>
            关键质控：全程温和移液防破壁 · 选用健康年轻叶片确保高转化效率
          </text>
        </g>

        {/* ========== RIGHT PANEL: Nicotiana benthamiana 4-Quadrant Infiltration ========== */}
        <g>
          <rect x="392" y="34" width="352" height="232" rx="8" fill={BG_SUBTLE} fillOpacity="0.22" stroke={BORDER} strokeWidth="1" />
          <text x="404" y="54" fontSize="11" fontWeight="500" fill={TEXT}>
            本氏烟草同叶四象限农杆菌对照
          </text>
          <rect x="615" y="42" width="117" height="17" rx="4" fill={SUCCESS} fillOpacity="0.14" stroke={SUCCESS} strokeWidth="0.6" />
          <text x="673.5" y="53.5" textAnchor="middle" fontSize="8" fontWeight="400" fill={SUCCESS}>
            Nicotiana benthamiana
          </text>
          <line x1="402" y1="64" x2="734" y2="64" stroke={HAIRLINE} strokeWidth="1" />

          {/* Single symmetric N. benthamiana leaf centered at (568, 148) */}
          <g transform="translate(568, 148)">
            {/* Petiole */}
            <path d="M -2.5 64 L -3.5 76 L 3.5 76 L 2.5 64 Z" fill={SUCCESS} fillOpacity="0.22" stroke={SUCCESS} strokeWidth="1" />
            {/* Leaf blade contour */}
            <path
              d="M 0 -68 C 30 -52, 50 -20, 48 16 C 46 46, 26 62, 0 65 C -26 62, -46 46, -48 16 C -50 -20, -30 -52, 0 -68 Z"
              fill={SUCCESS}
              fillOpacity="0.15"
              stroke={SUCCESS}
              strokeWidth="1.4"
            />
            {/* Secondary delicate leaf veins */}
            <path d="M 0 -28 Q -18 -34 -31 -25" fill="none" stroke={SUCCESS} strokeWidth="0.7" strokeOpacity="0.5" />
            <path d="M 0 -28 Q 18 -34 31 -25" fill="none" stroke={SUCCESS} strokeWidth="0.7" strokeOpacity="0.5" />
            <path d="M 0 18 Q -22 14 -37 25" fill="none" stroke={SUCCESS} strokeWidth="0.7" strokeOpacity="0.5" />
            <path d="M 0 18 Q 22 14 37 25" fill="none" stroke={SUCCESS} strokeWidth="0.7" strokeOpacity="0.5" />
            {/* Central midrib & transverse divider creating 4 symmetric zones */}
            <line x1="0" y1="-64" x2="0" y2="65" stroke={SUCCESS} strokeWidth="1.4" strokeOpacity="0.85" />
            <line x1="-47" y1="0" x2="47" y2="0" stroke={TEXT_SEC} strokeWidth="1" strokeDasharray="3 2.5" />

            {/* Quadrant 1 (Top-Left: Experimental) */}
            <circle cx="-21" cy="-22" r="14.5" fill={SUCCESS} fillOpacity="0.24" stroke={SUCCESS} strokeWidth="1.2" />
            <text x="-21" y="-18.5" textAnchor="middle" fontSize="10" fontWeight="500" fill={SUCCESS}>
              1
            </text>

            {/* Quadrant 2 (Top-Right: Negative Ctrl A) */}
            <circle cx="21" cy="-22" r="14.5" fill={PRIMARY} fillOpacity="0.16" stroke={PRIMARY} strokeWidth="1" strokeDasharray="2.5 1.5" />
            <text x="21" y="-18.5" textAnchor="middle" fontSize="10" fontWeight="500" fill={PRIMARY}>
              2
            </text>

            {/* Quadrant 3 (Bottom-Left: Negative Ctrl B) */}
            <circle cx="-21" cy="24" r="14.5" fill={PRIMARY} fillOpacity="0.16" stroke={PRIMARY} strokeWidth="1" strokeDasharray="2.5 1.5" />
            <text x="-21" y="27.5" textAnchor="middle" fontSize="10" fontWeight="500" fill={PRIMARY}>
              3
            </text>

            {/* Quadrant 4 (Bottom-Right: Empty/Background Ctrl) */}
            <circle cx="21" cy="24" r="14.5" fill={BG} fillOpacity="0.8" stroke={BORDER} strokeWidth="1" strokeDasharray="2.5 2" />
            <text x="21" y="27.5" textAnchor="middle" fontSize="10" fontWeight="500" fill={TEXT_SEC}>
              4
            </text>
          </g>

          {/* Left Flank Cards: Q1 & Q3 */}
          <rect x="402" y="96" width="106" height="44" rx="5" fill={BG} stroke={SUCCESS} strokeWidth="0.9" />
          <text x="410" y="112" fontSize="8.6" fontWeight="500" fill={SUCCESS}>
            象限 1 · 实验组
          </text>
          <text x="410" y="128" fontSize="7.9" fontWeight="400" fill={TEXT}>
            nLUC-A + cLUC-B
          </text>
          <line x1="508" y1="118" x2="533" y2="124" stroke={SUCCESS} strokeWidth="0.9" />

          <rect x="402" y="156" width="106" height="44" rx="5" fill={BG} stroke={PRIMARY} strokeWidth="0.8" />
          <text x="410" y="172" fontSize="8.6" fontWeight="500" fill={PRIMARY}>
            象限 3 · 阴性对照
          </text>
          <text x="410" y="188" fontSize="7.7" fontWeight="400" fill={TEXT_SEC}>
            nLUC-对照 + cLUC-B
          </text>
          <line x1="508" y1="178" x2="533" y2="173" stroke={PRIMARY} strokeWidth="0.9" />

          {/* Right Flank Cards: Q2 & Q4 */}
          <rect x="628" y="96" width="106" height="44" rx="5" fill={BG} stroke={PRIMARY} strokeWidth="0.8" />
          <text x="636" y="112" fontSize="8.6" fontWeight="500" fill={PRIMARY}>
            象限 2 · 阴性对照
          </text>
          <text x="636" y="128" fontSize="7.7" fontWeight="400" fill={TEXT_SEC}>
            nLUC-A + cLUC-对照
          </text>
          <line x1="628" y1="118" x2="603" y2="124" stroke={PRIMARY} strokeWidth="0.9" />

          <rect x="628" y="156" width="106" height="44" rx="5" fill={BG} stroke={BORDER} strokeWidth="0.9" strokeDasharray="2.5 1.5" />
          <text x="636" y="172" fontSize="8.6" fontWeight="500" fill={TEXT_SEC}>
            象限 4 · 本底对照
          </text>
          <text x="636" y="188" fontSize="7.8" fontWeight="400" fill={TEXT_SEC}>
            空载 / 区室本底对照
          </text>
          <line x1="628" y1="178" x2="603" y2="173" stroke={BORDER} strokeWidth="0.9" />

          {/* Bottom leaf design takeaway */}
          <rect x="402" y="227" width="332" height="27" rx="5" fill={BG} stroke={HAIRLINE} strokeWidth="0.9" />
          <text x="568" y="244" textAnchor="middle" fontSize="8.1" fontWeight="400" fill={TEXT_SEC}>
            同一叶片配对注射 → 消除叶龄与生理状态差异 · 适用 BiFC / Split-LUC
          </text>
        </g>
      </svg>
    ),
  },
];
