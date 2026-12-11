import { beforeEach, describe, expect, it } from 'vitest'

import { OTHER_VOLUME, SEED_VOLUME, seedState } from '@/proof/handover/seed'
import {
  activeWorkOrder,
  buildDeliverable,
  claimPaper,
  currentReceiver,
  deliverablePayload,
  effectHandover,
  exportApprovalsCsv,
  listApprovals,
  listHandoverReceipts,
  listSlips,
  listTickets,
  listVerificationReceipts,
  listWorkOrders,
  registerHandover,
  registerVerification,
  requestApproval,
  setGroupNote,
  transferPaper,
  verificationReceiptFor,
  visibleVolumes,
} from '@/proof/handover/service'
import { __resetForTests, loadState } from '@/proof/handover/store'

const T1 = 'P-YM1-01'
const T2 = 'P-YM1-02'
const T3 = 'P-YM2-01'

// 验收时间线（虚构学校里仁中学，同一卷 LRZX-2026-YM1）
const t = {
  handoverABReg: '2026-12-02T09:00:00.000Z', // 甲登记甲→乙
  handoverABEff: '2026-12-02T09:10:00.000Z', // 乙确认，甲→乙生效
  claim: '2026-12-02T09:20:00.000Z', // 乙领取两票纸样
  verifyT1: '2026-12-02T09:30:00.000Z', // 乙现场点验 T1
  approveT1: '2026-12-02T09:31:00.000Z', // 乙办妥 T1 准印
  handoverBCReg: '2026-12-02T10:00:00.000Z', // 乙登记乙→丙
  handoverBCEff: '2026-12-02T10:10:00.000Z', // 丙确认，乙→丙生效
  lateReport: '2026-12-02T10:20:00.000Z', // 乙迟报 T2 点验签条
  lateSigned: '2026-12-02T09:50:00.000Z', // 签条签署的实物点验时间（交接生效前）
  movePaper: '2026-12-02T10:30:00.000Z', // 乙把 T2 纸样移交丙
  verifyT2: '2026-12-02T10:40:00.000Z', // 丙现场点验 T2
  approveT2: '2026-12-02T10:41:00.000Z', // 丙办妥 T2 准印
}

beforeEach(() => {
  __resetForTests(seedState())
})

/** 甲→乙交接生效，乙领到两票纸样 */
function handoverTo乙(): void {
  const reg = registerHandover('甲', SEED_VOLUME, '乙', t.handoverABReg)
  expect(reg.ok).toBe(true)
  const eff = effectHandover('乙', reg.ok ? reg.order.id : '', t.handoverABEff)
  expect(eff.ok).toBe(true)
  expect(claimPaper('乙', T1, t.claim).ok).toBe(true)
  expect(claimPaper('乙', T2, t.claim).ok).toBe(true)
}

/** 乙办妥 T1 准印 */
function approveT1By乙(): void {
  expect(registerVerification('乙', T1, t.verifyT1, t.verifyT1).ok).toBe(true)
  expect(requestApproval('乙', T1, undefined, t.approveT1).ok).toBe(true)
}

/** 乙→丙交接生效（T2 纸样未移交、未点验） */
function handoverTo丙(): void {
  const reg = registerHandover('乙', SEED_VOLUME, '丙', t.handoverBCReg)
  expect(reg.ok).toBe(true)
  const eff = effectHandover('丙', reg.ok ? reg.order.id : '', t.handoverBCEff)
  expect(eff.ok).toBe(true)
}

/** 乙从旧工作单迟报 T2 在交接生效前已签的点验 */
function lateReportT2By乙(): void {
  const result = registerVerification('乙', T2, t.lateSigned, t.lateReport)
  expect(result.ok).toBe(true)
}

describe('交接生效与接手归属', () => {
  it('交接生效后开立有效校样交接回执，旧单转出、新单开立', () => {
    handoverTo乙()
    expect(currentReceiver(SEED_VOLUME)).toBe('乙')
    const receipts = listHandoverReceipts('乙')
    expect(receipts.map((item) => `${item.from}->${item.to}`)).toContain('甲->乙')
    const orders = listWorkOrders('乙')
    expect(orders.some((order) => order.status === '办理中' && order.volume === SEED_VOLUME)).toBe(true)
    const 甲orders = listWorkOrders('甲')
    expect(甲orders.find((order) => order.volume === SEED_VOLUME)?.status).toBe('已转出')
  })

  it('非当前接手人不能登记转交', () => {
    const result = registerHandover('乙', SEED_VOLUME, '丙', t.handoverABReg)
    expect(result.ok).toBe(false)
    expect(result.ok || result.message).toContain('当前接手人')
  })

  it('转交单须由接手人本人确认生效', () => {
    const reg = registerHandover('甲', SEED_VOLUME, '乙', t.handoverABReg)
    expect(reg.ok).toBe(true)
    const orderId = reg.ok ? reg.order.id : ''
    const wrong = effectHandover('丙', orderId, t.handoverABEff)
    expect(wrong.ok).toBe(false)
    expect(currentReceiver(SEED_VOLUME)).toBe('甲')
  })

  it('不能转交给自己，也不能重复登记待生效转交单', () => {
    expect(registerHandover('甲', SEED_VOLUME, '甲', t.handoverABReg).ok).toBe(false)
    expect(registerHandover('甲', SEED_VOLUME, '乙', t.handoverABReg).ok).toBe(true)
    expect(registerHandover('甲', SEED_VOLUME, '丙', t.handoverABReg).ok).toBe(false)
  })
})

