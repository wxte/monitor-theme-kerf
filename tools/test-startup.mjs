// node tools/build.mjs && node --test tools/test-startup.mjs
// Local fixtures only. No real origin, WebSocket, profile or account is used.
import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const dist = new URL('../dist/', import.meta.url)
const origin = 'https://kerf-launch.test'
const me = '/api/me'
const theme = '/api/themes/kerf/config'
const nodes = '/api/nodes'
const name = 'Fixture-Delta'
const settings = {
  layout: 'list', hero_title: 'Fixture list', show_terminal: false, show_map: false, show_latency: false
}
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server']
})
after(() => browser.close())

function gate() {
  const { promise, resolve } = Promise.withResolvers()
  return { wait: promise, release: resolve }
}

async function open(t, { held = [], isPublic = true, offline = false, authed = false, path: start = '/', layout, config = {}, node = {}, historyData, failOnce, standalone = false, freeze = false } = {}) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block'
  })
  page.setDefaultTimeout(4000)
  if (standalone) await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  if (freeze) {
    const startTime = Date.now()
    await page.clock.install({ time: startTime })
    await page.clock.pauseAt(startTime + 1000)
  }
  const gates = new Map(held.map(p => [p, gate()]))
  const f = {
    page, offline, name, sockets: 0, requests: [], errors: [], failOnce,
    hold(path) { gates.set(path, gate()) },
    release(path) { gates.get(path)?.release(); gates.delete(path) },
    async waitForSockets(n) {
      for (let i = 0; f.sockets < n && i < 80; i++) await page.waitForTimeout(20)
      assert.equal(f.sockets, n)
    },
    count(path) { return f.requests.filter(p => p === path).length }
  }
  t.after(async () => {
    for (const g of gates.values()) g.release()
    await page.context().close()
    assert.deepEqual(f.errors, [], 'frontend errors')
  })
  page.on('pageerror', e => f.errors.push(e.message))
  // Deliberately send no live frames: HTTP must be sufficient for first paint.
  await page.routeWebSocket(/.*/, ws => {
    f.sockets++
    f.socket = ws
    if (f.offline) return ws.close()
    ws.onMessage(() => {})
  })
  await page.route('**/*', async route => {
    const { origin: host, pathname: path } = new URL(route.request().url())
    if (host !== origin) return route.abort()
    f.requests.push(path)
    if (path.endsWith('.css')) await gates.get('stylesheet')?.wait
    if (path.startsWith('/api/')) {
      await gates.get(path)?.wait
      if (f.offline) return route.abort('internetdisconnected')
      if (f.failOnce === path) {
        f.failOnce = null
        return route.fulfill({ status: 503, body: 'Unavailable' })
      }
      if (path === nodes && f.expired) return route.fulfill({ status: 401, body: 'Sign in' })
      if (path === me) return route.fulfill({ json: { site_name: 'Fixture site', public_page: isPublic, authed, history_days: 30 } })
      if (path === theme) return route.fulfill({ json: { ...settings, ...(layout && { layout, show_latency: true }), ...config } })
      if (path === nodes) return route.fulfill({ json: { nodes: [{ id: 'delta', name: f.name, online: !!layout, ...node }] } })
      if (path === '/api/nodes/delta/metrics') {
        if (historyData) return route.fulfill({ json: historyData })
        const ts = Math.floor(Date.now() / 1000)
        return route.fulfill({ json: { metrics: [], probes: { 1: '电信' }, loss: { 1: 0 },
          ping: [30, 32].map((latency, i) => ({ task_id: 1, latency, ts: ts - 60 * (1 - i) })) } })
      }
      return route.fulfill({ status: 404, body: 'Not mocked' })
    }
    if (path === '/admin/' || path === '/admin') {
      return route.fulfill({ contentType: 'text/html', body: '<p id="mock-admin">Login required</p>' })
    }
    if (path === '/' || path === '/node/delta') return route.fulfill({ path: fileURLToPath(new URL('index.html', dist)) })
    if (/^\/(?:assets\/(?:[\w.-]+\/)*[\w.-]+|favicon\.svg|apple-touch-icon\.png)$/.test(path)) {
      return route.fulfill({ path: fileURLToPath(new URL(path.slice(1), dist)) })
    }
    return route.fulfill({ status: 404, body: 'Not mocked' })
  })
  // Persist a boolean across the local mock login redirect so a brief flash
  // before navigation cannot count as a successful private-page check.
  await page.addInitScript(marker => {
    const observer = new MutationObserver(() => {
      if (document.body?.textContent.includes(marker)) sessionStorage.setItem('fixture-node-rendered', 'yes')
    })
    observer.observe(document, { subtree: true, childList: true, characterData: true })
  }, name)
  await page.goto(origin + start, { waitUntil: 'commit' })
  if (!held.includes('stylesheet')) await page.locator('#main').waitFor({ state: 'attached' })
  return f
}

