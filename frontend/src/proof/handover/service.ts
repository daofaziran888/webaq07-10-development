import { proofHTML } from '@/proof/content'
import { loadState, saveState } from './store'
import {
  IDENTITIES,
  IDENTITY_GROUP,
  type ApprovalRecord,
  type HandoverOrder,
  type HandoverReceipt,
  type HandoverState,
  type Identity,
  type PhysicalTransfer,
  type ProofTicket,
  type Result,
  type VerificationReceipt,
  type VerificationSlip,
  type WorkOrder,
} from './types'

/**
 * 校样转交与准印办理的业务规则。
 *
 * 纪律要点：
 * 1. 准印权限按当前接手人核定：只有最新「有效校样交接回执」确认的接手人能办新准印。
 * 2. 准印必须凭点验回执：接手人本人现场点验，或接手人认可上一任迟报的点验签条。
 *    不能仅凭新接手的交接手续就准印，也不能沿用上一任的准印资格。
 * 3. 点验回执的实物点验时间取签条签署时间，绝不用签条送达（登记）时间冒充。
 * 4. 交接已生效、纸样尚未移交时，新接手人不能登记现场点验（不能把未见的纸样记作已点验）。
 * 5. 同一票只扎一次账：已准印的票任何人不得再办准印。
 * 6. 每个身份只能读受分配卷的校样与可共享摘要；其他组的组内附记、其他卷内容一律不可见。
 */

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function now(at?: string): string {
  return at ?? new Date().toISOString()
}

function time(value: string): number {
  return Date.parse(value)
}

function nextId(prefix: string, count: number): string {
  return `${prefix}-${String(count + 1).padStart(2, '0')}`
}

function fail(message: string): Result<never> {
  return { ok: false, message }
}

function findTicket(state: HandoverState, ticketId: string): ProofTicket | undefined {
  return state.tickets.find((ticket) => ticket.id === ticketId)
}

/** 本卷当前接手人：最新一张已生效转交单的接手人 */
export function currentReceiver(volume: string, state: HandoverState = loadState()): Identity | null {
  const effective = state.handovers
    .filter((order) => order.volume === volume && order.status === '已生效' && order.effectiveAt)
    .sort((a, b) => time(a.effectiveAt as string) - time(b.effectiveAt as string))
  const latest = effective[effective.length - 1]
  return latest ? latest.to : null
}

/** 身份在某卷的办理中工作单 */
export function activeWorkOrder(
  identity: Identity,
  volume: string,
  state: HandoverState = loadState(),
): WorkOrder | undefined {
  return state.workOrders.find(
    (order) => order.holder === identity && order.volume === volume && order.status === '办理中',
  )
}

/** 某票已成立的点验回执（一票至多一张） */
export function verificationReceiptFor(
  ticketId: string,
  state: HandoverState = loadState(),
): VerificationReceipt | undefined {
  return state.verificationReceipts.find((receipt) => receipt.ticketId === ticketId)
}

/** 某票在册待认可的签条 */
export function pendingSlipsFor(
  ticketId: string,
  state: HandoverState = loadState(),
): VerificationSlip[] {
  return state.slips.filter((slip) => slip.ticketId === ticketId && slip.disposition === '在册')
}

// ---------------------------------------------------------------------------
// 交接办理
// ---------------------------------------------------------------------------

/** 登记校样转交单：只有本卷当前接手人能交出 */
export function registerHandover(
  identity: Identity,
  volume: string,
  to: Identity,
  at?: string,
): Result<{ order: HandoverOrder }> {
  const state = loadState()
  if (!IDENTITIES.includes(to)) {
    return fail(`接手人须为本地演示身份（${IDENTITIES.join('、')}）`)
  }
  if (to === identity) {
    return fail('不能把校样转交给自己')
  }
  if (!state.tickets.some((ticket) => ticket.volume === volume)) {
    return fail(`没有登记卷号 ${volume} 的校样`)
  }
  const receiver = currentReceiver(volume, state)
  if (receiver !== identity) {
    return fail(`只有本卷当前接手人才能登记转交：该卷当前接手人为「${receiver ?? '无'}」`)
  }
  if (state.handovers.some((order) => order.volume === volume && order.status === '待生效')) {
    return fail('该卷已有待生效的转交单，待其生效后才能再登记')
  }
  const order: HandoverOrder = {
    id: nextId('JD', state.handovers.length),
    volume,
    from: identity,
    to,
    status: '待生效',
    registeredAt: now(at),
    effectiveAt: null,
  }
  state.handovers.push(order)
  saveState(state)
  return { ok: true, order }
}

