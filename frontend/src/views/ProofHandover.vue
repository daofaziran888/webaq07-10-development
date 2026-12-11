<template>
  <section class="page" data-testid="proof-handover-page">
    <header class="page-head">
      <div>
        <h2>校样转交与准印办理</h2>
        <p class="page-desc">
          转交生效后按当前接手人核定准印权限；已领纸样的点验与先前办妥的准印均有据可查。
        </p>
      </div>
      <div class="page-actions identity-bar">
        <span>本地演示身份：</span>
        <button
          v-for="item in identities"
          :key="item"
          type="button"
          class="btn"
          :class="{ primary: identity === item }"
          :data-testid="`identity-${item}`"
          @click="switchIdentity(item)"
        >
          {{ item }}
        </button>
        <span class="identity-group" data-testid="current-identity">
          当前：{{ identity }}（{{ groupOf(identity) }}）
        </span>
      </div>
    </header>

    <p
      v-if="message"
      class="action-message"
      :class="{ ok: messageOk, fail: !messageOk }"
      data-testid="action-message"
      role="status"
    >
      {{ message }}
    </p>

    <!-- 交接办理 -->
    <section class="panel" data-testid="section-handover">
      <h3>交接办理</h3>
      <form class="filter-bar" data-testid="register-handover-form" @submit.prevent="submitHandover">
        <label class="filter-item">转交卷号
          <select v-model="handoverDraft.volume" data-testid="handover-volume" required>
            <option disabled value="">选择本身份办理中的卷</option>
            <option v-for="volume in activeVolumes" :key="volume" :value="volume">{{ volume }}</option>
          </select>
        </label>
        <label class="filter-item">接手人
          <select v-model="handoverDraft.to" data-testid="handover-to" required>
            <option disabled value="">选择接手人</option>
            <option v-for="item in otherIdentities" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <button class="btn primary" type="submit" data-testid="handover-submit">登记转交单</button>
      </form>
      <div class="table-scroll">
        <table class="data-table" data-testid="handover-table">
          <thead>
            <tr><th>转交单</th><th>卷号</th><th>交出人</th><th>接手人</th><th>状态</th><th>登记时间</th><th>生效时间</th><th>办理</th></tr>
          </thead>
          <tbody>
            <tr v-for="order in handovers" :key="order.id" :data-testid="`handover-order-${order.id}`">
              <td>{{ order.id }}</td><td>{{ order.volume }}</td><td>{{ order.from }}</td><td>{{ order.to }}</td>
              <td>{{ order.status }}</td><td>{{ fmt(order.registeredAt) }}</td>
              <td>{{ order.effectiveAt ? fmt(order.effectiveAt) : '—' }}</td>
              <td>
                <button
                  v-if="order.status === '待生效' && order.to === identity"
                  type="button" class="link" :data-testid="`effect-${order.id}`"
                  @click="confirmEffect(order.id)"
                >确认生效</button>
                <span v-else>—</span>
              </td>
            </tr>
            <tr v-if="!handovers.length"><td colspan="8" class="empty-state">暂无转交单</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 我的工作单 -->
    <section class="panel" data-testid="section-workorders">
      <h3>我的工作单</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="workorder-table">
          <thead>
            <tr><th>工作单</th><th>卷号</th><th>来源交接回执</th><th>状态</th><th>开立时间</th><th>转出时间</th></tr>
          </thead>
          <tbody>
            <tr v-for="order in workOrders" :key="order.id" :data-testid="`workorder-${order.id}`">
              <td>{{ order.id }}</td><td>{{ order.volume }}</td><td>{{ order.receiptId }}</td>
              <td>{{ order.status }}</td><td>{{ fmt(order.openedAt) }}</td>
              <td>{{ order.closedAt ? fmt(order.closedAt) : '—' }}</td>
            </tr>
            <tr v-if="!workOrders.length"><td colspan="6" class="empty-state">暂无工作单</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 受分配校样票 -->
    <section class="panel" data-testid="section-tickets">
      <h3>受分配校样票</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="ticket-table">
          <thead>
            <tr>
              <th>票号</th><th>卷号</th><th>题号</th><th>校样预览</th><th>共享摘要</th>
              <th>本组附记</th><th>纸样持有人</th><th>点验</th><th>状态</th><th>办理</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ticket in tickets" :key="ticket.id" :data-testid="`ticket-${ticket.id}`">
              <td>{{ ticket.id }}</td><td>{{ ticket.volume }}</td><td>{{ ticket.number }}</td>
              <td><div aria-label="校样预览" v-html="proofHTML(ticket.body)" /></td>
              <td>{{ ticket.sharedSummary }}</td>
              <td :data-testid="`note-cell-${ticket.id}`">{{ ticket.myGroupNote || '—' }}</td>
              <td>{{ ticket.physicalHolder ?? '未领取' }}</td>
              <td>{{ verificationLabel(ticket) }}</td>
              <td>{{ ticket.approved ? '已准印' : '待办' }}</td>
              <td class="row-actions">
                <button
                  v-if="canClaim(ticket)" type="button" class="link"
                  :data-testid="`claim-${ticket.id}`" @click="doClaim(ticket.id)"
                >领取纸样</button>
                <button
                  v-if="canHandoverPaper(ticket)" type="button" class="link"
                  :data-testid="`handover-paper-${ticket.id}`" @click="doHandoverPaper(ticket.id)"
                >移交纸样</button>
                <button
                  v-if="canVerify(ticket)" type="button" class="link"
                  :data-testid="`verify-${ticket.id}`" @click="openVerify(ticket)"
                >登记点验</button>
                <button
                  v-if="canLateVerify(ticket)" type="button" class="link"
                  :data-testid="`late-verify-${ticket.id}`" @click="openLateVerify(ticket)"
                >迟报点验</button>
                <button
                  v-if="canApprove(ticket)" type="button" class="link"
                  :data-testid="`approve-${ticket.id}`" @click="doApprove(ticket)"
                >申请准印</button>
                <button
                  v-if="canNote(ticket)" type="button" class="link"
                  :data-testid="`note-${ticket.id}`" @click="openNote(ticket)"
                >登记本组附记</button>
              </td>
            </tr>
            <tr v-if="!tickets.length"><td colspan="10" class="empty-state">暂无受分配校样</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 点验签条 -->
    <section class="panel" data-testid="section-slips">
      <h3>点验签条</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="slip-table">
          <thead>
            <tr><th>签条号</th><th>卷号</th><th>题号</th><th>点验人</th><th>类型</th><th>实物点验时间</th><th>登记时间</th><th>处置</th></tr>
          </thead>
          <tbody>
            <tr v-for="slip in slips" :key="slip.id" :data-testid="`slip-${slip.id}`">
              <td>{{ slip.id }}</td><td>{{ slip.volume }}</td><td>{{ numberOf(slip.ticketId) }}</td>
              <td>{{ slip.verifier }}</td><td>{{ slip.kind }}</td>
              <td :data-testid="`slip-verifiedAt-${slip.id}`">{{ fmt(slip.verifiedAt) }}</td>
              <td>{{ fmt(slip.registeredAt) }}</td><td>{{ slip.disposition }}</td>
            </tr>
            <tr v-if="!slips.length"><td colspan="8" class="empty-state">暂无点验签条</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 点验回执 -->
    <section class="panel" data-testid="section-vreceipts">
      <h3>点验回执</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="vreceipt-table">
          <thead>
            <tr><th>回执号</th><th>卷号</th><th>题号</th><th>点验依据</th><th>实物点验时间</th><th>确认人</th><th>确认时间</th><th>来源签条</th></tr>
          </thead>
          <tbody>
            <tr v-for="receipt in verificationReceipts" :key="receipt.id" :data-testid="`vreceipt-${receipt.id}`">
              <td>{{ receipt.id }}</td><td>{{ receipt.volume }}</td><td>{{ numberOf(receipt.ticketId) }}</td>
              <td>{{ receipt.basis }}</td>
              <td :data-testid="`vreceipt-verifiedAt-${receipt.id}`">{{ fmt(receipt.verifiedAt) }}</td>
              <td>{{ receipt.confirmedBy }}</td><td>{{ fmt(receipt.confirmedAt) }}</td><td>{{ receipt.sourceSlipId }}</td>
            </tr>
            <tr v-if="!verificationReceipts.length"><td colspan="8" class="empty-state">暂无点验回执</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 已核准记录 -->
    <section class="panel" data-testid="section-approvals">
      <header class="panel-head">
        <h3>已核准记录</h3>
        <button type="button" class="btn" data-testid="export-approvals" @click="doExportCsv">
          导出已核准记录 CSV
        </button>
      </header>
      <div class="table-scroll">
        <table class="data-table" data-testid="approval-table">
          <thead>
            <tr><th>记录号</th><th>卷号</th><th>题号</th><th>经办人</th><th>工作单</th><th>点验回执</th><th>准印时间</th></tr>
          </thead>
          <tbody>
            <tr v-for="approval in approvals" :key="approval.id" :data-testid="`approval-${approval.id}`">
              <td>{{ approval.id }}</td><td>{{ approval.volume }}</td><td>{{ approval.number }}</td>
              <td>{{ approval.approver }}</td><td>{{ approval.workOrderId }}</td>
              <td>{{ approval.verificationReceiptId }}</td><td>{{ fmt(approval.approvedAt) }}</td>
            </tr>
            <tr v-if="!approvals.length"><td colspan="7" class="empty-state">暂无已核准记录</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 有效校样交接回执 -->
    <section class="panel" data-testid="section-receipts">
      <h3>有效校样交接回执</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="handover-receipt-table">
          <thead>
            <tr><th>回执号</th><th>转交单</th><th>卷号</th><th>交出人</th><th>接手人</th><th>生效时间</th></tr>
          </thead>
          <tbody>
            <tr v-for="receipt in handoverReceipts" :key="receipt.id" :data-testid="`hreceipt-${receipt.id}`">
              <td>{{ receipt.id }}</td><td>{{ receipt.orderId }}</td><td>{{ receipt.volume }}</td>
              <td>{{ receipt.from }}</td><td>{{ receipt.to }}</td><td>{{ fmt(receipt.effectiveAt) }}</td>
            </tr>
            <tr v-if="!handoverReceipts.length"><td colspan="6" class="empty-state">暂无交接回执</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 交付件 -->
    <section class="panel" data-testid="section-deliverable">
      <h3>交付件</h3>
      <form class="filter-bar" @submit.prevent="doDownloadDeliverable">
        <label class="filter-item">交付卷号
          <select v-model="deliverableVolume" data-testid="deliverable-volume" required>
            <option disabled value="">选择受分配卷</option>
            <option v-for="volume in volumes" :key="volume" :value="volume">{{ volume }}</option>
          </select>
        </label>
        <button class="btn" type="submit" data-testid="download-deliverable">下载考生校样</button>
      </form>
    </section>

    <!-- 登记点验（现场） -->
    <div v-if="verifyModal" class="modal-backdrop" data-testid="verify-modal">
      <form class="modal" @submit.prevent="submitVerify">
        <h3>登记现场点验 — {{ verifyTarget?.id }}</h3>
        <p>纸样在手方可登记；登记后立即转为点验回执。</p>
        <label class="create-field">
          <span>实物点验时间</span>
          <input v-model="verifyTime" type="datetime-local" step="0.001" data-testid="verify-time" required />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="verify-cancel" @click="verifyModal = false">取消</button>
          <button class="btn primary" type="submit" data-testid="verify-submit">确认登记</button>
        </div>
      </form>
    </div>

    <!-- 迟报点验（已转出工作单） -->
    <div v-if="lateVerifyModal" class="modal-backdrop" data-testid="late-verify-modal">
      <form class="modal" @submit.prevent="submitLateVerify">
        <h3>迟报点验签条 — {{ lateVerifyTarget?.id }}</h3>
        <p>补登交接生效前已签署的实物点验；签条仅留待接手人认可，不直接产生回执。</p>
        <label class="create-field">
          <span>实物点验时间（须在工作单办理期间）</span>
          <input v-model="lateVerifyTime" type="datetime-local" step="0.001" data-testid="late-verify-time" required />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="late-verify-cancel" @click="lateVerifyModal = false">取消</button>
          <button class="btn primary" type="submit" data-testid="late-verify-submit">确认迟报</button>
        </div>
      </form>
    </div>

    <!-- 申请准印遇在册签条 -->
    <div v-if="approveModal" class="modal-backdrop" data-testid="approve-modal">
      <div class="modal">
        <h3>该票有在册的点验签条 — {{ approveTarget?.id }}</h3>
        <p>认可签条即承认上一任转交前的现场点验，凭补入的点验回执当场准印；不认可则签条仅留存作历史凭证，待实际收到纸样并重新点验后才可准印。</p>
        <table class="data-table">
          <thead><tr><th>签条号</th><th>点验人</th><th>实物点验时间</th><th>登记时间</th><th>办理</th></tr></thead>
          <tbody>
            <tr v-for="slip in approveSlips" :key="slip.id" :data-testid="`approve-slip-${slip.id}`">
              <td>{{ slip.id }}</td><td>{{ slip.verifier }}</td>
              <td>{{ fmt(slip.verifiedAt) }}</td><td>{{ fmt(slip.registeredAt) }}</td>
              <td>
                <button
                  type="button" class="link" :data-testid="`approve-ack-${slip.id}`"
                  @click="submitApproveAck(slip.id)"
                >认可该签条并准印</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="approve-decline" @click="submitApproveDecline">
            仅留存签条，待收件复验
          </button>
        </div>
      </div>
    </div>

    <!-- 登记本组附记 -->
    <div v-if="noteModal" class="modal-backdrop" data-testid="note-modal">
      <form class="modal" @submit.prevent="submitNote">
        <h3>登记本组附记 — {{ noteTarget?.id }}</h3>
        <p>附记只对本组（{{ groupOf(identity) }}）可见，其他组与其他卷不可见。</p>
        <label class="create-field">
          <span>附记内容</span>
          <input v-model="noteText" data-testid="note-input" required />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="note-cancel" @click="noteModal = false">取消</button>
          <button class="btn primary" type="submit" data-testid="note-submit">确认登记</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import { proofHTML } from '@/proof/content'