const row = (page, label = name) => page.locator('#nodes .rows .row').filter({ hasText: label })
const wasRendered = page => page.evaluate(() => sessionStorage.getItem('fixture-node-rendered') === 'yes')
const visible = (page, shown) => page.evaluate(show => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: !show })
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: show ? 'visible' : 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
}, shown)
const lifecycle = (page, type) => page.evaluate(event => window.dispatchEvent(
  event.startsWith('page') ? new PageTransitionEvent(event, { persisted: true }) : new Event(event)
), type)
async function live(f, label) {
  f.socket.send(JSON.stringify({ nodes: [{ id: 'delta', name: label, online: false }] }))
  await row(f.page, label).waitFor()
  await f.page.locator('.kerf-sync[data-mode="live"]').waitFor()
}

test('cold launch can paint while the stylesheet is still downloading', async t => {
  const f = await open(t, { held: ['stylesheet'] })
  await f.page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0)
  assert.ok(await f.page.locator('.loading').isVisible())
  f.release('stylesheet')
  await row(f.page).waitFor()
  for (const type of ['.js', '.css']) {
    assert.equal(f.requests.filter(path => path.endsWith(type)).length, 1)
  }
  for (const api of [me, theme, nodes]) assert.equal(f.count(api), 1, api)
})

test('slow identity and theme: main contains a visible loading state', async t => {
  const f = await open(t, { held: [me, theme] })
  const { page } = f
  await page.waitForTimeout(350)
  assert.ok(f.count(me) && f.count(theme), 'both requests reached the mock')
  const main = page.locator('#main')
  assert.ok(await main.isVisible(), 'main has no visible content while identity and theme are pending')
  assert.ok((await main.innerText()).trim().length || await main.locator('.skel:visible,[role=status]:visible').count())
  f.release(me)
  f.release(theme)
  await row(page).waitFor()
})

for (const standalone of [false, true]) {
  test(`${standalone ? 'home screen' : 'browser tab'} handles a 90ms theme delay`, async t => {
    const f = await open(t, { held: [theme], layout: 'rings', standalone, freeze: true })
    await f.waitForSockets(1)
    await f.page.clock.fastForward(90)
    const initial = await f.page.evaluate(() => document.querySelector('#node-results')?.dataset.layout || null)
    assert.equal(initial, standalone ? 'list' : null)
    f.release(theme)
    await f.page.locator('#node-results[data-layout="rings"]').waitFor({ state: 'attached' })
    await f.page.clock.resume()
  })
}

test('public nodes render before a slow theme, then adopt its list layout and title', async t => {
  const f = await open(t, { held: [theme] })
  const { page } = f
  const early = page.locator('#nodes .card, #nodes .row').filter({ hasText: name })
  await early.first().waitFor({ timeout: 1800 })
  assert.ok(f.count(theme), 'theme request was held')
  await page.waitForTimeout(300)
  f.release(theme)
  await row(page).waitFor()
  await page.locator('#overview h1').filter({ hasText: settings.hero_title }).waitFor()
  assert.equal(await page.locator('#nodes .card').count(), 0)
  assert.equal(await row(page).count(), 1)
})

test('slow node data: public overview renders first and fills in when HTTP completes', async t => {
  const f = await open(t, { held: [nodes] })
  const { page } = f
  await page.locator('#overview h1').filter({ hasText: settings.hero_title }).waitFor({ timeout: 1800 })
  await page.locator('#nodes h2').waitFor()
  assert.ok(f.count(nodes))
  assert.equal(await wasRendered(page), false)
  f.release(nodes)
  await row(page).waitFor()
})

test('private guest: even an early node response must never appear before or after redirect', async t => {
  const f = await open(t, { held: [me], isPublic: false })
  const { page } = f
  await page.waitForTimeout(550)
  assert.equal(await wasRendered(page), false)
  f.release(me)
  await page.locator('#mock-admin, #main .closing').first().waitFor()
  assert.equal(await wasRendered(page), false)
})

test('offline launch offers a retry that recovers when the network returns', async t => {
  const f = await open(t, { offline: true })
  const { page } = f
  const retry = page.locator('button:visible, a:visible').filter({ hasText: /重试|重新加载|刷新|重新连接|重连|再试/ }).first()
  await retry.waitFor({ timeout: 8500 })
  f.offline = false
  await retry.click()
  await row(page).waitFor()
})

for (const api of [me, theme, nodes]) {
  test(`a transient failure of ${api} recovers automatically without reloading`, async t => {
    const f = await open(t, { failOnce: api })
    await row(f.page).waitFor({ timeout: 3000 })
    await f.page.locator('#overview h1').filter({ hasText: settings.hero_title }).waitFor()
    assert.equal(f.count(api), 2)
    assert.equal(f.count('/'), 1)
  })
}