/**
 * 确认转交生效：由接手人确认。
 * 生效后开出「有效校样交接回执」，旧工作单转出，为接手人开新工作单。
 */
export function effectHandover(
  identity: Identity,
  orderId: string,
  at?: string,
): Result<{ receipt: HandoverReceipt }> {
  const state = loadState()
  const order = state.handovers.find((item) => item.id === orderId)
  if (!order) {
    return fail(`没有找到转交单 ${orderId}`)
  }
  if (order.status !== '待生效') {
    return fail(`转交单 ${orderId} 当前状态为「${order.status}」，不能确认生效`)
  }
  if (order.to !== identity) {
    return fail(`转交单 ${orderId} 的接手人为「${order.to}」，须由接手人本人确认生效`)
  }
  const atNow = now(at)
  order.status = '已生效'
  order.effectiveAt = atNow
  const receipt: HandoverReceipt = {
    id: nextId('HZ', state.receipts.length),
    orderId: order.id,
    volume: order.volume,
    from: order.from,
    to: order.to,
    effectiveAt: atNow,
  }
  state.receipts.push(receipt)
  for (const workOrder of state.workOrders) {
    if (workOrder.volume === order.volume && workOrder.status === '办理中') {
      workOrder.status = '已转出'
      workOrder.closedAt = atNow
    }
  }
  state.workOrders.push({
    id: nextId('GZ', state.workOrders.length),
    volume: order.volume,
    holder: order.to,
    receiptId: receipt.id,
    openedAt: atNow,
    closedAt: null,
    status: '办理中',
  })
  saveState(state)
  return { ok: true, receipt }
}

// ---------------------------------------------------------------------------
// 纸样实物
// ---------------------------------------------------------------------------

/** 领取纸样：本卷当前接手人领取尚未被领取的纸样 */
export function claimPaper(identity: Identity, ticketId: string, at?: string): Result {
  const state = loadState()
  const ticket = findTicket(state, ticketId)
  if (!ticket) {
    return fail(`没有找到校样票 ${ticketId}`)
  }
  const receiver = currentReceiver(ticket.volume, state)
  if (receiver !== identity) {
    return fail(`只有本卷当前接手人才能领取纸样：该卷当前接手人为「${receiver ?? '无'}」`)
  }
  if (ticket.physicalHolder) {
    return fail(`该票纸样已由「${ticket.physicalHolder}」持有，须由其办理移交`)
  }
  ticket.physicalHolder = identity
  state.transfers.push({
    id: nextId('YJ', state.transfers.length),
    ticketId,
    volume: ticket.volume,
    from: '印务组',
    to: identity,
    kind: '领取',
    at: now(at),
  } satisfies PhysicalTransfer)
  saveState(state)
  return { ok: true }
}

/** 移交纸样：现持有人把纸样交给本卷当前接手人 */
export function transferPaper(identity: Identity, ticketId: string, at?: string): Result {
  const state = loadState()
  const ticket = findTicket(state, ticketId)
  if (!ticket) {
    return fail(`没有找到校样票 ${ticketId}`)
  }
  if (ticket.physicalHolder !== identity) {
    return fail(`该票纸样现由「${ticket.physicalHolder ?? '印务组（未领取）'}」持有，「${identity}」不能移交`)
  }
  const receiver = currentReceiver(ticket.volume, state)
  if (!receiver || receiver === identity) {
    return fail('纸样已在本卷当前接手人手中，无需移交')
  }
  ticket.physicalHolder = receiver
  state.transfers.push({
    id: nextId('YJ', state.transfers.length),
    ticketId,
    volume: ticket.volume,
    from: identity,
    to: receiver,
    kind: '移交',
    at: now(at),
  } satisfies PhysicalTransfer)
  saveState(state)
  return { ok: true }
}

// ---------------------------------------------------------------------------
// 点验
// ---------------------------------------------------------------------------

/**
 * 登记点验签条。
 *
 * - 当前接手人现场点验：须纸样在手（不能把未见的纸样记作已点验），
 *   登记后立即转为点验回执。
 * - 已转出的上一任迟报补登：签条的实物点验时间须在其工作单办理期间
 *   （交接生效前），只登记签条留待新接手人认可，不直接产生回执。
 */