describe('验收主线：同一卷两票，先乙后丙', () => {
  it('乙办妥一票准印，回执与已核准记录在册', () => {
    handoverTo乙()
    approveT1By乙()
    const approvals = listApprovals('乙')
    expect(approvals).toHaveLength(1)
    expect(approvals[0].approver).toBe('乙')
    expect(approvals[0].ticketId).toBe(T1)
    const receipt = verificationReceiptFor(T1)
    expect(receipt?.basis).toBe('接手人现场点验')
    expect(receipt?.verifiedAt).toBe(t.verifyT1)
  })

  it('转交后乙无新准印资格，丙不能仅凭接手续办准印，也不能把未见纸样记作已点验', () => {
    handoverTo乙()
    approveT1By乙()
    handoverTo丙()
    lateReportT2By乙()

    // 乙的旧准印资格不能沿用到这张票
    const by乙 = requestApproval('乙', T2, undefined, t.lateReport)
    expect(by乙.ok).toBe(false)
    expect(by乙.ok || by乙.message).toContain('准印权限按当前接手人核定')

    // 丙未见纸样，不能登记现场点验
    const verify = registerVerification('丙', T2, t.lateReport, t.lateReport)
    expect(verify.ok).toBe(false)
    expect(verify.ok || verify.message).toContain('不能把未见的纸样记作已点验')

    // 丙不认可签条直接申请：不准印，签条仅留存待复验
    const first = requestApproval('丙', T2, undefined, t.lateReport)
    expect(first.ok).toBe(false)
    expect(first.ok || first.message).toContain('仅留存作历史凭证')
    const slip = listSlips('丙').find((item) => item.ticketId === T2)
    expect(slip?.disposition).toBe('留存待复验')
    expect(loadState().tickets.find((ticket) => ticket.id === T2)?.approved).toBe(false)

    // 再次申请仍不准：签条只是历史凭证，须收件复验
    const again = requestApproval('丙', T2, undefined, t.movePaper)
    expect(again.ok).toBe(false)
    expect(again.ok || again.message).toContain('重新点验')
  })

  it('留存路径：丙收件复验后从自己的工作单续办准印，同票只扎一次账', () => {
    handoverTo乙()
    approveT1By乙()
    handoverTo丙()
    lateReportT2By乙()
    expect(requestApproval('丙', T2, undefined, t.lateReport).ok).toBe(false)

    // 乙移交纸样，丙现场点验，续办准印
    expect(transferPaper('乙', T2, t.movePaper).ok).toBe(true)
    const verify = registerVerification('丙', T2, t.verifyT2, t.verifyT2)
    expect(verify.ok).toBe(true)
    const done = requestApproval('丙', T2, undefined, t.approveT2)
    expect(done.ok).toBe(true)

    // 同卷两位接手人均出现在已核准记录（按码点排序：丙在乙前）
    const approvals = listApprovals('丙')
    expect(approvals).toHaveLength(2)
    expect(approvals.map((item) => item.approver).sort()).toEqual(['丙', '乙'])
    expect(approvals.filter((item) => item.ticketId === T2)).toHaveLength(1)

    // 原票只记一次：任何人不得再办
    const dupBy丙 = requestApproval('丙', T2, undefined, t.approveT2)
    expect(dupBy丙.ok).toBe(false)
    expect(dupBy丙.ok || dupBy丙.message).toContain('只扎一次账')
    expect(requestApproval('乙', T1, undefined, t.approveT2).ok).toBe(false)
    const dupT1 = requestApproval('丙', T1, undefined, t.approveT2)
    expect(dupT1.ok).toBe(false)
    expect(dupT1.ok || dupT1.message).toContain('只扎一次账')
    expect(listApprovals('丙')).toHaveLength(2)

    // 乙办过的回执仍可回查
    expect(listHandoverReceipts('乙').map((item) => item.id)).toEqual(
      expect.arrayContaining(listHandoverReceipts('丙').map((item) => item.id)),
    )
    expect(listApprovals('乙').map((item) => item.id)).toEqual(listApprovals('丙').map((item) => item.id))
  })

  it('认可路径：丙申请时认可迟报签条，凭补入的点验回执当场准印', () => {
    handoverTo乙()
    approveT1By乙()
    handoverTo丙()
    lateReportT2By乙()
    const slip = listSlips('丙').find((item) => item.ticketId === T2)
    expect(slip?.disposition).toBe('在册')

    const done = requestApproval('丙', T2, slip?.id, t.lateReport)
    expect(done.ok).toBe(true)

    // 签条被认可补入；回执实物点验时间取签条签署时间，不用送达时间冒充
    const updated = listSlips('丙').find((item) => item.ticketId === T2)
    expect(updated?.disposition).toBe('已认可补入')
    const receipt = verificationReceiptFor(T2)
    expect(receipt?.basis).toBe('迟报签条认可补入')
    expect(receipt?.verifiedAt).toBe(t.lateSigned)
    expect(receipt?.verifiedAt).not.toBe(updated?.registeredAt)
    expect(receipt?.confirmedBy).toBe('丙')

    // 乙在两种办理中都无新准印资格，同票只扎一次账
    expect(requestApproval('乙', T2, undefined, t.lateReport).ok).toBe(false)
    expect(listApprovals('丙').filter((item) => item.ticketId === T2)).toHaveLength(1)
  })
})