test('a suspended private launch drops its early snapshot and checks permission again', async t => {
  const f = await open(t, { held: [me], isPublic: false, authed: true })
  const { page } = f
  await page.locator('#main .loading').waitFor()
  await visible(page, false)
  f.release(me)
  f.name = 'After interruption'
  await visible(page, true)
  await row(page, f.name).waitFor()
  assert.equal(f.count(me), 2)
  assert.equal(await wasRendered(page), false)
})

test('visibility, network and page restoration together trigger one refresh and reconnect', async t => {
  const f = await open(t)
  const { page } = f
  await row(page).waitFor()
  await row(page).scrollIntoViewIfNeeded()
  const reads = f.count(nodes)
  const sockets = f.sockets
  await visible(page, false)
  f.name = 'Fixture-Echo'
  f.hold(nodes)
  await visible(page, true)
  await lifecycle(page, 'online')
  await lifecycle(page, 'pageshow')
  await page.waitForTimeout(250)
  assert.ok(await row(page).isVisible(), 'the old list disappeared before the new response')
  f.release(nodes)
  await row(page, f.name).waitFor()
  assert.equal(f.count(nodes), reads + 1)
  assert.equal(f.sockets, sockets + 1)
})

test('browser tab accepts a new live frame while the resume snapshot is still pending', async t => {
  const f = await open(t)
  await row(f.page).waitFor()
  await live(f, 'Before tab switch')
  await visible(f.page, false)
  f.hold(nodes)
  await visible(f.page, true)
  await lifecycle(f.page, 'online')
  await f.waitForSockets(2)
  await live(f, 'Fresh on return')
  f.release(nodes)
  await f.page.waitForTimeout(150)
  assert.ok(await row(f.page, 'Fresh on return').isVisible())
  assert.equal(f.count(nodes), 2)
})

test('brief home screen switch keeps a healthy stream and ignores frames until the new snapshot', async t => {
  const f = await open(t, { isPublic: false, authed: true, standalone: true })
  const { page } = f
  await row(page).waitFor()
  await live(f, 'Before switch')
  const socket = f.socket
  const reads = f.count(nodes)
  await visible(page, false)
  f.hold(nodes)
  f.name = 'Current'
  await visible(page, true)
  await lifecycle(page, 'online')
  socket.send(JSON.stringify({ nodes: [{ id: 'delta', name: 'Stale', online: false }] }))
  await page.waitForTimeout(150)
  assert.ok(await row(page, 'Before switch').isVisible())
  f.release(nodes)
  await row(page, f.name).waitFor()
  assert.equal(f.socket, socket)
  assert.equal(f.count(nodes), reads + 1)
  await live(f, 'New live')
})

test('network coming online after a failed foreground refresh wakes the page immediately', async t => {
  const f = await open(t)
  await row(f.page).waitFor()
  await visible(f.page, false)
  f.failOnce = nodes
  f.name = 'Reconnected'
  await visible(f.page, true)
  await f.page.locator('.kerf-sync[data-mode="retry"]').waitFor()
  await lifecycle(f.page, 'online')
  await row(f.page, f.name).waitFor()
  assert.equal(f.sockets, 3)
  assert.equal(f.count(nodes), 3)
})

test('pagehide and persisted pageshow recover even without a visibility event', async t => {
  const f = await open(t)
  await row(f.page).waitFor()
  await live(f, 'Live before freeze')
  const sockets = f.sockets
  await lifecycle(f.page, 'pagehide')
  f.name = 'Restored'
  await lifecycle(f.page, 'pageshow')
  await row(f.page, f.name).waitFor()
  assert.equal(f.sockets, sockets + 1)
})

test('a slow resume snapshot has its full timeout before replacing a retained stream', async t => {
  const f = await open(t, { standalone: true })
  await row(f.page).waitFor()
  await live(f, 'Before slow network')
  await visible(f.page, false)
  f.hold(nodes)
  f.name = 'Slow response'
  await visible(f.page, true)
  await f.page.waitForTimeout(3700)
  f.release(nodes)
  await row(f.page, f.name).waitFor()
  assert.equal(f.count(nodes), 2)
  assert.equal(f.sockets, 1)
  await live(f, 'Live again')
})

test('a long suspension replaces an apparently open connection when timers were frozen', async t => {
  const f = await open(t, { standalone: true })
  await row(f.page).waitFor()
  await live(f, 'Live before long switch')
  await visible(f.page, false)
  await f.page.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 120_000
  })
  f.name = 'Refreshed'
  await visible(f.page, true)
  await row(f.page, f.name).waitFor()
  assert.equal(f.sockets, 2)
})