export function registerVerification(
  identity: Identity,
  ticketId: string,
  verifiedAt: string,
  at?: string,
): Result<{ slip: VerificationSlip; receipt?: VerificationReceipt }> {
  const state = loadState()
  const ticket = findTicket(state, ticketId)
  if (!ticket) {
    return fail(`没有找到校样票 ${ticketId}`)
  }
  if (ticket.approved) {
    return fail('该票已准印，无需再登记点验')
  }
  if (verificationReceiptFor(ticketId, state)) {
    return fail('该票已有点验回执，不能重复登记点验')
  }
  if (!verifiedAt || Number.isNaN(time(verifiedAt))) {
    return fail('请填写签条上签署的实物点验时间')
  }
  const signedAt = new Date(time(verifiedAt)).toISOString()
  if (state.slips.some((slip) => slip.ticketId === ticketId && slip.verifier === identity)) {
    return fail(`「${identity}」已登记过该票的点验签条，不能重复登记`)
  }

  const receiver = currentReceiver(ticket.volume, state)
  const atNow = now(at)

  if (receiver === identity) {
    // 现场点验：纸样必须在手
    const workOrder = activeWorkOrder(identity, ticket.volume, state)
    if (!workOrder) {
      return fail('没有找到本卷办理中的工作单')
    }
    if (ticket.physicalHolder !== identity) {
      return fail('纸样尚未移交到手，不能把未见的纸样记作已点验')
    }
    const slip: VerificationSlip = {
      id: nextId('QT', state.slips.length),
      ticketId,
      volume: ticket.volume,
      verifier: identity,
      workOrderId: workOrder.id,
      verifiedAt: signedAt,
      registeredAt: atNow,
      kind: '现场点验',
      disposition: '已转回执',
    }
    const receipt: VerificationReceipt = {
      id: nextId('YH', state.verificationReceipts.length),
      ticketId,
      volume: ticket.volume,
      basis: '接手人现场点验',
      verifiedAt: signedAt,
      sourceSlipId: slip.id,
      confirmedBy: identity,
      confirmedAt: atNow,
    }
    state.slips.push(slip)
    state.verificationReceipts.push(receipt)
    saveState(state)
    return { ok: true, slip, receipt }
  }

  // 迟报补登：须持有该卷已转出的工作单，且签署时间在某一期办理期间（交接生效前）
  const candidates = state.workOrders.filter(
    (order) =>
      order.holder === identity && order.volume === ticket.volume && order.status === '已转出' && order.closedAt,
  )
  if (!candidates.length) {
    return fail(`「${identity}」不是该卷当前接手人，也没有已转出的工作单，不能登记点验`)
  }
  const workOrder = candidates.find(
    (order) =>
      time(signedAt) >= time(order.openedAt) && time(signedAt) <= time(order.closedAt as string),
  )
  if (!workOrder) {
    return fail('迟报签条的实物点验时间须在本工作单办理期间（交接生效前）')
  }
  const slip: VerificationSlip = {
    id: nextId('QT', state.slips.length),
    ticketId,
    volume: ticket.volume,
    verifier: identity,
    workOrderId: workOrder.id,
    verifiedAt: signedAt,
    registeredAt: atNow,
    kind: '迟报补登',
    disposition: '在册',
  }
  state.slips.push(slip)
  saveState(state)
  return { ok: true, slip }
}

// ---------------------------------------------------------------------------
// 准印
// ---------------------------------------------------------------------------

/**
 * 申请准印。
 *
 * - 只认当前接手人；上一任的旧准印资格不能沿用。
 * - 已准印的票任何人不得再办（同一票只扎一次账）。
 * - 须有点验回执：本人现场点验已转回执，或在申请时明确认可（acknowledgeSlipId）
 *   上一任迟报的签条并补入回执；不认可则签条仅留存作历史凭证，须收件复验后再办。
 */
