import type { HandoverState } from './types'

/**
 * 验收用虚构学校「里仁中学」的示例数据。
 *
 * - LRZX-2026-YM1：验收用同一卷校样，初始由印务组交接给甲（已生效）。
 * - LRZX-2026-YM2：另一卷，只分给甲，用来核对「其他卷内容不可见」。
 * 首次打开或重置时播种，之后的办理结果持久化在浏览器里。
 */
export const SEED_VOLUME = 'LRZX-2026-YM1'
export const OTHER_VOLUME = 'LRZX-2026-YM2'

export function seedState(): HandoverState {
  return {
    tickets: [
      {
        id: 'P-YM1-01',
        volume: SEED_VOLUME,
        number: '一、1',
        body: '<p>里仁中学一模：已知函数 f(x)=x²-2x，求其单调递增区间。</p>',
        sharedSummary: '二次函数单调区间',
        notes: { 甲组: '甲组附记：题干系数待复核' },
        physicalHolder: null,
        approved: false,
      },
      {
        id: 'P-YM1-02',
        volume: SEED_VOLUME,
        number: '一、2',
        body: '<p>里仁中学一模：求证三角形的中位线平行于第三边且等于第三边的一半。</p>',
        sharedSummary: '三角形中位线证明',
        notes: {},
        physicalHolder: null,
        approved: false,
      },
      {
        id: 'P-YM2-01',
        volume: OTHER_VOLUME,
        number: '二、1',
        body: '<p>里仁中学二模：阅读理解语篇（其他卷内容标记-YM2）。</p>',
        sharedSummary: '阅读理解语篇',
        notes: { 甲组: '甲组附记：其他卷内容标记-YM2' },
        physicalHolder: null,
        approved: false,
      },
    ],
    handovers: [
      {
        id: 'JD-01',
        volume: SEED_VOLUME,
        from: '印务组',
        to: '甲',
        status: '已生效',
        registeredAt: '2026-12-01T09:00:00.000Z',
        effectiveAt: '2026-12-01T09:05:00.000Z',
      },
      {
        id: 'JD-02',
        volume: OTHER_VOLUME,
        from: '印务组',
        to: '甲',
        status: '已生效',
        registeredAt: '2026-12-01T09:00:00.000Z',
        effectiveAt: '2026-12-01T09:05:00.000Z',
      },
    ],
    receipts: [
      {
        id: 'HZ-01',
        orderId: 'JD-01',
        volume: SEED_VOLUME,
        from: '印务组',
        to: '甲',
        effectiveAt: '2026-12-01T09:05:00.000Z',
      },
      {
        id: 'HZ-02',
        orderId: 'JD-02',
        volume: OTHER_VOLUME,
        from: '印务组',
        to: '甲',
        effectiveAt: '2026-12-01T09:05:00.000Z',
      },
    ],
    workOrders: [
      {
        id: 'GZ-01',
        volume: SEED_VOLUME,
        holder: '甲',
        receiptId: 'HZ-01',
        openedAt: '2026-12-01T09:05:00.000Z',
        closedAt: null,
        status: '办理中',
      },
      {
        id: 'GZ-02',
        volume: OTHER_VOLUME,
        holder: '甲',
        receiptId: 'HZ-02',
        openedAt: '2026-12-01T09:05:00.000Z',
        closedAt: null,
        status: '办理中',
      },
    ],
    slips: [],
    verificationReceipts: [],
    approvals: [],
    transfers: [],
  }
}