test('session expiry during a brief app switch removes private data and stops refresh', async t => {
  const f = await open(t, { isPublic: false, authed: true, standalone: true })
  await row(f.page).waitFor()
  await live(f, 'Private')
  await visible(f.page, false)
  f.expired = true
  await visible(f.page, true)
  await f.page.locator('#main .closing').waitFor()
  const reads = f.count(nodes)
  await lifecycle(f.page, 'online')
  await lifecycle(f.page, 'pageshow')
  assert.equal(await row(f.page, 'Private').count(), 0)
  assert.equal(f.count(nodes), reads)
  assert.equal(f.sockets, 1)
})

test('manual refresh keeps the previous snapshot visible and finishes on a fresh push', async t => {
  const f = await open(t)
  const refresh = f.page.getByRole('button', { name: '刷新节点数据' })
  await row(f.page).waitFor()
  f.hold(nodes)
  const reads = f.count(nodes)
  await refresh.tap()
  await f.page.locator('.kerf-sync button[aria-busy=true]:disabled').waitFor()
  assert.ok(await row(f.page).isVisible())
  assert.equal(f.count(nodes), reads + 1)
  f.socket.send(JSON.stringify({ nodes: [{ id: 'delta', name: 'Updated', online: false }] }))
  await row(f.page, 'Updated').waitFor()
  assert.equal(await refresh.getAttribute('aria-busy'), 'false')
  assert.ok(await refresh.isEnabled())
  f.release(nodes)
  // Finish the previous tap's animation before testing the next tap.
  await refresh.locator('svg').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await f.page.emulateMedia({ reducedMotion: 'reduce' })
  await refresh.tap()
  await row(f.page).waitFor()
  assert.equal(await refresh.locator('svg').evaluate(el => el.getAnimations().length), 0)
})

test('signed-in visitor can load the private dashboard', async t => {
  const { page } = await open(t, { isPublic: false, authed: true })
  await row(page).waitFor()
  assert.equal(new URL(page.url()).pathname, '/')
})

test('a slow snapshot cannot roll back a newer live frame', async t => {
  const f = await open(t, { held: [nodes] })
  await f.page.locator('#nodes h2').waitFor()
  assert.ok(f.socket && f.count(nodes))
  f.socket.send(JSON.stringify({ nodes: [{ id:'delta', name:'Live sample', online:true }] }))
  await row(f.page, 'Live sample').waitFor()
  f.release(nodes)
  await f.page.waitForTimeout(250)
  assert.ok(await row(f.page, 'Live sample').isVisible())
  assert.equal(await row(f.page).count(), 0)
})

test('direct visit waits for the node and detects removal or return', async t => {
  const f = await open(t, { path: '/node/delta', held: [nodes] })
  const title = f.page.locator('.node-hero h1')
  await title.waitFor()
  assert.equal(f.count('/api/nodes/delta/metrics'), 0)
  f.release(nodes)
  await title.filter({ hasText: name }).waitFor()
  f.socket.send(JSON.stringify({ nodes: [] }))
  await title.filter({ hasText: '找不到这个节点' }).waitFor()
  f.socket.send(JSON.stringify({ nodes: [{ id: 'delta', name, online: false }] }))
  await title.filter({ hasText: name }).waitFor()
})

for (const layout of ['list', 'cards', 'rings', 'table', 'map']) {
  test(layout + ' taps open the correct tab even after returning from another tab', async t => {
    const { page } = await open(t, { layout })
    const cards = layout === 'cards' || layout === 'rings'
    const node = page.locator(cards ? '#nodes .card' : '#nodes .row').filter({ hasText: name }).first()
    await page.locator('#node-results[data-layout="' + layout + '"]').waitFor()
    if (layout === 'table') {
      assert.equal(await page.locator('.table-head > :last-child').innerText(), '延迟')
      assert.equal(await node.locator(':scope > .lanes:last-child').count(), 1)
    }
    await node.scrollIntoViewIfNeeded()
    const table = page.locator('.nodes-table')
    let left
    if (layout === 'table') {
      left = await table.evaluate(el => { el.scrollLeft = el.scrollWidth; return el.scrollLeft })
      assert.ok(left > 0)
      await page.locator('.nodes-table.scrolled').waitFor()
    }
    await node.locator(cards ? '.lat-row' : '.lane').first().tap()
    await page.locator('button[data-k=ping][aria-pressed=true]').waitFor()
    await page.goBack()
    if (layout === 'table') {
      await node.waitFor()
      assert.equal(await table.evaluate(el => el.scrollLeft), left)
      const gap = await node.evaluate(el => el.lastChild.getBoundingClientRect().left - el.firstChild.getBoundingClientRect().right)
      assert.ok(Math.abs(gap) <= 1)
    }
    await node.locator('.node-name').tap()
    await page.locator('button[data-k=metrics][aria-pressed=true]').waitFor()
  })
}

