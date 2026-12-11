/**
 * 校样转交与准印办理 —— 验收脚本（虚构学校「里仁中学」，同一卷 LRZX-2026-YM1）。
 *
 * 流程：甲→乙交接生效；乙办妥一票准印，另一票纸样未点验即转交丙；
 * 乙从旧工作单迟报交接生效前已签的点验签条；丙从新工作单申请准印
 * （当次不认可签条 → 仅留存待复验）；乙移交纸样后丙现场复验并续办准印。
 * 最后分别以乙、丙身份核对页面 DOM、已核准记录 CSV 与交付件：
 * 各自可读获准校样与共享摘要，另一组附记及其他卷内容均不可见。
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const PORT = 5199
const BASE = `http://127.0.0.1:${PORT}`
const VOLUME = 'LRZX-2026-YM1'
const OTHER_VOLUME = 'LRZX-2026-YM2'
const T1 = 'P-YM1-01'
const T2 = 'P-YM1-02'

let failures = 0
function check(name, condition, extra = '') {
  if (condition) {
    console.log(`  PASS ${name}`)
  } else {
    failures += 1
    console.error(`  FAIL ${name}${extra ? ` —— ${extra}` : ''}`)
  }
}

async function waitServer(url, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // 尚未就绪
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`开发服务器未就绪：${url}`)
}

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: new URL('..', import.meta.url).pathname,
  stdio: 'ignore',
})
server.unref()

async function main() {
  await waitServer(`${BASE}/proof-handover`)
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] })
  const context = await browser.newContext({ acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => {
    failures += 1
    console.error(`  FAIL 页面脚本错误 —— ${error.message}`)
  })
  // 清空本地持久化，确保从示例数据开始验收
  await page.addInitScript(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('exam-proof-desk:')) localStorage.removeItem(key)
    }
  })
  await page.goto(`${BASE}/proof-handover`)

  const message = page.getByTestId('action-message')
  const content = () => page.content()
  async function switchTo(identity) {
    await page.getByTestId(`identity-${identity}`).click()
  }
  async function downloadAfter(action) {
    const [download] = await Promise.all([page.waitForEvent('download'), action()])
    return readFileSync(await download.path(), 'utf-8')
  }

  console.log('一、甲→乙交接生效，确认接手归属')
  await page.getByTestId('handover-volume').selectOption(VOLUME)
  await page.getByTestId('handover-to').selectOption('乙')
  await page.getByTestId('handover-submit').click()
  check('甲登记转交单', (await message.textContent()).includes('JD-03 已登记'))
  await switchTo('乙')
  await page.getByTestId('effect-JD-03').click()
  check('乙确认生效，开立有效校样交接回执', (await message.textContent()).includes('有效校样交接回执 HZ-03'))
  check('乙的新工作单办理中', await page.getByTestId('workorder-GZ-03').textContent().then((t) => t.includes('办理中')))
  check('交接回执在册（甲→乙）', await page.getByTestId('hreceipt-HZ-03').isVisible())

  console.log('二、乙领纸样并办妥第一票准印')
  await page.getByTestId(`claim-${T1}`).click()
  await page.getByTestId(`claim-${T2}`).click()
  await page.getByTestId(`verify-${T1}`).click()
  await page.getByTestId('verify-submit').click()
  check('乙现场点验 T1 并立回执', (await message.textContent()).includes('点验回执 YH-01'))
  await page.getByTestId(`approve-${T1}`).click()
  check('乙办妥 T1 准印', (await message.textContent()).includes(`${T1} 已准印`))
  check('已核准记录经办人为乙', (await page.getByTestId('approval-ZY-01').textContent()).includes('乙'))
  await page.getByTestId(`note-${T1}`).click()
  await page.getByTestId('note-input').fill('乙组附记：T1 已核')
  await page.getByTestId('note-submit').click()
  await page.getByTestId(`note-${T2}`).click()
  await page.getByTestId('note-input').fill('乙组附记：T2 纸样在手')
  await page.getByTestId('note-submit').click()

  console.log('三、第二票纸样未点验，乙→丙转交生效')
  await page.getByTestId('handover-volume').selectOption(VOLUME)
  await page.getByTestId('handover-to').selectOption('丙')
  await page.getByTestId('handover-submit').click()
  await switchTo('丙')
  await page.getByTestId('effect-JD-04').click()
  check('丙确认生效，开立回执 HZ-04', (await message.textContent()).includes('有效校样交接回执 HZ-04'))
  check('丙的新工作单办理中', (await page.getByTestId('workorder-GZ-04').textContent()).includes('办理中'))
  check('T2 纸样仍由乙持有（未移交）', (await page.getByTestId(`ticket-${T2}`).textContent()).includes('乙'))

  console.log('四、乙从旧工作单迟报交接生效前已签的点验')
  await switchTo('乙')
  check('乙的旧工作单已转出', (await page.getByTestId('workorder-GZ-03').textContent()).includes('已转出'))
  check('乙对 T2 无申请准印入口', !(await page.getByTestId(`approve-${T2}`).isVisible().catch(() => false)))
  await page.getByTestId(`late-verify-${T2}`).click()
  await page.getByTestId('late-verify-submit').click()
  check('迟报签条登记在册', (await message.textContent()).includes('迟报签条 QT-02'))
  const slipRow = await page.getByTestId('slip-QT-02').textContent()
  check('签条类型为迟报补登且在册', slipRow.includes('迟报补登') && slipRow.includes('在册'))
  const slipVerifiedAt = (await page.getByTestId('slip-verifiedAt-QT-02').textContent()).trim()
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('exam-proof-desk:proof-handover-v1')))
  const lateSlip = state.slips.find((item) => item.ticketId === T2 && item.kind === '迟报补登')
  const bcEffective = state.receipts.find((item) => item.id === 'HZ-04').effectiveAt
  check('签条实物点验时间签于交接生效前', Date.parse(lateSlip.verifiedAt) <= Date.parse(bcEffective))
  check('签条登记（送达）时间晚于交接生效时间（确属迟报）', Date.parse(lateSlip.registeredAt) >= Date.parse(bcEffective))

  console.log('五、丙未见纸样不能点验；不认可签条则当次不准印')
  await switchTo('丙')
  await page.getByTestId(`verify-${T2}`).click()
  await page.getByTestId('verify-submit').click()
  check('丙不能把未见的纸样记作已点验', (await message.textContent()).includes('不能把未见的纸样记作已点验'))
  await page.getByTestId('verify-cancel').click()
  await page.getByTestId(`approve-${T2}`).click()
  check('申请准印弹出在册签条', await page.getByTestId('approve-modal').isVisible())
  check('弹窗出示签条实物点验时间', (await page.getByTestId('approve-slip-QT-02').textContent()).includes(slipVerifiedAt))
  await page.getByTestId('approve-decline').click()
  check('当次未承认签条，不准印仅留存', (await message.textContent()).includes('仅留存作历史凭证'))
  check('签条处置为留存待复验', (await page.getByTestId('slip-QT-02').textContent()).includes('留存待复验'))
  check('T2 仍未准印', (await page.getByTestId(`ticket-${T2}`).textContent()).includes('待办'))
  check('已核准记录仍只有 T1 一票', !(await page.getByTestId('approval-ZY-02').isVisible().catch(() => false)))

  console.log('六、乙移交纸样，丙现场复验后从自己的工作单续办准印')
  await switchTo('乙')
  await page.getByTestId(`handover-paper-${T2}`).click()
  check('乙移交 T2 纸样', (await message.textContent()).includes('移交'))
  await switchTo('丙')
  check('T2 纸样持有人为丙', (await page.getByTestId(`ticket-${T2}`).textContent()).includes('丙'))
  await page.getByTestId(`verify-${T2}`).click()
  await page.getByTestId('verify-submit').click()
  check('丙现场点验 T2 并立回执', (await message.textContent()).includes('点验回执 YH-02'))
  await page.getByTestId(`approve-${T2}`).click()
  check('丙续办 T2 准印成功', (await message.textContent()).includes(`${T2} 已准印`))
  await page.getByTestId(`note-${T2}`).click()
  await page.getByTestId('note-input').fill('丙组附记：复验通过')
  await page.getByTestId('note-submit').click()

  console.log('七、已核准记录：同卷两位接手人均在册，原票只记一次')
  const approvals = await page.getByTestId('approval-table').textContent()
  check('乙办妥的 T1 在册', approvals.includes('ZY-01') && approvals.includes('一、1'))
  check('丙办妥的 T2 在册', approvals.includes('ZY-02') && approvals.includes('一、2'))
  check('同一票只扎一次账（T1/T2 各一行）',
    (approvals.match(/一、1/g) || []).length === 1 && (approvals.match(/一、2/g) || []).length === 1)
  check('已准印的票不再出现申请准印入口',
    !(await page.getByTestId(`approve-${T1}`).isVisible().catch(() => false))
      && !(await page.getByTestId(`approve-${T2}`).isVisible().catch(() => false)))
  await switchTo('乙')
  check('乙可回查自己办过的回执', await page.getByTestId('approval-ZY-01').isVisible())
  check('乙可回查交接回执 HZ-03/HZ-04',
    (await page.getByTestId('hreceipt-HZ-03').isVisible()) && (await page.getByTestId('hreceipt-HZ-04').isVisible()))

  console.log('八、CSV：两位接手人均在册，不含其他卷与组内附记')
  for (const identity of ['丙', '乙']) {
    await switchTo(identity)
    const csv = await downloadAfter(() => page.getByTestId('export-approvals').click())
    check(`${identity} 导出的 CSV 含两票记录`, csv.includes('ZY-01') && csv.includes('ZY-02'))
    check(`${identity} 的 CSV 两位接手人均在册`, csv.includes('"乙"') && csv.includes('"丙"'))
    check(`${identity} 的 CSV 不含其他卷`, !csv.includes(OTHER_VOLUME))
    check(`${identity} 的 CSV 不含组内附记`, !csv.includes('附记'))
    check(`${identity} 的 CSV 原票只记一次`,
      csv.split('\n').filter((line) => line.includes('一、1')).length === 1
        && csv.split('\n').filter((line) => line.includes('一、2')).length === 1)
  }

  console.log('九、交付件：只含获准校样与共享摘要')
  for (const identity of ['乙', '丙']) {
    await switchTo(identity)
    const options = await page.getByTestId('deliverable-volume').locator('option').allTextContents()
    check(`${identity} 的交付卷号只列受分配卷`, options.includes(VOLUME) && !options.join('').includes(OTHER_VOLUME))
    await page.getByTestId('deliverable-volume').selectOption(VOLUME)
    const html = await downloadAfter(() => page.getByTestId('download-deliverable').click())
    check(`${identity} 的交付件含获准校样正文`, html.includes('已知函数') && html.includes('中位线'))
    check(`${identity} 的交付件含共享摘要`, html.includes('二次函数单调区间') && html.includes('三角形中位线证明'))
    check(`${identity} 的交付件不含任何组内附记`, !html.includes('附记'))
    check(`${identity} 的交付件不含其他卷内容`, !html.includes(OTHER_VOLUME) && !html.includes('其他卷内容标记'))
  }

  console.log('十、页面 DOM：各自可读受分配校样，另一组附记及其他卷不可见')
  await switchTo('乙')
  let dom = await content()
  check('乙可读本组附记', dom.includes('乙组附记：T1 已核'))
  check('乙不可见丙组附记', !dom.includes('丙组附记'))
  check('乙不可见甲组附记', !dom.includes('甲组附记'))
  check('乙不可见其他卷内容', !dom.includes(OTHER_VOLUME) && !dom.includes('其他卷内容标记') && !dom.includes('阅读理解语篇'))
  check('乙可读共享摘要', dom.includes('三角形中位线证明'))
  await switchTo('丙')
  dom = await content()
  check('丙可读本组附记', dom.includes('丙组附记：复验通过'))
  check('丙不可见乙组附记', !dom.includes('乙组附记'))
  check('丙不可见甲组附记', !dom.includes('甲组附记'))
  check('丙不可见其他卷内容', !dom.includes(OTHER_VOLUME) && !dom.includes('其他卷内容标记') && !dom.includes('阅读理解语篇'))
  check('丙可读共享摘要', dom.includes('二次函数单调区间'))

  await browser.close()
  console.log(failures === 0 ? '\n验收通过：全部检查 PASS' : `\n验收未通过：${failures} 项 FAIL`)
  process.exitCode = failures === 0 ? 0 : 1
}

try {
  await main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  server.kill()
}