describe('点验签条纪律', () => {
  it('迟报签条的实物点验时间须在工作单办理期间（交接生效前）', () => {
    handoverTo乙()
    handoverTo丙()
    // 晚于交接生效时间（乙的工作单 09:10 开立、10:10 转出）
    const late = registerVerification('乙', T2, '2026-12-02T10:15:00.000Z', t.lateReport)
    expect(late.ok).toBe(false)
    expect(late.ok || late.message).toContain('办理期间')
    // 早于工作单开立时间
    const early = registerVerification('乙', T2, '2026-12-02T09:05:00.000Z', t.lateReport)
    expect(early.ok).toBe(false)
    // 落在办理期间内可登记
    expect(registerVerification('乙', T2, t.lateSigned, t.lateReport).ok).toBe(true)
    // 同一签条不能重复登记
    expect(registerVerification('乙', T2, t.lateSigned, t.lateReport).ok).toBe(false)
  })

  it('迟报签条只登记在册，不直接产生点验回执', () => {
    handoverTo乙()
    handoverTo丙()
    lateReportT2By乙()
    expect(verificationReceiptFor(T2)).toBeUndefined()
    const slip = listSlips('丙').find((item) => item.ticketId === T2)
    expect(slip?.kind).toBe('迟报补登')
    expect(slip?.verifiedAt).toBe(t.lateSigned)
  })

  it('未领取纸样不能点验；纸样在他人手中须移交，不能强领', () => {
    // 甲→乙生效，但乙尚未领取纸样
    const reg = registerHandover('甲', SEED_VOLUME, '乙', t.handoverABReg)
    expect(reg.ok).toBe(true)
    expect(effectHandover('乙', reg.ok ? reg.order.id : '', t.handoverABEff).ok).toBe(true)
    // 未领取不能点验
    expect(registerVerification('乙', T1, t.verifyT1, t.verifyT1).ok).toBe(false)
    // 领取后才能点验；非当前接手人不能领取
    expect(claimPaper('乙', T1, t.claim).ok).toBe(true)
    expect(claimPaper('丙', T1, t.claim).ok).toBe(false)
    expect(registerVerification('乙', T1, t.verifyT1, t.verifyT1).ok).toBe(true)
    // 乙→丙生效后：纸样仍在乙手中，丙不能强取，须乙移交
    handoverTo丙()
    expect(transferPaper('丙', T1, t.movePaper).ok).toBe(false)
    expect(transferPaper('乙', T1, t.movePaper).ok).toBe(true)
    expect(transferPaper('乙', T1, t.movePaper).ok).toBe(false)
  })

  it('没有任何点验时，不能仅凭交接手续准印', () => {
    handoverTo乙()
    handoverTo丙()
    const result = requestApproval('丙', T2, undefined, t.lateReport)
    expect(result.ok).toBe(false)
    expect(result.ok || result.message).toContain('不能仅凭交接手续准印')
  })
})