test('all five layouts distinguish IPv6, timeouts and fractional packet loss', async t => {
  const ts = Math.floor(Date.now() / 1000)
  const historyData = {
    probes: { 1: '联通', 2: '联通V6', 3: '教育网' },
    loss: { 1: 0.03, 2: 0.8, 3: 2.5 },
    ping: [
      { task_id: 1, ts: ts - 60, latency: 78 }, { task_id: 1, ts, latency: null },
      { task_id: 2, ts, latency: 120 }, { task_id: 3, ts, latency: 1000 }
    ]
  }
  const { page } = await open(t, { layout: 'list', historyData })
  for (const mode of ['list', 'cards', 'rings', 'table', 'map']) {
    if (mode !== 'list') {
      await page.locator('#view-toggle').tap()
      await page.locator('[data-view=' + mode + ']').tap()
    }
    const cards = mode === 'cards' || mode === 'rings'
    const probes = page.locator('#node-results[data-layout=' + mode + '] ' + (cards ? '.lat-row' : '.lane'))
    await probes.nth(2).waitFor()
    assert.deepEqual(await probes.locator(cards ? '.nm' : '.k').allTextContents(), ['联通', '联通V6', '教育网'])
    assert.deepEqual((await probes.locator(cards ? '.loss' : 'i:not(.halo)').allTextContents()).map(s => s.replace(/^·/, '')),
      ['<0.1%', '0.8%', '2.5%'])
    assert.equal(await probes.first().locator(cards ? '.ms' : 'b').textContent(), '超时')
    assert.equal(await probes.locator('.spark-w').count(), 3)
    await page.evaluate(() => document.fonts.ready)
    for (const width of [360, 375, 393, 412, 430]) {
      await page.setViewportSize({ width, height: 844 })
      const clipped = await probes.locator(cards ? '.nm,.ms,.loss' : '.k,.v').evaluateAll(els =>
        els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent))
      assert.deepEqual(clipped, [], mode + ' ' + width + 'px')
    }
  }
})

test('browser forward opens the detail at the top without inheriting list scroll', async t => {
  const f = await open(t, { layout: 'rings' })
  const card = f.page.locator('#node-results article.card').filter({ hasText: name })
  const { page } = f
  await card.waitFor()
  f.socket.send(JSON.stringify({ nodes: [
    ...Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: 'Test-' + i, online: false })),
    { id: 'delta', name, online: true }
  ] }))
  await page.locator('article.card').nth(7).waitFor()
  await card.scrollIntoViewIfNeeded()
  await card.locator('.lat-row').first().tap()
  const tab = page.locator('[data-k=ping][aria-pressed=true]')
  await tab.waitFor()
  await page.goBack()
  await card.waitFor()
  await page.waitForFunction(() => scrollY > 100)
  await page.goForward()
  await tab.waitFor()
  assert.equal(await page.evaluate(() => scrollY), 0)
})

test('320px list keeps a usable target even with only one probe', async t => {
  const { page } = await open(t, { layout: 'list' })
  await page.setViewportSize({ width: 320, height: 568 })
  const lanes = row(page).locator('.lanes')
  await lanes.locator('.lane').waitFor()
  await row(page).evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  const box = await lanes.boundingBox()
  assert.ok(box.height >= 40 && box.x + box.width <= 320, JSON.stringify(box))
  await lanes.tap({ position: { x: 6, y: 3 } })
  await page.locator('button[data-k=ping][aria-pressed=true]').waitFor()
})

test('mobile list keeps long speeds clear of latency and aligns the load below the name', async t => {
  const metrics = { uptime: 1, cpu: 100, mem_total: 1, mem_used: 1, swap_total: 0, swap_used: 0,
    disk_total: 1, disk_used: 1, net_rx: 1023, net_tx: 66100, total_rx: 1, total_tx: 1,
    month_rx: 1, month_tx: 1, tcp: 0, udp: 0, procs: 1, load: [0, 0, 0] }
  const { page } = await open(t, { layout: 'list', node: { metrics, traffic_limit: 1, month_used: 1, country: 'JP' } })
  await row(page).locator('.lane').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await row(page).evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  for (const width of [360, 375, 390, 414, 430]) {
    await page.setViewportSize({ width, height: 844 })
    const result = await row(page).evaluate(el => {
      const box = selector => el.querySelector(selector).getBoundingClientRect()
      const sub = el.querySelector('.subt')
      return {
        gap: Math.min(box('.net span').left, box('.net span:last-child').left) - box('.lanes').right,
        offset: box('.subt').left - box('.node-name').left, overflow: sub.scrollWidth - sub.clientWidth
      }
    })
    assert.ok(result.gap >= 5 && Math.abs(result.offset) < 1 && result.overflow <= 1, width + ' ' + JSON.stringify(result))
  }
})

