/**
 * 校样转交与准印办理的实体定义。
 *
 * 业务背景：同一卷校样在审校员之间转交，准印权限按「当前接手人」核定。
 * 交接生效后生成「有效校样交接回执」确认接手归属；已领纸样的现场点验
 * 以「点验签条」登记，被现任接手人认可或本人复验后形成「点验回执」；
 * 凭点验回执办理准印并留下「准印记录」，同一票只扎一次账。
 */

/** 本地演示身份 */
export type Identity = '甲' | '乙' | '丙'

export const IDENTITIES: Identity[] = ['甲', '乙', '丙']

/** 每个演示身份所属的组，组内附记只对本组可见 */
export const IDENTITY_GROUP: Record<Identity, string> = {
  甲: '甲组',
  乙: '乙组',
  丙: '丙组',
}

/** 校样票：一卷校样中的一张票（一题） */
export interface ProofTicket {
  id: string
  /** 卷号 */
  volume: string
  /** 题号 */
  number: string
  /** 校样正文（受限 HTML） */
  body: string
  /** 可共享摘要：所有能读到该卷的身份都可见 */
  sharedSummary: string
  /** 组内附记：按组隔离，其他组不可见 */
  notes: Partial<Record<string, string>>
  /** 纸样当前持有人（身份或印务组等），null 表示尚未领取 */
  physicalHolder: string | null
  /** 是否已准印（准印记录的唯一约束，同一票只扎一次账） */
  approved: boolean
}

/** 校样转交单 */
export interface HandoverOrder {
  id: string
  volume: string
  /** 交出人（登记时的当前接手人；初始登记为印务组） */
  from: string
  /** 接手人 */
  to: Identity
  status: '待生效' | '已生效' | '已撤回'
  registeredAt: string
  /** 生效时间；生效后才确认接手归属 */
  effectiveAt: string | null
}

/** 有效校样交接回执：本卷用来确认接手归属的记录 */
export interface HandoverReceipt {
  id: string
  orderId: string
  volume: string
  from: string
  to: Identity
  effectiveAt: string
}

/** 工作单：交接生效后为接手人开出的办理入口 */
export interface WorkOrder {
  id: string
  volume: string
  holder: Identity
  /** 来源有效校样交接回执 */
  receiptId: string
  openedAt: string
  /** 转出时间（下一次交接生效时间），未转出为 null */
  closedAt: string | null
  status: '办理中' | '已转出'
}

/** 点验签条：对已领纸样的现场点验记录，可迟报补登 */
export interface VerificationSlip {
  id: string
  ticketId: string
  volume: string
  /** 点验人 */
  verifier: Identity
  /** 从哪张工作单登记 */
  workOrderId: string
  /** 实物点验时间（签条上签署的时间，迟报时早于登记时间） */
  verifiedAt: string
  /** 登记（送达）时间 */
  registeredAt: string
  kind: '现场点验' | '迟报补登'
  /** 在册待认可 / 已被接手人认可补入 / 仅留存作历史凭证 / 已转为点验回执 */
  disposition: '在册' | '已认可补入' | '留存待复验' | '已转回执'
}

/** 点验回执：被承认的一次实物点验，是办理准印的依据 */
export interface VerificationReceipt {
  id: string
  ticketId: string
  volume: string
  basis: '接手人现场点验' | '迟报签条认可补入'
  /** 实物点验时间：认可补入时取签条的签署时间，绝不用送达时间冒充 */
  verifiedAt: string
  sourceSlipId: string
  /** 确认人（当时的当前接手人） */
  confirmedBy: Identity
  confirmedAt: string
}

/** 准印记录（已核准记录）：同一票只扎一次账 */
export interface ApprovalRecord {
  id: string
  ticketId: string
  volume: string
  /** 题号（冗余，便于回查与导出） */
  number: string
  /** 经办人（办理时的当前接手人） */
  approver: Identity
  workOrderId: string
  verificationReceiptId: string
  approvedAt: string
}

/** 纸样实物交接记录 */
export interface PhysicalTransfer {
  id: string
  ticketId: string
  volume: string
  from: string
  to: Identity
  kind: '领取' | '移交'
  at: string
}

/** 本地持久化的整体状态 */
export interface HandoverState {
  tickets: ProofTicket[]
  handovers: HandoverOrder[]
  receipts: HandoverReceipt[]
  workOrders: WorkOrder[]
  slips: VerificationSlip[]
  verificationReceipts: VerificationReceipt[]
  approvals: ApprovalRecord[]
  transfers: PhysicalTransfer[]
}

export type Result<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; message: string }
