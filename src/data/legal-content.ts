export type LegalTextRun =
  | string
  | {
      text: string;
      bold?: boolean;
      important?: boolean;
      href?: string;
      external?: boolean;
    };

export type LegalListItem = {
  runs: LegalTextRun[];
  important?: boolean;
};

export type LegalBlock =
  | {
      type: 'paragraph';
      runs: LegalTextRun[];
      important?: boolean;
    }
  | {
      type: 'list';
      items: LegalListItem[];
      spaced?: boolean;
    }
  | {
      type: 'cards';
      cards: Array<{
        title: string;
        description: string;
      }>;
    }
  | {
      type: 'infoBox';
      rows: Array<{
        label: string;
        value: string;
      }>;
    };

export type LegalSection = {
  id?: string;
  heading: string;
  blocks: LegalBlock[];
};

export type LegalDocumentContent = {
  id: 'site-privacy' | 'site-terms';
  title: string;
  updatedDate: string;
  pagePath: string;
  summaryLead: string;
  keyHighlights: string[];
  sections: LegalSection[];
};

export const LEGAL_DOCUMENT_CONTENTS: Record<
  LegalDocumentContent['id'],
  LegalDocumentContent
> = {
  'site-privacy': {
    id: 'site-privacy',
    title: '隐私政策',
    updatedDate: '更新日期：2025年1月1日',
    pagePath: '/privacy',
    summaryLead: '重要提示：以下标红条款涉及您的个人信息收集范围、保存期限、对外共享、法定权利与撤回渠道及未成年人限制，请务必仔细阅读。',
    keyHighlights: [
      '收集范围包括姓名、机构/职位、邮箱、手机号、收货/实验室地址、账单信息、询价及服务器日志。',
      '保存期限：账户信息于注销后保留 24 个月；订单记录（税务合规）至少保留 3 年；通信记录 12 个月；日志 30 天。',
      '信息共享：为完成采购与履约，可能向供应商/分销商转发询价、向物流提供收货信息、向支付网关传输交易信息或依法配合监管调取。',
      '法定权利与未成年人限制：您享有知情、访问、更正、删除、撤回同意与投诉权（联系 legal@libereal.cn）；本平台不向 18 岁以下未成年人提供服务。',
    ],
    sections: [
      {
        heading: '一、信息收集',
        blocks: [
          {
            type: 'paragraph',
            runs: ['当您注册账户、提交询价或下单时，我们可能收集您的以下信息：'],
          },
          {
            type: 'list',
            items: [
              { important: true, runs: ['姓名、公司名称、职位'] },
              { important: true, runs: ['电子邮件地址、电话号码'] },
              { important: true, runs: ['收货/实验室地址'] },
              { important: true, runs: ['账单信息（仅用于交易处理，不存储完整信用卡信息）'] },
              { important: true, runs: ['实验需求、询价产品信息'] },
              { important: true, runs: ['IP 地址、浏览器类型、访问时间（服务器日志）'] },
            ],
          },
        ],
      },
      {
        heading: '二、信息使用',
        blocks: [
          {
            type: 'paragraph',
            runs: ['我们收集的信息仅用于以下目的：'],
          },
          {
            type: 'list',
            items: [
              { runs: ['处理询价、订单及相关客户服务'] },
              { runs: ['发送订单确认、发货通知、技术支持回复'] },
              { runs: ['产品推荐与优惠信息推送（您可随时退订）'] },
              { runs: ['网站功能改进与安全监控'] },
              { runs: ['遵守法律法规要求'] },
            ],
          },
        ],
      },
      {
        heading: '三、信息保存',
        blocks: [
          {
            type: 'list',
            items: [
              { important: true, runs: ['账户信息：保留至您注销账户后 24 个月'] },
              { important: true, runs: ['订单记录：保留至少 3 年（税务合规要求）'] },
              { important: true, runs: ['通信记录：保留 12 个月'] },
              { important: true, runs: ['服务器日志：保留 30 天'] },
            ],
          },
        ],
      },
      {
        heading: '四、信息共享',
        blocks: [
          {
            type: 'paragraph',
            important: true,
            runs: ['未经您同意，我们不会向第三方出售或出租您的个人信息。以下情况除外：'],
          },
          {
            type: 'list',
            items: [
              { important: true, runs: ['向供应商/分销商转发询价，以完成产品采购'] },
              { important: true, runs: ['向物流合作方提供收货信息'] },
              { important: true, runs: ['支付网关处理交易（符合 PCI DSS 标准）'] },
              { important: true, runs: ['法律法规要求（公安、法院、监管机构）'] },
            ],
          },
        ],
      },
      {
        heading: '五、信息保护',
        blocks: [
          {
            type: 'list',
            items: [
              { runs: ['全站 HTTPS 加密传输'] },
              { runs: ['账户密码 bcrypt 加密存储'] },
              { runs: ['数据库访问权限严格管控'] },
              { runs: ['定期安全漏洞扫描与修复'] },
              { runs: ['员工访问日志审计'] },
            ],
          },
        ],
      },
      {
        heading: '六、您的权利',
        blocks: [
          {
            type: 'paragraph',
            runs: ['根据《个人信息保护法》，您享有以下权利：'],
          },
          {
            type: 'list',
            items: [
              { important: true, runs: [{ text: '知情权：', bold: true }, '了解我们如何收集、使用您的信息'] },
              { important: true, runs: [{ text: '访问权：', bold: true }, '登录账户查看您的个人信息'] },
              { important: true, runs: [{ text: '更正权：', bold: true }, '更正不准确的个人信息'] },
              { important: true, runs: [{ text: '删除权：', bold: true }, '要求删除您的账户及相关数据（可通过 legal@libereal.cn 提交删除请求）'] },
              { important: true, runs: [{ text: '撤回同意：', bold: true }, '随时撤回Cookie授权（见下方说明）'] },
              { important: true, runs: [{ text: '投诉权：', bold: true }, '向有关监管机构投诉'] },
            ],
          },
        ],
      },
      {
        heading: '七、Cookie 政策',
        blocks: [
          {
            type: 'paragraph',
            runs: ['我们使用 Cookie 和类似技术来改善用户体验：'],
          },
          {
            type: 'cards',
            cards: [
              {
                title: '必要 Cookie',
                description: '用于维持登录状态、购物车功能、 session 安全。不可关闭。',
              },
              {
                title: '功能 Cookie',
                description: '记住语言偏好、显示设置。您可通过浏览器设置关闭。',
              },
              {
                title: '分析 Cookie',
                description: '帮助我们了解访客行为以改进网站。也可通过浏览器关闭。',
              },
            ],
          },
        ],
      },
      {
        heading: '八、未成年人信息',
        blocks: [
          {
            type: 'paragraph',
            important: true,
            runs: ['我们不向 18 岁以下未成年人提供服务，也不故意收集其个人信息。如家长或监护人发现未成年人注册了账户，请联系我们（legal@libereal.cn）予以删除。'],
          },
        ],
      },
      {
        heading: '九、政策更新',
        blocks: [
          {
            type: 'paragraph',
            runs: ['我们可能不时更新本隐私政策。重大变更将在网站显著位置发布通知。建议您定期查阅。'],
          },
        ],
      },
      {
        id: 'libereal-mail',
        heading: '十、LIBEREAL MAIL 与 Google 用户数据',
        blocks: [
          {
            type: 'paragraph',
            runs: [
              'LIBEREAL MAIL（',
              { text: 'https://mail.libereal.cn', href: 'https://mail.libereal.cn', external: true },
              '）是南京天放生物科技有限公司为 Libereal 内部使用而运营的邮件管理系统。应用说明见 ',
              { text: 'LIBEREAL MAIL 主页', href: '/mail' },
              '。用户可以使用 Google 账号登录，该登录只用于核验身份。',
            ],
          },
          {
            type: 'paragraph',
            runs: ['通过 Google 登录访问的用户数据限于 openid、email、profile 范围：'],
          },
          {
            type: 'list',
            spaced: true,
            items: [
              { runs: ['姓名'] },
              { runs: ['电子邮件地址'] },
              { runs: ['Google 账号标识'] },
            ],
          },
          {
            type: 'paragraph',
            runs: ['这些数据的用途如下：'],
          },
          {
            type: 'list',
            spaced: true,
            items: [
              { runs: ['确认登录者身份，并将其与内部邮件账户对应'] },
              { runs: ['不用于广告，包括个性化广告、再营销或基于兴趣的广告'] },
              { runs: ['不出售、不出租，也不向第三方共享；法律要求或提供本服务所必需的处理除外'] },
            ],
          },
          {
            type: 'paragraph',
            runs: ['保存期限与删除：'],
          },
          {
            type: 'list',
            spaced: true,
            items: [
              { runs: ['姓名、电子邮件地址和 Google 账号标识，在该人员持有内部 LIBEREAL MAIL 账户期间保留'] },
              { runs: ['账户关闭后，或我们核实删除请求后，相关 Google 用户数据在 30 日内删除或做匿名化处理；法律要求保留的除外'] },
              {
                runs: [
                  '删除请求请发送至 ',
                  { text: 'legal@libereal.cn', href: 'mailto:legal@libereal.cn', external: true },
                  '，并注明 Google 账号邮箱。我们会先核实身份，再删除并回复处理结果',
                ],
              },
            ],
          },
          {
            type: 'paragraph',
            runs: ['我们遵守 Google API Services User Data Policy，包括其中的 Limited Use 要求：'],
          },
          {
            type: 'list',
            items: [
              { runs: ['Google 用户数据只用于向用户提供或改进 LIBEREAL MAIL 中面向用户的身份核验功能，或用于该政策允许的安全与合规用途'] },
              { runs: ['不将 Google 用户数据用于广告'] },
              { runs: ['不向第三方出售 Google 用户数据'] },
              { runs: ['不向第三方传输 Google 用户数据，除非为提供或改进上述用户可见功能所必需、为遵守适用法律、在合并或收购中已向用户说明，或已获得用户明确同意'] },
              { runs: ['不允许人工读取 Google 用户数据，除非已获得用户明确同意、为调查滥用或安全问题、为遵守适用法律，或数据已汇总用于内部运营且无法识别个人'] },
            ],
          },
        ],
      },
      {
        heading: '十一、联系我们',
        blocks: [
          {
            type: 'infoBox',
            rows: [
              { label: '公司名称：', value: '南京天放生物科技有限公司' },
              { label: '地址：', value: '南京市雨花台区西善桥南路108号' },
              { label: '电子邮件：', value: 'legal@libereal.cn' },
              { label: 'ICP备案号：', value: '苏ICP备2026025232号' },
              { label: '公安机关备案号：', value: '苏公网安备32011402012523号' },
            ],
          },
        ],
      },
    ],
  },
  'site-terms': {
    id: 'site-terms',
    title: '网站使用条款',
    updatedDate: '更新日期：2026年7月17日',
    pagePath: '/terms',
    summaryLead: '重要提示：以下标红条款涉及账号责任、价格库存变更与合同成立规则、付款账期义务、订单取消赔偿、试剂退换货限制及责任分配，请务必仔细阅读。',
    keyHighlights: [
      '账号凭证须妥善保管；询价信息不构成销售承诺，合同成立前本站可更新价格、规格与库存。',
      '支付宝订单须在 24 小时内预付；内部报销、经费审批或发票流程延迟不改变到期付款义务，部分争议不影响无争议货款按期支付。',
      '订单成立并进入采购、备货或定制后无约定或法定依据拒收或取消的，应赔偿有凭证且可预见的合理损失。',
      '机构或生产经营用途采购的试剂交付后原则上不接受无理由退换；收到货物须于 7 天内验收，因使用或保存不当等导致的损失由相应责任方承担。',
    ],
    sections: [
      {
        id: 'website',
        heading: '一、网站使用条款',
        blocks: [
          {
            type: 'paragraph',
            runs: ['访问或使用 LIBEREAL 网站（以下简称"本站"），即表示您同意遵守本条款。'],
          },
          {
            type: 'list',
            items: [
              { runs: ['您同意仅将本站用于合法目的，不得进行任何违法活动'] },
              { important: true, runs: ['账户使用人应妥善保管登录凭证；发现异常使用后应及时通知本站，双方按各自过错和法律规定承担相应责任'] },
              { important: true, runs: ['产品价格、库存和预计货期会随市场与厂家供货情况变化；询价信息不构成销售承诺，直接下单交易依本页及《销售条款和条件》确定合同成立时间'] },
              { important: true, runs: ['合同成立前，本站可以更新价格、规格和库存；合同成立后的价格与履行内容以订单快照、报价确认或书面协议为准'] },
              { runs: ['产品图片仅供参考，以实际交付为准'] },
              { runs: ['因网络故障或系统维护造成服务中断时，本站将采取合理措施恢复服务；责任承担依故障原因、过错及适用法律确定'] },
            ],
          },
        ],
      },
      {
        id: 'sales',
        heading: '二、销售条款和条件',
        blocks: [
          {
            type: 'list',
            items: [
              { important: true, runs: [{ text: '订单确认：', bold: true }, '询价在正式报价被接受时成立交易；直接订单在系统确认、收款或双方签署书面文件时成立，以最早发生者为准。未收款且标注“待确认”的回执仅表示收到申请。'] },
              { important: true, runs: [{ text: '付款条款：', bold: true }, '支付宝订单在创建后 24 小时内预付；对公转账、锐竞和喀斯玛订单在授信额度内先交货后付款，默认账期自全部交货之日起 30 天。'] },
              { important: true, runs: [{ text: '采购方义务：', bold: true }, '内部报销、经费审批、发票流转或第三方采购平台处理延迟不改变到期付款义务。对部分货物存在争议时，无争议货款仍应按期支付。'] },
              { important: true, runs: [{ text: '订单取消：', bold: true }, '订单成立并进入采购、备货或定制后，采购方无约定或法定依据拒绝收货或要求取消的，应赔偿有凭证且可预见的合理损失；可回收价值、再次销售所得和避免发生的费用应予扣除。质量问题、错误交付及依法或依约解除的情形除外。'] },
              { runs: [{ text: '发票：', bold: true }, '我们开具增值税专用发票或普通发票，随货寄出或单独寄送；支持电子发票，发送至客户指定邮箱或实时通讯工具。'] },
              { runs: [{ text: '交付：', bold: true }, '页面货期为预计时间，确认订单中的交付承诺为履行依据。客观供货变化发生时，本站会及时通知并协商替代、部分履行、延期或解除未履行部分。'] },
              { runs: [{ text: '运费：', bold: true }, '运费及其他配送费用将在确认订单前显示。'] },
              { important: true, runs: [{ text: '验收：', bold: true }, '收到货物后请于 7 天内验收，如有质量问题或货物件数不符，请立即联系我们。'] },
              { important: true, runs: [{ text: '退货：', bold: true }, '试剂、抗体、定制及需特定温控的产品，按商品性质、下单时的显著提示和适用法律处理；经核实属于产品质量问题或错误交付的，依法提供退换或其他处理。详情见退货政策。'] },
              { important: true, runs: [{ text: '试剂特殊属性：', bold: true }, '机构或生产经营用途采购的试剂，交付后原则上不接受无理由退换。生活消费用途订单依法享有的权利不受影响；拆封后品质易改变或试用后价值明显降低的试剂，须在购买环节显著提示并经单独确认后排除七日无理由退货。'] },
              { runs: [{ text: '质保：', bold: true }, '产品享有原厂质保期，质保期内质量问题免费更换（需提供实验数据）。'] },
              { important: true, runs: [{ text: '责任分配：', bold: true }, '因使用或保存不当、实验设计或操作原因造成的损失，由相应责任方承担；产品质量、错误交付、故意或重大过失及法律规定不得免除的责任不受本条限制。'] },
            ],
          },
        ],
      },
      {
        heading: '三、知识产权',
        blocks: [
          {
            type: 'paragraph',
            runs: ['本网站上的所有内容（文字、图片、数据、产品信息）版权归 LIBEREAL 或其供应商所有，未经授权不得复制、转载、传播。'],
          },
        ],
      },
      {
        heading: '四、联系我们',
        blocks: [
          {
            type: 'infoBox',
            rows: [{ label: '电子邮件：', value: 'legal@libereal.cn' }],
          },
        ],
      },
    ],
  },
};

export function getLegalDocumentContent(docId: string): LegalDocumentContent | null {
  if (docId === 'site-privacy' || docId === 'site-terms') {
    return LEGAL_DOCUMENT_CONTENTS[docId];
  }
  return null;
}