test('desktop card details always open resources despite an earlier latency preference', async t => {
  const { page } = await open(t, { layout: 'cards' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => localStorage.setItem('kerf-chart', JSON.stringify({ tab: 'ping' })))
  await page.locator('.card .btn-block').click()
  await page.locator('button[data-k=metrics][aria-pressed=true]').waitFor()
})

test('late country preferences replace the text code on a direct node visit', async t => {
  const f = await open(t, { path: '/node/delta', held: [theme], node: { country: 'JP' }, config: { country_style: 'color' } })
  await f.page.locator('.node-hero .chip').filter({ hasText: 'JP' }).waitFor()
  f.release(theme)
  await f.page.locator('.node-hero img.flag.color[alt=JP]').waitFor()
})

test('reloading a manual theme keeps the same browser tint', async t => {
  const { page } = await open(t)
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.locator('[aria-label="切换深浅色"]').tap()
  await page.locator('html[data-theme=dark]').waitFor()
  await page.reload()
  await row(page).waitFor()
  assert.deepEqual(await page.locator('meta[name=theme-color]').evaluateAll(ms => ms.map(m => m.content)), ['#0a0a0a', '#0a0a0a'])
})

test('terminal ping works outside the filtered list and skips cached results for offline nodes', async t => {
  const f = await open(t, { layout: 'list', config: { show_terminal: true, terminal_input: true, show_latency: false } })
  const input = f.page.locator('.term-input')
  const run = async cmd => { await input.fill(cmd); await input.press('Enter') }
  await row(f.page).waitFor()
  await run('grep no-matches')
  await row(f.page).waitFor({ state: 'hidden' })
  await run('ping delta')
  await f.page.locator('.term-out').filter({ hasText: '32ms' }).waitFor()
  await run('clear')
  f.socket.send(JSON.stringify({ nodes: [{ id: 'delta', name, online: false }] }))
  await f.page.locator('.rows .offline').waitFor()
  await run('ping delta')
  await f.page.locator('.term-out').filter({ hasText: 'offline' }).waitFor()
  assert.equal(f.count('/api/nodes/delta/metrics'), 1)
})

async function pickView(page, mode) {
  await page.locator('#view-toggle').tap()
  await page.locator(mode ? `[data-view="${mode}"]` : '.view-default').tap()
}

async function checkMaps(page, mode, showMap) {
  await page.locator(`#node-results[data-layout="${mode}"]`).waitFor()
  const inNodes = mode === 'map'
  const expected = Number(inNodes || showMap)
  // Count the entire page, including any hidden copies still receiving updates.
  assert.equal(await page.locator('svg.map').count(), expected, mode)
  assert.equal(await page.locator('svg.map:visible').count(), expected, mode)
  assert.equal(await page.locator('#node-results .node-map svg.map').count(), Number(inNodes))
  assert.equal(await page.locator('.regions').count(), Number(inNodes))
}

for (const showMap of [true, false]) {
  test(`map count follows the active layout across reload and navigation (show_map=${showMap})`, async t => {
    const { page } = await open(t, { layout: 'map', node: { country: 'JP' },
      config: { show_map: showMap, show_terminal: true, show_latency: false } })
    await row(page).waitFor()
    await checkMaps(page, 'map', showMap)
    await page.locator('.regions [data-region=JP]').tap()
    await page.locator('.node-map .mark.sel').waitFor()
    for (const mode of ['list', 'cards', 'rings', 'table', 'map']) {
      await pickView(page, mode)
      await checkMaps(page, mode, showMap)
      assert.ok(await page.locator('.clear-filters').isVisible())
      if (mode === 'map' || showMap) assert.equal(await page.locator('svg.map .mark.sel').count(), 1)
    }
    await page.locator('.regions [data-region=JP][aria-pressed=true]').tap()
    await row(page).locator('.node-name').tap()
    await page.locator('button[data-k=metrics][aria-pressed=true]').waitFor()
    await page.goBack()
    await checkMaps(page, 'map', showMap)
    await pickView(page, 'list')
    await page.reload()
    await row(page).waitFor()
    await checkMaps(page, 'list', showMap)
    await pickView(page, null)
    await checkMaps(page, 'map', showMap)
  })
}

test('a saved map choice keeps one map when home screen settings arrive late', async t => {
  const f = await open(t, { layout: 'rings', standalone: true, node: { country: 'DE' },
    config: { show_map: true, show_latency: false } })
  const { page } = f
  await checkMaps(page, 'rings', true)
  await pickView(page, 'map')
  f.hold(theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.regions [data-region=DE]').waitFor()
  await checkMaps(page, 'map', true)
  f.release(theme)
  await page.locator('#overview h1').filter({ hasText: settings.hero_title }).waitFor()
  await checkMaps(page, 'map', true)
  await pickView(page, null)
  await checkMaps(page, 'rings', true)
})

test('the node summary stays in place when moving the map and changing groups', async t => {
  const f = await open(t, { layout: 'list', config: { show_map: true, show_latency: false } })
  const { page } = f
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await row(page).waitFor()
  const nodes = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1, name: 'Fixture-' + i, group: i < 10 ? 'East' : 'West', country: i < 10 ? 'JP' : 'DE', online: false
  }))
  f.socket.send(JSON.stringify({ nodes }))
  await page.locator('.tab[data-sel=East]').waitFor()
  const summary = page.locator('.home-summary')
  const top = () => summary.evaluate(el => el.getBoundingClientRect().top)
  await page.locator('#nodes').evaluate(el => el.scrollIntoView({ behavior: 'instant' }))
  const start = await top()
  for (const mode of ['map', 'list', 'map']) {
    await pickView(page, mode)
    await checkMaps(page, mode, true)
    assert.ok(Math.abs(await top() - start) <= 2, 'summary moved when switching to ' + mode)
  }
  await page.locator('.regions [data-region=JP]').tap()
  await page.locator('.tab[data-sel=West]').tap()
  assert.equal(await page.locator('.regions [data-region=JP]').count(), 0)
  assert.ok(await page.locator('.clear-filters').isHidden())
  await pickView(page, null)
  await checkMaps(page, 'list', true)
  assert.equal(await page.locator('svg.map .mark.sel').count(), 0)
  assert.equal(await page.locator('svg.map .mark').count(), 1)
})

