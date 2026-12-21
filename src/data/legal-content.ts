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
      type: 'table';
      headers: string[];
      rows: string[][];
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
    updatedDate: '更新日期：2026年12月17日',
    pagePath: '/privacy',
    summaryLead: '重要提示：以下标红条款涉及您的个人信息收集范围、保存期限、对外共享、法定权利与撤回渠道及未成年人限制，请务必仔细阅读。',
    keyHighlights: [
      '收集范围遵循最小必要原则，涵盖联系人姓名、单位/课题组信息、邮箱、手机号、收货地址、交易开票信息及安全运行日志；本站不收集银行卡号、身份证号、医疗健康等敏感个人信息。',
      '保存期限：网站安全运行与访问日志保存不少于 6 个月；订单与发票记录依法保存不少于 3 年；账户注销申请核实后于 15 个工作日内完成处理并删除或匿名化相关个人资料。',
      '信息共享与第三方：仅在采购履约必需时向合作供应商/分销商、物流承运方、支付宝交易通道、短信服务及在线客服系统提供必要信息；Google 登录仅面向海外或具备访问条件的用户用于身份核验。',
      '法定权利与红线提示：您可在账户设置或致信 legal@libereal.cn 行使查阅、更正、删除、撤回同意与投诉举报权；请勿提交患者临床隐私、人类遗传资源或涉密研究数据；本站不向 18 岁以下未成年人提供服务。',
    ],
    sections: [
      {
        heading: '一、个人信息的收集与使用清单',
        blocks: [
          {
            type: 'paragraph',
            runs: [
              'LIBEREAL（libereal.cn）由南京天放生物科技有限公司自营运营，仅面向高校、医院实验室、科研院所及企业研发机构提供科研试剂、耗材与仪器采购服务。我们依据《个人信息保护法》《网络安全法》及《网络数据安全管理条例》，遵循合法、正当、必要与诚信原则分场景收集如下个人信息：',
            ],
          },
          {
            type: 'paragraph',
            important: true,
            runs: [
              '重要说明：本站不收集完整银行卡号、身份证号、生物识别特征或患者医疗健康等敏感个人信息。请勿在询价备注、收货说明或经验分享内容中填写任何患者临床隐私、病历资料、人类遗传资源数据或国家保密/涉密科研资料。',
            ],
          },
          {
            type: 'table',
            headers: ['业务功能', '收集的信息类别', '使用目的与方式', '是否必选'],
            rows: [
              [
                '账号注册与登录验证',
                '电子邮件地址、手机号码（短信验证码）、账号密码（单向 bcrypt 加密存储）',
                '创建机构采购账号、核验登录身份、保障账号安全与找回凭证',
                '必选（基础注册）',
              ],
              [
                '机构与实验室认证',
                '联系人姓名、单位名称、院系/科室/课题组信息、身份类型（部分学生账号需填写导师姓名及联系电话）',
                '核实科研采购主体资格、匹配对公报价或授信账期及发票抬头',
                '提交询价或下单前必选',
              ],
              [
                '询价、下单与售后履约',
                '收货人姓名、收货手机号、实验室/收货地址、询价或订单商品明细、开票信息',
                '编制报价单、安排常温/冷链配送、开具增值税发票及办理验收与售后',
                '仅发起询价或下单时收集',
              ],
              [
                '在线支付与对公结算',
                '订单编号、应付金额、支付宝交易状态与流水号（不采集完整银行卡信息）',
                '完成订单支付宝即时付款，或核对线下对公转账、锐竞/喀斯玛平台结算状态',
                '仅支付或对账时收集',
              ],
              [
                '网站安全运行与防刷防护',
                'IP 地址、请求时间、访问路径与异常错误日志（不记录表单明文个人信息）',
                '防范网络攻击与恶意爬虫、保障系统稳定运行并履行法定安全日志留存义务',
                '访问网站时自动产生',
              ],
              [
                '科研经验分享（可选）',
                '用户主动编写的实验方案与配方参数文本',
                '经管理员人工审核脱敏后仅以匿名科研经验形式展示，公开页面不展示个人姓名、微信号或头像',
                '完全可选',
              ],
            ],
          },
        ],
      },
      {
        heading: '二、信息使用原则',
        blocks: [
          {
            type: 'paragraph',
            runs: ['我们收集的信息严格限定于以下必要业务目的，不用于与科研采购服务无关的用途，也不开展基于个人画像的自动化营销决策：'],
          },
          {
            type: 'list',
            items: [
              { runs: ['处理您的科研试剂询价、订单确认、交付与售后支持'] },
              { runs: ['发送必要的订单状态变更通知、物流跟踪信息及账号安全验证通知'] },
              { runs: ['维护网站运行安全、防范异常访问与故障排查'] },
              { runs: ['履行《电子商务法》《网络安全法》及财税合规规定的法定义务'] },
            ],
          },
        ],
      },
      {
        heading: '三、信息保存期限与注销处理',
        blocks: [
          {
            type: 'list',
            items: [
              { important: true, runs: ['网站运行与安全访问日志：依据《网络安全法》等相关法律法规要求，留存网络日志不少于 6 个月（180 天）。'] },
              { important: true, runs: ['订单与交易结算档案：依据《中华人民共和国电子商务法》及国家财税会计规定，商品交易信息、合同快照、开票及收付款记录自交易完成之日起保存不少于 3 年。'] },
              { important: true, runs: ['未成交普通询价：用于报价确认与商务跟进；自最后一次有效沟通起超过 12 个月未达成交易且无后续跟进需要的，纳入离线归档管理或按期清理。'] },
              { important: true, runs: ['账户注销与删除期限：在账户无未完成订单或未结清应付款的前提下，您通过账户设置指引或致信 legal@libereal.cn 提交注销/删除申请并经身份核验后，我们将在 15 个工作日内完成账号注销，并删除或匿名化处理您的账户个人信息；依法应予留存的交易档案及安全日志除外（到期后统一删除或不可逆匿名化）。'] },
            ],
          },
        ],
      },
      {
        heading: '四、信息共享、委托处理与第三方服务',
        blocks: [
          {
            type: 'paragraph',
            important: true,
            runs: ['未经您明确同意，我们不会向第三方出售、出租或共享您的个人信息。仅在履行采购合同或遵守法定义务的最小必要范围内，涉及以下接收方或服务支撑方：'],
          },
          {
            type: 'list',
            items: [
              { important: true, runs: ['原厂供应商与授权分销商：仅在完成特定产品报价核验或直供履约必要时提供采购需求信息。'] },
              { important: true, runs: ['物流与冷链承运方：向专业快递或冷链承运商提供收货人姓名、联系电话及实验室收货地址，用于完成试剂配送与签收。'] },
              { important: true, runs: ['支付与基础验证服务：订单在线付款跳转由支付宝官方支付通道直接处理（本站不直接采集完整银行卡信息）；账号安全短信验证码由阿里云短信服务发送。'] },
              { important: true, runs: ['在线客服服务：本站使用自有在线客服系统，仅在您主动发起在线咨询时处理您提交的沟通内容与订单协助请求，不向第三方客服平台传输您的个人信息。'] },
              { important: true, runs: ['Google 账号登录：网站提供的 Google 账号登录入口面向海外或具备访问条件的用户，仅在用户主动选择该登录方式时用于核验登录身份。'] },
              { important: true, runs: ['法定监管披露：依法配合公安机关、网信部门、市场监管部门或人民法院等有权机关依照法定程序开展的调取或检查。'] },
            ],
          },
        ],
      },
      {
        heading: '五、信息保护措施',
        blocks: [
          {
            type: 'list',
            items: [
              { runs: ['全站强制使用 HTTPS/TLS 加密传输，防止网络传输过程中的窃听与篡改'] },
              { runs: ['账户密码采用 bcrypt 单向加盐哈希存储，不保存用户明文密码'] },
              { runs: ['后台管理与客户资料严格实行最小权限控制、操作留痕与访问审计'] },
              { runs: ['严格限制公网服务端日志字段，不在应用日志中打印客户姓名、手机号或邮箱明文'] },
              { runs: ['离线归档客户台账采用全盘加密及独立加密容器保管，并实行双盘离线冷备份管理'] },
            ],
          },
        ],
      },
      {
        heading: '六、您的法定权利与投诉举报渠道',
        blocks: [
          {
            type: 'paragraph',
            runs: ['根据《个人信息保护法》及《网络数据安全管理条例》，您享有以下权利，并可通过专属渠道行使或投诉举报：'],
          },
          {
            type: 'list',
            items: [
              { important: true, runs: [{ text: '知情与查阅权：', bold: true }, '您可随时查看本政策并登录「账户设置」查阅或复制您的基本账户资料与订单记录。'] },
              { important: true, runs: [{ text: '更正与补充权：', bold: true }, '发现信息有误或不完整时，可在账户设置更新或联系客服协助核验更正。'] },
              { important: true, runs: [{ text: '删除权与账户注销：', bold: true }, '您可在「账户设置 → 账号注销与个人信息删除」查看流程，或发送请求至 legal@libereal.cn，我们在核验身份后于 15 个工作日内完成处理与回复。'] },
              { important: true, runs: [{ text: '撤回同意权：', bold: true }, '您可随时通过浏览器清除非必要本地存储或申请注销账户来撤回后续处理授权；撤回不影响撤回前已发生订单及依法留存义务的效力。'] },
              { important: true, runs: [{ text: '投诉举报入口：', bold: true }, '如发现数据安全风险、疑似泄露或对本政策执行有异议，请发送邮件至 ', { text: 'legal@libereal.cn', href: 'mailto:legal@libereal.cn', external: true }, '（我们将在 15 个工作日内核查答复），您亦有权向网信部门或公安机关投诉举报。'] },
            ],
          },
        ],
      },
      {
        heading: '七、Cookie 与本地存储政策',
        blocks: [
          {
            type: 'paragraph',
            runs: ['本站仅使用维持登录态、安全验证及界面偏好所必需的 Cookie 与浏览器本地存储，不部署广告营销或跨站行为追踪 Cookie（详见 ', { text: 'Cookie 政策', href: '/cookies' }, '）：'],
          },
          {
            type: 'cards',
            cards: [
              {
                title: '必要 Cookie',
                description: '用于维持登录会话、购物车状态及人机安全验证（Session 与 CSRF 防护），为保障网站正常运行所必需。',
              },
              {
                title: '功能本地存储',
                description: '用于记住您的日夜主题切换、浏览筛选状态等界面偏好，可通过浏览器设置随时清除。',
              },
            ],
          },
        ],
      },
      {
        heading: '八、未成年人信息保护',
        blocks: [
          {
            type: 'paragraph',
            important: true,
            runs: ['本站仅面向年满 18 周岁的科研及企业采购人员提供服务，不向 18 岁以下未成年人提供服务，也不故意收集其个人信息。如监护人发现未成年人注册了账户，请联系 legal@libereal.cn 予以立即核实删除。'],
          },
        ],
      },
      {
        heading: '九、科研数据红线与政策更新',
        blocks: [
          {
            type: 'paragraph',
            runs: ['请科研用户在询价沟通、售后反馈或匿名经验分享中严格遵守科研伦理与国家数据安全法规，不得上传患者临床病历、人类遗传资源数据或涉密科研资料。我们可能根据法律法规变化及业务调整更新本政策，重大变更将在网站显著位置公告或以弹窗方式提示确认。'],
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
              { label: '投诉与删除受理：', value: 'legal@libereal.cn（核验后 15 个工作日内答复）' },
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
    updatedDate: '更新日期：2026年12月17日',
    pagePath: '/terms',
    summaryLead: '重要提示：以下标红条款涉及自营平台定位、账号与内容合规责任、价格库存变更与合同成立规则、付款账期义务、订单取消赔偿、试剂退换货限制及责任分配，请务必仔细阅读。',
    keyHighlights: [
      '本站为南京天放生物科技有限公司自营科研采购网站；账号凭证须妥善保管，严禁上传涉密或患者隐私数据，公开经验仅经审核后匿名发布。',
      '本站已关闭在线现金充值通道；支付宝订单须在 24 小时内预付，内部报销或审批延迟不改变到期付款义务，部分争议不影响无争议货款按期支付。',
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
            runs: [
              'LIBEREAL 网站（以下简称“本站”）是由南京天放生物科技有限公司独立运营的自营科研试剂、耗材及实验室设备电商采购平台（不设第三方商户自助开店或撮合交易市场）。访问或使用本站，即表示您代表所属采购机构或本人同意遵守本条款。',
            ],
          },
          {
            type: 'list',
            items: [
              { runs: ['您承诺仅将本站用于合法科研及机构采购目的，不得从事任何违法违规、恶意爬虫、破坏系统安全或干扰他人正常使用的行为'] },
              { important: true, runs: ['账户使用人应妥善保管登录凭证；发现异常使用后应及时通知本站，双方按各自过错和法律规定承担相应责任'] },
              { important: true, runs: ['内容合规与脱敏规则：用户向本站提交实验方案、缓冲液配方等技术经验供参考时，需经管理员人工审核并以匿名形式发布，不公开个人身份信息；用户不得发布违法违规内容，亦严禁提交患者个人隐私、临床病历、人类遗传资源数据或涉密科研资料'] },
              { important: true, runs: ['产品价格、库存和预计货期会随市场与厂家供货情况变化；询价信息不构成销售承诺，直接下单交易依本页及《销售条款和条件》确定合同成立时间'] },
              { important: true, runs: ['合同成立前，本站可以更新价格、规格和库存；合同成立后的价格与履行内容以订单快照、报价确认或书面协议为准'] },
              { runs: ['本网站不提供在线现金充值或预付储值卡销售服务；账户历史留存钱包或科研返利积分仅限用于本站合规采购订单结算抵扣，不可提现或对外转让'] },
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