import {
  buildDeliverable,
  claimPaper,
  currentReceiver,
  effectHandover,
  exportApprovalsCsv,
  listApprovals,
  listHandoverReceipts,
  listHandovers,
  listSlips,
  listTickets,
  listVerificationReceipts,
  listWorkOrders,
  pendingSlipsFor,
  registerHandover,
  registerVerification,
  requestApproval,
  setGroupNote,
  transferPaper,
  visibleVolumes,
  type TicketView,
} from '@/proof/handover/service'
import { IDENTITIES, IDENTITY_GROUP, type Identity, type VerificationSlip } from '@/proof/handover/types'

const IDENTITY_KEY = 'exam-proof-desk:demo-identity'

const identities = IDENTITIES
const identity = ref<Identity>((localStorage.getItem(IDENTITY_KEY) as Identity) || '甲')

const tickets = ref<TicketView[]>([])
const workOrders = ref<ReturnType<typeof listWorkOrders>>([])
const handovers = ref<ReturnType<typeof listHandovers>>([])
const handoverReceipts = ref<ReturnType<typeof listHandoverReceipts>>([])
const slips = ref<ReturnType<typeof listSlips>>([])
const verificationReceipts = ref<ReturnType<typeof listVerificationReceipts>>([])
const approvals = ref<ReturnType<typeof listApprovals>>([])
const volumes = ref<string[]>([])