test('changing a local view keeps the site settings and never opens a row underneath the menu', async t => {
  const { page } = await open(t, { layout: 'list', config: { show_latency: false, show_price: false } })
  await row(page).waitFor()
  const toggle = page.locator('#view-toggle')
  assert.equal(await toggle.innerText(), '')
  assert.match(await toggle.getAttribute('aria-label'), /^主题/)
  assert.equal(await toggle.locator('svg rect').count(), 4)
  assert.equal(await page.locator('header a[href="/#nodes"]').count(), 0)
  await toggle.tap()
  await page.locator('.view-shield').tap({ position: { x: 30, y: 500 } })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(new URL(page.url()).pathname, '/')
  await toggle.tap()
  await page.locator('[data-view=table]').tap()
  await page.reload()
  await page.locator('.table-row').waitFor()
  assert.equal(await toggle.innerText(), '')
  assert.equal(await page.locator('.top .right .icon-btn').count(), 2)
  assert.equal(await page.locator('.table-row .lanes, .table-row .table-price').count(), 0)
  await toggle.tap()
  await page.locator('.view-default').tap()
  await row(page).waitFor()
  assert.equal(await page.locator('#node-results').getAttribute('data-layout'), 'list')
})

test('node traffic follows the provider while aggregate traffic stays binary', async t => {
  const node = { id: 'delta', name, month_used: 500e9, traffic_limit: 1e12, total_rx: 500e9, total_tx: 0 }
  const f = await open(t, { node: { ...node, traffic_base: 1000 } })
  await row(f.page).waitFor()
  assert.match(await f.page.locator('.home-summary').innerText(), /466 GB/)
  await row(f.page).tap()
  const spec = f.page.locator('.spec')
  await spec.filter({ hasText: '500 GB / 1.00 TB' }).waitFor()
  assert.match(await spec.innerText(), /↓ 500 GB/)
  f.socket.send(JSON.stringify({ nodes: [node] }))
  await spec.filter({ hasText: '466 GB / 931 GB' }).waitFor()
})

test('rotating after a chart tap dismisses the stale tooltip and keeps the selected range visible', async t => {
  const { page } = await open(t, { path: '/node/delta', layout: 'list' })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.locator('button[data-k=ping]').tap()
  const last = page.locator('button[data-k="720"]')
  await last.tap()
  const chart = page.locator('.chart.tall svg')
  await chart.locator('.hover-line').waitFor({ state: 'attached' })
  await chart.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await chart.tap({ position: { x: 25, y: 70 } })
  await page.locator('.chart.tall .tip').waitFor()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.locator('.chart.tall .tip').waitFor({ state: 'hidden' })
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    await page.waitForFunction(() => {
      const active = document.querySelector('button[data-k="720"][aria-pressed=true]')
      if (!active) return false
      const item = active.getBoundingClientRect(), box = active.parentElement.getBoundingClientRect()
      return item.left >= box.left && item.right <= box.right
    })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  }
})

test('group selection survives rotation and long strings stay within the phone viewport', async t => {
  const long = 'FrankfurtInternationalEnterpriseNode0123456789'
  const f = await open(t, { config: { hero_title: long, hero_subtitle: long, notice: long, footer_text: long } })
  const { page } = f
  await page.setViewportSize({ width: 844, height: 390 })
  await row(page).waitFor()
  const groups = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: long, group: '分组' + i, online: false }))
  f.socket.send(JSON.stringify({ nodes: groups }))
  const chosen = page.locator('.tab[data-sel="分组5"]')
  await chosen.tap()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => {
    const el = document.querySelector('.tab[data-sel="分组5"][aria-pressed=true]')
    if (!el) return false
    const b = el.getBoundingClientRect(), strip = el.parentElement.getBoundingClientRect()
    return strip.left <= b.left && strip.right >= b.right
  })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
})