describe('按身份的可见性与交付件', () => {
  function fullFlow(): void {
    handoverTo乙()
    approveT1By乙()
    expect(setGroupNote('乙', T1, '乙组附记：T1 已核').ok).toBe(true)
    expect(setGroupNote('乙', T2, '乙组附记：T2 纸样在手').ok).toBe(true)
    handoverTo丙()
    lateReportT2By乙()
    expect(requestApproval('丙', T2, undefined, t.lateReport).ok).toBe(false)
    expect(transferPaper('乙', T2, t.movePaper).ok).toBe(true)
    expect(registerVerification('丙', T2, t.verifyT2, t.verifyT2).ok).toBe(true)
    expect(requestApproval('丙', T2, undefined, t.approveT2).ok).toBe(true)
    expect(setGroupNote('丙', T2, '丙组附记：复验通过').ok).toBe(true)
  }

  it('各自只读受分配卷：乙丙不见其他卷，甲可见两卷', () => {
    fullFlow()
    expect(visibleVolumes('乙')).toEqual([SEED_VOLUME])
    expect(visibleVolumes('丙')).toEqual([SEED_VOLUME])
    expect(visibleVolumes('甲').sort()).toEqual([OTHER_VOLUME, SEED_VOLUME].sort())
    for (const identity of ['乙', '丙'] as const) {
      const tickets = listTickets(identity)
      expect(tickets.every((ticket) => ticket.volume === SEED_VOLUME)).toBe(true)
      expect(tickets.some((ticket) => ticket.id === T3)).toBe(false)
    }
  })

  it('组内附记按组隔离：只能读本组附记与共享摘要', () => {
    fullFlow()
    const 乙T2 = listTickets('乙').find((ticket) => ticket.id === T2)
    expect(乙T2?.myGroupNote).toBe('乙组附记：T2 纸样在手')
    const 丙T2 = listTickets('丙').find((ticket) => ticket.id === T2)
    expect(丙T2?.myGroupNote).toBe('丙组附记：复验通过')
    // 视图模型不携带任何其他组附记
    for (const identity of ['乙', '丙'] as const) {
      for (const ticket of listTickets(identity)) {
        expect(Object.keys(ticket)).not.toContain('notes')
        expect(JSON.stringify(ticket)).not.toContain('甲组附记')
      }
    }
    expect(JSON.stringify(listTickets('乙'))).not.toContain('丙组附记')
    expect(JSON.stringify(listTickets('丙'))).not.toContain('乙组附记')
    expect(丙T2?.sharedSummary).toBe('三角形中位线证明')
  })

  it('已核准记录与 CSV：同卷两位接手人均在册，不含其他卷与组内附记', () => {
    fullFlow()
    for (const identity of ['乙', '丙'] as const) {
      const approvals = listApprovals(identity)
      expect(approvals.map((item) => item.approver).sort()).toEqual(['丙', '乙'])
      const { content } = exportApprovalsCsv(identity)
      expect(content).toContain(SEED_VOLUME)
      expect(content).toContain('"乙"')
      expect(content).toContain('"丙"')
      expect(content).not.toContain(OTHER_VOLUME)
      expect(content).not.toContain('附记')
      // 每票各一行，只扎一次账
      expect(content.split('\n').filter((line) => line.includes(T1) || line.includes('一、1'))).toHaveLength(1)
      expect(content.split('\n').filter((line) => line.includes('一、2'))).toHaveLength(1)
    }
  })

  it('交付件只含本卷已准印票的正文与共享摘要', () => {
    fullFlow()
    const denied = deliverablePayload('乙', OTHER_VOLUME)
    expect(denied.ok).toBe(false)
    const payload = deliverablePayload('丙', SEED_VOLUME)
    expect(payload.ok).toBe(true)
    if (payload.ok) {
      expect(payload.items).toHaveLength(2)
      const text = JSON.stringify(payload.items)
      expect(text).toContain('三角形中位线证明')
      expect(text).not.toContain('附记')
      expect(text).not.toContain(OTHER_VOLUME)
    }
    // 未受分配的身份不能生成其他卷交付件
    expect(buildDeliverable('乙', OTHER_VOLUME).ok).toBe(false)
  })

  it('非当前接手人不能登记组内附记', () => {
    handoverTo乙()
    expect(setGroupNote('甲', T1, '越权').ok).toBe(false)
    handoverTo丙()
    expect(setGroupNote('乙', T1, '越权').ok).toBe(false)
    expect(setGroupNote('丙', T1, '丙组附记：可查').ok).toBe(true)
  })
})

describe('工作单查询', () => {
  it('交接生效后丙从自己的新工作单办理，乙的旧单转为已转出', () => {
    handoverTo乙()
    handoverTo丙()
    const 丙active = activeWorkOrder('丙', SEED_VOLUME)
    expect(丙active?.status).toBe('办理中')
    const 乙orders = listWorkOrders('乙')
    expect(乙orders.find((order) => order.volume === SEED_VOLUME)?.status).toBe('已转出')
    // 点验回执与签条按卷可见
    expect(listVerificationReceipts('乙')).toEqual(listVerificationReceipts('丙'))
  })
})