export function requestApproval(
  identity: Identity,
  ticketId: string,
  acknowledgeSlipId?: string,
  at?: string,
): Result<{ approval: ApprovalRecord }> {
  const state = loadState()
  const ticket = findTicket(state, ticketId)
  if (!ticket) {
    return fail(`没有找到校样票 ${ticketId}`)
  }
  if (ticket.approved) {
    return fail('该票已准印，同一票只扎一次账，不能重复办理')
  }
  const receiver = currentReceiver(ticket.volume, state)
  if (receiver !== identity) {
    return fail(`准印权限按当前接手人核定：该卷当前接手人为「${receiver ?? '无'}」，「${identity}」不能办理新准印`)
  }
  const workOrder = activeWorkOrder(identity, ticket.volume, state)
  if (!workOrder) {
    return fail('没有找到本卷办理中的工作单')
  }
  const atNow = now(at)

  let receipt = verificationReceiptFor(ticketId, state)
  if (!receipt) {
    const pending = pendingSlipsFor(ticketId, state)
    if (acknowledgeSlipId) {
      const slip = pending.find((item) => item.id === acknowledgeSlipId)
      if (!slip) {
        return fail(`没有在册待认可的签条 ${acknowledgeSlipId}`)
      }
      // 认可补入：回执的实物点验时间取签条签署时间，不用送达时间冒充
      slip.disposition = '已认可补入'
      receipt = {
        id: nextId('YH', state.verificationReceipts.length),
        ticketId,
        volume: ticket.volume,
        basis: '迟报签条认可补入',
        verifiedAt: slip.verifiedAt,
        sourceSlipId: slip.id,
        confirmedBy: identity,
        confirmedAt: atNow,
      }
      state.verificationReceipts.push(receipt)
    } else {
      if (pending.length) {
        for (const slip of pending) {
          slip.disposition = '留存待复验'
        }
        saveState(state)
        return fail('该票有迟报的点验签条未获认可，仅留存作历史凭证；待实际收到纸样并重新点验后才可准印')
      }
      const kept = state.slips.some(
        (slip) => slip.ticketId === ticketId && slip.disposition === '留存待复验',
      )
      return fail(
        kept
          ? '迟报签条仅作历史凭证留存，待实际收到纸样并重新点验后才可准印'
          : '该票未登记现场点验，不能仅凭交接手续准印',
      )
    }
  }

  const approval: ApprovalRecord = {
    id: nextId('ZY', state.approvals.length),
    ticketId,
    volume: ticket.volume,
    number: ticket.number,
    approver: identity,
    workOrderId: workOrder.id,
    verificationReceiptId: receipt.id,
    approvedAt: atNow,
  }
  state.approvals.push(approval)
  ticket.approved = true
  saveState(state)
  return { ok: true, approval }
}

// ---------------------------------------------------------------------------
// 组内附记
// ---------------------------------------------------------------------------

/** 登记本组附记：只有本卷当前接手人能写，且只对本组可见 */
export function setGroupNote(identity: Identity, ticketId: string, note: string): Result {
  const state = loadState()
  const ticket = findTicket(state, ticketId)
  if (!ticket) {
    return fail(`没有找到校样票 ${ticketId}`)
  }
  const receiver = currentReceiver(ticket.volume, state)
  if (receiver !== identity) {
    return fail(`只有本卷当前接手人才能登记组内附记：该卷当前接手人为「${receiver ?? '无'}」`)
  }
  const text = note.trim()
  if (!text) {
    return fail('请填写组内附记内容')
  }
  ticket.notes[IDENTITY_GROUP[identity]] = text
  saveState(state)
  return { ok: true }
}

// ---------------------------------------------------------------------------
// 按身份的可见性查询（只能读受分配校样和可共享摘要）
// ---------------------------------------------------------------------------

/** 身份可见的卷：现在或曾经持有该卷工作单（受分配过），或有待本人确认的转入 */
export function visibleVolumes(identity: Identity, state: HandoverState = loadState()): string[] {
  const assigned = state.workOrders
    .filter((order) => order.holder === identity)
    .map((order) => order.volume)
  const incoming = state.handovers
    .filter((order) => order.to === identity && order.status === '待生效')
    .map((order) => order.volume)
  return [...new Set([...assigned, ...incoming])]
}

export interface TicketView {
  id: string
  volume: string
  number: string
  body: string
  sharedSummary: string
  /** 本组附记（其他组的附记不下发） */
  myGroupNote: string
  physicalHolder: string | null
  approved: boolean
  hasVerificationReceipt: boolean
  pendingSlipCount: number
}

function toTicketView(identity: Identity, ticket: ProofTicket, state: HandoverState): TicketView {
  return {
    id: ticket.id,
    volume: ticket.volume,
    number: ticket.number,
    body: ticket.body,
    sharedSummary: ticket.sharedSummary,
    myGroupNote: ticket.notes[IDENTITY_GROUP[identity]] ?? '',
    physicalHolder: ticket.physicalHolder,
    approved: ticket.approved,
    hasVerificationReceipt: Boolean(verificationReceiptFor(ticket.id, state)),
    pendingSlipCount: pendingSlipsFor(ticket.id, state).length,
  }
}

/** 受分配卷的校样票（含共享摘要与本组附记，不含其他组附记、不含其他卷） */
export function listTickets(identity: Identity, state: HandoverState = loadState()): TicketView[] {
  const volumes = new Set(visibleVolumes(identity, state))
  return state.tickets
    .filter((ticket) => volumes.has(ticket.volume))
    .map((ticket) => toTicketView(identity, ticket, state))
}

/** 身份名下的工作单（办理中与已转出） */
export function listWorkOrders(identity: Identity, state: HandoverState = loadState()): WorkOrder[] {
  return state.workOrders.filter((order) => order.holder === identity)
}