test('the compact summary totals each direction per group independently of billing', async t => {
  const gb = 1024 ** 3
  const f = await open(t, { config: { summary_style: 'kerf' } })
  const summary = f.page.locator('.home-summary')
  const values = summary.locator('.summary-values')
  await row(f.page).waitFor()
  assert.deepEqual(await summary.locator('.summary-item > :first-child').allTextContents(),
    ['服务器', '累计流量', '实时速度', '本期流量'])
  assert.equal(await values.last().textContent(), '↓ —|↑ —')
  const nodes = [
    { id: 'a', name: 'A', group: 'east', online: true, month_used: gb, month_rx: 50 * gb, month_tx: gb },
    ...['up', 'down', 'max', 'sum'].map((traffic_mode, i) => ({
      id: i + 1, name: 'B' + i, group: 'west', online: false, traffic_mode,
      total_rx: 9 * gb, total_tx: 8 * gb, month_rx: 2 * gb, month_tx: 3 * gb
    }))
  ]
  f.socket.send(JSON.stringify({ nodes }))
  const period = values.last()
  await period.filter({ hasText: '58.0 GB' }).waitFor()
  assert.deepEqual(await values.allTextContents(), ['在线 1|离线 4', '↓ 36.0 GB|↑ 32.0 GB', '↓ —|↑ —', '↓ 58.0 GB|↑ 13.0 GB'])
  await f.page.locator('.tab[data-sel="east"]').tap()
  await period.filter({ hasText: '↓ 50.0 GB|↑ 1.00 GB' }).waitFor()
  f.socket.send(JSON.stringify({ nodes: [{ ...nodes[0], month_rx: 0, month_tx: null }, ...nodes.slice(1)] }))
  await period.filter({ hasText: '↓ 0 B|↑ —' }).waitFor()
  f.socket.send(JSON.stringify({ nodes: [{ ...nodes[0], month_rx: null, month_tx: 0 }, ...nodes.slice(1)] }))
  await period.filter({ hasText: '↓ —|↑ 0 B' }).waitFor()
})

test('summary values stay on one line and share column centers at phone and desktop widths', async t => {
  const metrics = { uptime: 1, cpu: 1, mem_total: 1, mem_used: 1, swap_total: 0, swap_used: 0,
    disk_total: 1, disk_used: 1, net_rx: 1023 * 1024, net_tx: 1023 * 1024, total_rx: 1, total_tx: 1,
    month_rx: 1, month_tx: 1, tcp: 0, udp: 0, procs: 1, load: [0, 0, 0] }
  const { page } = await open(t, { node: { online: true, metrics, total_rx: 4.56 * 1024 ** 4,
    total_tx: 2.40 * 1024 ** 4, month_rx: 2.7 * 1024 ** 4, month_tx: 716 * 1024 ** 3, month_used: 2 ** 32 } })
  await page.locator('.home-summary .summary-values').filter({ hasText: '↑ 1023 KB/s' }).waitFor()
  assert.equal(await page.locator('.summary-values').last().textContent(), '↓ 2.70 TB|↑ 716 GB')
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 360, 375, 390, 393, 414, 430, 767, 768, 820, 840, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    const cells = await page.locator('.summary-item').evaluateAll(items => items.map(item => {
      const box = item.getBoundingClientRect()
      const values = item.lastElementChild
      const left = values.firstElementChild.getBoundingClientRect().left
      const right = values.lastElementChild.getBoundingClientRect().right
      return { x: (box.left + box.right) / 2, y: box.top, bar: values.querySelector('i').getBoundingClientRect().left,
        margin: Math.min(left - box.left, box.right - right),
        lines: values.clientHeight / parseFloat(getComputedStyle(values).lineHeight) }
    }))
    assert.ok(cells.length === 4 && cells.every(c => c.margin >= 0 && c.lines === 1), width + ' ' + JSON.stringify(cells))
    const [a, b, c, d] = cells
    assert.equal(a.y, b.y)
    assert.equal(c.y, d.y)
    if (width <= 767) {
      assert.ok(a.y < c.y)
      assert.equal(a.x, c.x)
      assert.equal(b.x, d.x)
      assert.ok(Math.abs(b.bar - d.bar) <= 1)
    } else assert.equal(a.y, c.y)
  }
})

test('invalid data is distinguished from waiting for the first report', async t => {
  const f = await open(t, { node: { online: true, metrics: { cpu: 'broken' } } })
  await row(f.page).filter({ hasText: '指标暂不可用' }).waitFor()
  assert.equal(await f.page.locator('.home-summary .summary-item').count(), 4)
  f.socket.send(JSON.stringify({ nodes: [{ id: 'delta', name, online: true, metrics: null }] }))
  await row(f.page).filter({ hasText: '等待首次上报' }).waitFor()
})