const message = ref('')
const messageOk = ref(true)

const handoverDraft = ref({ volume: '', to: '' as '' | Identity })
const deliverableVolume = ref('')

const verifyModal = ref(false)
const verifyTarget = ref<TicketView | null>(null)
const verifyTime = ref('')

const lateVerifyModal = ref(false)
const lateVerifyTarget = ref<TicketView | null>(null)
const lateVerifyTime = ref('')

const approveModal = ref(false)
const approveTarget = ref<TicketView | null>(null)
const approveSlips = ref<VerificationSlip[]>([])

const noteModal = ref(false)
const noteTarget = ref<TicketView | null>(null)
const noteText = ref('')

const otherIdentities = computed(() => identities.filter((item) => item !== identity.value))
const activeVolumes = computed(() =>
  workOrders.value.filter((order) => order.status === '办理中').map((order) => order.volume),
)

function groupOf(item: Identity): string {
  return IDENTITY_GROUP[item]
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false })
}

function toLocalInput(iso: string): string {
  const date = new Date(iso)
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

function fromLocalInput(value: string): string {
  return new Date(value).toISOString()
}

function numberOf(ticketId: string): string {
  return tickets.value.find((ticket) => ticket.id === ticketId)?.number ?? ticketId
}

function verificationLabel(ticket: TicketView): string {
  if (ticket.hasVerificationReceipt) return '已立回执'
  if (ticket.pendingSlipCount) return `${ticket.pendingSlipCount} 张签条待认可`
  return '未点验'
}

function isReceiver(ticket: TicketView): boolean {
  return currentReceiver(ticket.volume) === identity.value
}

function canClaim(ticket: TicketView): boolean {
  return isReceiver(ticket) && !ticket.physicalHolder
}

function canHandoverPaper(ticket: TicketView): boolean {
  return ticket.physicalHolder === identity.value && !isReceiver(ticket)
}

function canVerify(ticket: TicketView): boolean {
  return isReceiver(ticket) && !ticket.approved && !ticket.hasVerificationReceipt
}

function canLateVerify(ticket: TicketView): boolean {
  if (isReceiver(ticket) || ticket.approved || ticket.hasVerificationReceipt) return false
  return workOrders.value.some(
    (order) => order.volume === ticket.volume && order.status === '已转出',
  )
}

function canApprove(ticket: TicketView): boolean {
  return isReceiver(ticket) && !ticket.approved
}

function canNote(ticket: TicketView): boolean {
  return isReceiver(ticket)
}

function show(result: { ok: boolean; message?: string }, okText: string): void {
  messageOk.value = result.ok
  message.value = result.ok ? okText : (result.message ?? '办理失败')
  refresh()
}

function refresh(): void {
  tickets.value = listTickets(identity.value)
  workOrders.value = listWorkOrders(identity.value)
  handovers.value = listHandovers(identity.value)
  handoverReceipts.value = listHandoverReceipts(identity.value)
  slips.value = listSlips(identity.value)
  verificationReceipts.value = listVerificationReceipts(identity.value)
  approvals.value = listApprovals(identity.value)
  volumes.value = visibleVolumes(identity.value)
}

function switchIdentity(item: Identity): void {
  identity.value = item
  localStorage.setItem(IDENTITY_KEY, item)
  message.value = ''
  refresh()
}

function submitHandover(): void {
  if (!handoverDraft.value.volume || !handoverDraft.value.to) return
  const result = registerHandover(identity.value, handoverDraft.value.volume, handoverDraft.value.to)
  show(result, result.ok ? `转交单 ${result.order.id} 已登记，待接手人确认生效` : '')
  if (result.ok) handoverDraft.value = { volume: '', to: '' }
}

function confirmEffect(orderId: string): void {
  const result = effectHandover(identity.value, orderId)
  show(result, result.ok ? `转交已生效，有效校样交接回执 ${result.receipt.id} 已开立` : '')
}

function doClaim(ticketId: string): void {
  show(claimPaper(identity.value, ticketId), `已领取 ${ticketId} 纸样`)
}

function doHandoverPaper(ticketId: string): void {
  show(transferPaper(identity.value, ticketId), `已把 ${ticketId} 纸样移交本卷当前接手人`)
}

function openVerify(ticket: TicketView): void {
  verifyTarget.value = ticket
  verifyTime.value = toLocalInput(new Date().toISOString())
  verifyModal.value = true
}

function submitVerify(): void {
  if (!verifyTarget.value) return
  const result = registerVerification(identity.value, verifyTarget.value.id, fromLocalInput(verifyTime.value))
  show(result, result.ok ? `现场点验已登记，点验回执 ${result.receipt?.id ?? ''} 已开立` : '')
  if (result.ok) verifyModal.value = false
}

function openLateVerify(ticket: TicketView): void {
  const order = workOrders.value.find(
    (item) => item.volume === ticket.volume && item.status === '已转出',
  )
  if (!order?.closedAt) return
  lateVerifyTarget.value = ticket
  // 默认签署时间取转出前一分钟，并夹在工作单办理期间（交接生效前）之内
  const opened = Date.parse(order.openedAt)
  const closed = Date.parse(order.closedAt)
  const signed = Math.min(Math.max(closed - 60_000, opened), closed)
  lateVerifyTime.value = toLocalInput(new Date(signed).toISOString())
  lateVerifyModal.value = true
}

function submitLateVerify(): void {
  if (!lateVerifyTarget.value) return
  const result = registerVerification(
    identity.value,
    lateVerifyTarget.value.id,
    fromLocalInput(lateVerifyTime.value),
  )
  show(result, result.ok ? `迟报签条 ${result.slip.id} 已登记，留待接手人认可` : '')
  if (result.ok) lateVerifyModal.value = false
}

function doApprove(ticket: TicketView): void {
  const pending = pendingSlipsFor(ticket.id)
  if (!ticket.hasVerificationReceipt && pending.length) {
    approveTarget.value = ticket
    approveSlips.value = pending
    approveModal.value = true
    return
  }
  show(requestApproval(identity.value, ticket.id), `${ticket.id} 已准印`)
}

function submitApproveAck(slipId: string): void {
  if (!approveTarget.value) return
  const result = requestApproval(identity.value, approveTarget.value.id, slipId)
  show(result, result.ok ? `已认可签条 ${slipId} 并补入点验回执，${approveTarget.value.id} 已准印` : '')
  if (result.ok) approveModal.value = false
}

function submitApproveDecline(): void {
  if (!approveTarget.value) return
  const result = requestApproval(identity.value, approveTarget.value.id)
  show(result, '已准印')
  approveModal.value = false
}

function openNote(ticket: TicketView): void {
  noteTarget.value = ticket
  noteText.value = ticket.myGroupNote
  noteModal.value = true
}

function submitNote(): void {
  if (!noteTarget.value) return
  const result = setGroupNote(identity.value, noteTarget.value.id, noteText.value)
  show(result, '本组附记已登记')
  if (result.ok) noteModal.value = false
}

function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

function doExportCsv(): void {
  const { filename, content } = exportApprovalsCsv(identity.value)
  download(filename, content, 'text/csv;charset=utf-8')
  messageOk.value = true
  message.value = `已导出 ${filename}`
}

function doDownloadDeliverable(): void {
  if (!deliverableVolume.value) return
  const result = buildDeliverable(identity.value, deliverableVolume.value)
  if (result.ok) {
    download(result.filename, result.content, 'text/html;charset=utf-8')
  }
  show(result, result.ok ? `已下载 ${result.filename}` : '')
}

refresh()
</script>