/** 可见卷的转交单 */
export function listHandovers(identity: Identity, state: HandoverState = loadState()): HandoverOrder[] {
  const volumes = new Set(visibleVolumes(identity, state))
  return state.handovers.filter((order) => volumes.has(order.volume))
}

/** 可见卷的有效校样交接回执（确认接手归属的记录） */
export function listHandoverReceipts(
  identity: Identity,
  state: HandoverState = loadState(),
): HandoverReceipt[] {
  const volumes = new Set(visibleVolumes(identity, state))
  return state.receipts.filter((receipt) => volumes.has(receipt.volume))
}

/** 可见卷的点验签条 */
export function listSlips(identity: Identity, state: HandoverState = loadState()): VerificationSlip[] {
  const volumes = new Set(visibleVolumes(identity, state))
  return state.slips.filter((slip) => volumes.has(slip.volume))
}

/** 可见卷的点验回执 */
export function listVerificationReceipts(
  identity: Identity,
  state: HandoverState = loadState(),
): VerificationReceipt[] {
  const volumes = new Set(visibleVolumes(identity, state))
  return state.verificationReceipts.filter((receipt) => volumes.has(receipt.volume))
}

/** 可见卷的已核准记录（同卷历任接手人办妥的准印都在册，可回查） */
export function listApprovals(identity: Identity, state: HandoverState = loadState()): ApprovalRecord[] {
  const volumes = new Set(visibleVolumes(identity, state))
  return state.approvals.filter((approval) => volumes.has(approval.volume))
}

// ---------------------------------------------------------------------------
// 交付件：已核准记录 CSV 与考生校样
// ---------------------------------------------------------------------------

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

/** 导出已核准记录 CSV：只含可见卷，不含组内附记 */
export function exportApprovalsCsv(
  identity: Identity,
  state: HandoverState = loadState(),
): { filename: string; content: string } {
  const header = ['记录号', '卷号', '题号', '经办人', '工作单', '点验回执', '点验依据', '实物点验时间', '准印时间']
  const lines = [header.map(csvCell).join(',')]
  for (const approval of listApprovals(identity, state)) {
    const receipt = state.verificationReceipts.find((item) => item.id === approval.verificationReceiptId)
    lines.push(
      [
        approval.id,
        approval.volume,
        approval.number,
        approval.approver,
        approval.workOrderId,
        approval.verificationReceiptId,
        receipt?.basis ?? '',
        receipt?.verifiedAt ?? '',
        approval.approvedAt,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return { filename: `已核准记录-${identity}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

/** 交付件内容载荷：只含本卷已准印票的题号、正文与共享摘要（DOM 无关，便于核对） */
export function deliverablePayload(
  identity: Identity,
  volume: string,
  state: HandoverState = loadState(),
): Result<{ items: { number: string; body: string; sharedSummary: string }[] }> {
  if (!visibleVolumes(identity, state).includes(volume)) {
    return fail(`「${identity}」未受分配卷 ${volume}，不能生成该卷交付件`)
  }
  const approved = state.tickets.filter((ticket) => ticket.volume === volume && ticket.approved)
  if (!approved.length) {
    return fail(`卷 ${volume} 暂无已准印校样，不能生成交付件`)
  }
  return {
    ok: true,
    items: approved.map((ticket) => ({
      number: ticket.number,
      body: ticket.body,
      sharedSummary: ticket.sharedSummary,
    })),
  }
}

/** 生成卷交付件（考生校样）：只含已准印票的正文与共享摘要，不含任何组内附记 */
export function buildDeliverable(
  identity: Identity,
  volume: string,
  state: HandoverState = loadState(),
): Result<{ filename: string; content: string }> {
  const payload = deliverablePayload(identity, volume, state)
  if (!payload.ok) {
    return payload
  }
  const doc = document.implementation.createHTMLDocument(`考生校样 ${volume}`)
  const heading = doc.createElement('h1')
  heading.textContent = `考生校样 ${volume}`
  doc.body.append(heading)
  for (const item of payload.items) {
    const section = doc.createElement('section')
    const number = doc.createElement('h2')
    number.textContent = `第 ${item.number} 题`
    const body = doc.createElement('div')
    body.innerHTML = proofHTML(item.body)
    const summary = doc.createElement('p')
    summary.textContent = `共享摘要：${item.sharedSummary}`
    section.append(number, body, summary)
    doc.body.append(section)
  }
  doc.documentElement.lang = 'zh-CN'
  return {
    ok: true,
    filename: `校样交付-${volume}.html`,
    content: `<!doctype html>\n${doc.documentElement.outerHTML}`,
  }
}
