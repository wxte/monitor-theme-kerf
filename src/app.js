// Kerf — public status page theme for monitor.
// Plain ES module, no dependencies. Every string that comes from the hub or from
// a node goes into the page through textContent, never as markup.
import { manifest } from "./manifest.js"
import { MAP } from "./map-data.js"

/* ════════════════════════ DOM helpers ════════════════════════ */

const SVG_NS = "http://www.w3.org/2000/svg"

/** h("div", { class: "x", text: "y", on: { click } }, ...children) */
function h(tag, props, ...kids) {
  const el = document.createElement(tag)
  apply(el, props)
  append(el, kids)
  return el
}
function s(tag, props, ...kids) {
  const el = document.createElementNS(SVG_NS, tag)
  apply(el, props)
  append(el, kids)
  return el
}
function apply(el, props) {
  if (!props) return
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue
    if (k === "class") el.setAttribute("class", v)
    else if (k === "text") el.textContent = v
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v)
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn)
    else if (k === "ref") v(el)
    else el.setAttribute(k, v === true ? "" : String(v))
  }
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue
    el.append(k instanceof Node ? k : document.createTextNode(String(k)))
  }
}
const setText = (el, t) => { if (el && el.textContent !== t) el.textContent = t }

/* ── motion ── */
const calm = matchMedia("(prefers-reduced-motion: reduce)")
// A narrow browser tab and a home screen app can have the same viewport.
const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches
const motionOK = () => !calm.matches
const NUM = /^([^\d-]*)(-?\d+(?:\.\d+)?)(.*)$/s
// overshoots a little, then settles: the springy part of every animation here
const easeOutBack = (t) => { const c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2 }

/**
 * Like setText, but a number that changes rolls to its new value with a small
 * overshoot, and briefly lights up. Kept for figures that change rarely (the
 * latency, once a minute): on the 2-second figures it would never stop moving.
 */
function setNum(el, text) {
  if (!el) return
  const prev = el.__shown ?? el.textContent
  if (el.__target === text) return
  el.__target = text
  const a = NUM.exec(prev), b = NUM.exec(text)
  cancelAnimationFrame(el.__raf)
  clearTimeout(el.__bumpTimer)
  const restarting = el.classList.contains("bump")
  if (restarting) el.classList.remove("bump")
  if (!a || !b || a[1] !== b[1] || a[3] !== b[3] || a[2] === b[2] || calm.matches || document.hidden) {
    setText(el, text)
    el.__shown = text
    return
  }
  const from = parseFloat(a[2]), to = parseFloat(b[2])
  const digits = (b[2].split(".")[1] || "").length
  const t0 = performance.now(), dur = 900
  if (restarting) void el.offsetWidth
  el.classList.add("bump")
  el.__bumpTimer = setTimeout(() => el.classList.remove("bump"), 1200)
  const step = (now) => {
    const t = !el.isConnected || document.hidden ? 1 : Math.max(0, Math.min(1, (now - t0) / dur))
    let v = from + (to - from) * easeOutBack(t)
    if (from >= 0 && to >= 0) v = Math.max(0, v)
    el.__shown = t < 1 ? `${b[1]}${v.toFixed(digits)}${b[3]}` : text
    setText(el, el.__shown)
    if (t < 1) el.__raf = requestAnimationFrame(step)
  }
  el.__raf = requestAnimationFrame(step)
}

/** Items float up one after another; restarted when the list they belong to changes. */
function enter(el, i) {
  if (calm.matches) return
  if (el.classList.contains("enter")) {
    el.classList.remove("enter")
    void el.offsetWidth
  }
  el.style.animationDelay = `${Math.min(i, 12) * 45}ms`
  el.classList.add("enter")
  // once played, the class goes: a node the browser re-attaches would replay it
  const done = (e) => {
    if (e.target !== el) return
    el.classList.remove("enter")
    el.style.animationDelay = ""
    el.removeEventListener("animationend", done)
  }
  el.addEventListener("animationend", done)
}

/**
 * Put `el` at position `i` of `parent` only when it is not already there.
 * Moving a node detaches and re-attaches it, which restarts every CSS
 * animation inside it; done on every push, that reads as a flicker.
 */
function place(parent, el, i) {
  const at = parent.children[i]
  if (at !== el) parent.insertBefore(el, at || null)
}
const clear = (el) => { while (el.firstChild) el.firstChild.remove() }

/* ════════════════════════ formatting ════════════════════════ */

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"]
function bytes(n, digits, base = 1024) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—"
  let i = 0
  let v = Math.abs(n)
  while (v >= base && i < UNITS.length - 1) { v /= base; i++ }
  const d = digits ?? (i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2)
  return `${(Math.sign(n) * v).toFixed(d)} ${UNITS[i]}`
}
/** A capacity: whole numbers lose their decimals, 1.00 GB → 1 GB. */
const size = (n) => bytes(n).replace(/\.0+ /, " ")
// Only a single node's billed traffic uses its provider's unit convention.
const trafficBytes = (node, value) => bytes(value, undefined, node.traffic_base === 1000 ? 1000 : 1024)
const rate = (n) => `${bytes(n)}/s`
function rateShort(n) {
  if (!(n >= 1024)) return `${Math.round(n || 0)}B/s`
  // 99.99 KB rounds to 100.0 KB. Keep the same width as 100 KB.
  const short = bytes(n, n >= 1024 * 100 ? 0 : 1).replace(/^100\.0 /, "100 ")
  return short.replace(" ", "").replace(/([KMGTP])B$/, "$1") + "/s"
}
const pct = (v, d = 1) => (typeof v === "number" && Number.isFinite(v) ? `${v.toFixed(d)}%` : "—")
const ratio = (a, b) => (b > 0 ? (a / b) * 100 : null)

function uptime(sec) {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec < 0) return "—"
  if (sec >= 86400) return `${Math.floor(sec / 86400)} 天`
  if (sec >= 3600) return `${Math.floor(sec / 3600)} 小时`
  if (sec >= 60) return `${Math.floor(sec / 60)} 分钟`
  return `${Math.floor(sec)} 秒`
}

const osName = (name = "") => String(name).replace("GNU/Linux ", "").replace(/\s*\([^)]*\)\s*$/, "")
const cpuName = (name = "") =>
  String(name).replace(/\((R|TM|r|tm)\)/g, "").replace(/\s+(CPU|Processor)\b/g, "")
    .replace(/\s+\d+-Core\b/g, "").replace(/\s+/g, " ").trim()

const MONEY = new Map()
function money(amount, currency) {
  try {
    // whole amounts drop the decimals (US$49), others keep up to two (€4.50)
    const whole = Number.isInteger(amount)
    const key = `${currency}:${whole}`
    let f = MONEY.get(key)
    if (!f) {
      // zh-CN fixed: US$ / HK$ / JP¥ stay distinct from the yuan's ¥
      f = new Intl.NumberFormat("zh-CN", { style: "currency", currency,
        minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })
      MONEY.set(key, f)
    }
    return f.format(amount)
  } catch {
    return `${currency} ${Number(amount).toFixed(2)}`
  }
}

const NAMED = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12, biennial: 24, triennial: 36 }
const PER = { 1: "/月", 3: "/季", 6: "/半年", 12: "/年", 24: "/两年", 36: "/三年" }
function months(cycle) {
  if (cycle === "once") return 0
  return NAMED[cycle] ?? Number(/^(\d+)m$/.exec(cycle ?? "")?.[1])
}
function per(cycle) {
  const m = months(cycle)
  if (m === 0) return "一次性"
  if (!m) return ""
  return PER[m] ?? (m % 12 ? `/${m} 个月` : `/${m / 12} 年`)
}

/** Days to expiry on the hub's calendar; browser clock only for hubs without expires_in. */
function expiryDays(node) {
  if (node.expires_in !== undefined) return node.expires_in
  if (!node.expires_at) return null
  const t = new Date(`${String(node.expires_at).slice(0, 10)}T00:00:00`).getTime()
  return Number.isNaN(t) ? null : Math.ceil((t - Date.now()) / 86400000)
}
function expiryText(d) {
  if (d == null) return null
  if (d < 0) return `已过期 ${-d} 天`
  if (d === 0) return "今天到期"
  return `${d} 天后到期`
}

/** Seconds since the last report on the hub's clock; null when never seen. */
function sinceSeen(node) {
  if ("last_seen_ago" in node) return node.last_seen_ago
  if (!node.last_seen) return null
  return Math.max(0, Date.now() / 1000 - node.last_seen)
}

function monthUsed(node) {
  if (isNum(node.month_used)) return node.month_used
  const rx = node.month_rx, tx = node.month_tx
  if (!isNum(rx) || !isNum(tx)) return null
  switch (node.traffic_mode) {
    case "up": return tx
    case "down": return rx
    case "max": return Math.max(rx, tx)
    default: return rx + tx
  }
}

const clock = (d = new Date()) =>
  d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })

const cc = (node) => (typeof node.country === "string" && /^[A-Za-z]{2}$/.test(node.country) ? node.country.toUpperCase() : "")

// rewritten by tools/build.mjs to the hashed directories under assets/
const FLAG_DIRS = { grey: "/flags", color: "/flags-color" }
const OS_SPRITE = "/os.svg"

// which icon in the sprite stands for an os string ("Debian GNU/Linux 12 (bookworm)")
const OS_ICONS = [
  [/ubuntu/, "ubuntu"], [/debian|raspbian/, "debian"], [/centos/, "centos"], [/alma/, "almalinux"],
  [/rocky/, "rockylinux"], [/red ?hat|rhel/, "redhat"], [/fedora/, "fedora"], [/alpine/, "alpinelinux"],
  [/manjaro/, "manjaro"], [/arch/, "archlinux"], [/suse/, "opensuse"], [/mint/, "linuxmint"], [/gentoo/, "gentoo"],
  [/nixos/, "nixos"], [/kali/, "kalilinux"], [/openwrt|immortalwrt|istoreos/, "openwrt"], [/proxmox|\bpve\b/, "proxmox"],
  [/deepin/, "deepin"], [/void/, "voidlinux"], [/android/, "android"], [/freebsd/, "freebsd"],
  [/darwin|mac ?os|os x/, "apple"], [/windows/, "windows"], [/linux|gnu/, "linux"],
]
// The space left after a row's name and flag, as its layout settles: too little
// for the icon there, and the row shows it at the end of its second line instead.
const osRoom = typeof ResizeObserver === "function"
  ? new ResizeObserver((list) => { for (const e of list) e.target.__row?.classList.toggle("os-low", e.contentRect.width < 14) })
  : null

function osIcon(os) {
  const t = String(os || "").toLowerCase()
  if (!t) return null
  // anything else a probe reports from is some Linux (Armbian, OpenCloudOS, ...)
  const id = OS_ICONS.find(([re]) => re.test(t))?.[1] || "linux"
  const svg = s("svg", { class: "os-i", viewBox: "0 0 24 24", "aria-hidden": true })
  svg.append(s("use", { href: `${OS_SPRITE}#${id}` }))
  return svg
}

/** A country as the operator chose to show it: its code, a colour flag or a grey one. */
function flag(code) {
  if (!code) return null
  const style = state.config.country_style
  const text = () => h("span", { class: "flag-txt", text: code })
  if (style !== "color" && style !== "grey") return text()
  const img = h("img", { class: `flag ${style}`, src: `${FLAG_DIRS[style]}/${code.toLowerCase()}.png`,
    alt: code, title: code, width: 16, height: 12, decoding: "async" })
  img.addEventListener("error", () => img.replaceWith(text()), { once: true })
  return img
}
/** Swap the country mark in `el` only when it changes, so pushes do not reload images. */
function setFlag(el, code) {
  const key = `${state.config.country_style}:${code}`
  if (el.dataset.cc === key) return
  el.dataset.cc = key
  clear(el)
  if (code) el.append(flag(code))
}
/** Several countries in a row: separated by dots as text, spaced as flags. */
function countryList(codes) {
  const asText = state.config.country_style !== "color" && state.config.country_style !== "grey"
  return h("span", { class: asText ? "flags as-text" : "flags" },
    codes.map((c, i) => [asText && i ? h("span", { class: "sep", text: "·" }) : null, flag(c)]))
}

/* ════════════════════════ API ════════════════════════ */

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const temporaryFailure = e => e instanceof ApiError && (e.status === 0 || e.status >= 500)

async function failure(res) {
  // the hub's own errors are one line of plain text meant for the reader;
  // anything else came from a proxy or CDN in front of it
  const plain = res.headers.get("content-type")?.startsWith("text/plain")
  const text = plain ? (await res.text()).trim() : ""
  return new ApiError(res.status, text ||
    (res.status >= 500 ? `服务暂时无法访问（HTTP ${res.status}），稍后再试` : `请求被拦截（HTTP ${res.status}），稍后再试`))
}

const firstReads = window.__kerfReads ?? new Map()
delete window.__kerfReads
function discardFirstReads() {
  for (const read of firstReads.values()) read.controller.abort()
  firstReads.clear()
}

// Bound a request including the response body. Refreshing views already have
// their own retry schedules. Never queue another six timeouts behind a slow GET.
async function api(path, { signal, timeout = 15_000 } = {}) {
  const early = firstReads.get(path)
  firstReads.delete(path)
  const controller = early?.controller ?? new AbortController()
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  else signal?.addEventListener("abort", cancel, { once: true })
  const timer = setTimeout(cancel, timeout)
  try {
    const res = await (early ? early.response : fetch(`/api${path}`, { signal: controller.signal, cache: "no-store" }))
    if (!res || controller.signal.aborted) throw new Error()
    if (!res.ok) throw await failure(res)
    if (res.status !== 204) return await res.json()
  } catch (e) {
    if (signal?.aborted || e instanceof ApiError) throw e
    if (e instanceof SyntaxError) throw new ApiError(0, "未能读取状态数据，请稍后重试")
    throw new ApiError(0, controller.signal.aborted ? "连接超时，请重试" : "网络连接失败，请重试")
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener("abort", cancel)
  }
}

/* ── theme settings: theme.json defaults, then what the operator saved ── */

const FIELDS = (manifest.config || []).filter((f) => f.type !== "title")
function fits(field, value) {
  switch (field.type) {
    case "boolean": return typeof value === "boolean"
    case "number":
      return typeof value === "number" && Number.isFinite(value) &&
        value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
    case "select": return !!field.options?.some((o) => o.value === value)
    default: return typeof value === "string"
  }
}
async function loadConfig(signal) {
  const read = () => api(`/themes/${manifest.short}/config`, { signal, timeout: 6_000 })
  let saved = await read().catch(async e => {
    if (signal.aborted || !temporaryFailure(e)) return null
    await new Promise(resolve => setTimeout(resolve, 800))
    if (signal.aborted || state.closed) return null
    return read().catch(() => null)
  })
  if (!saved || typeof saved !== "object") saved = {}
  return Object.fromEntries(FIELDS.map((f) => [f.key, fits(f, saved[f.key]) ? saved[f.key] : f.default]))
}

/* ── node validation: one bad report must not blank the page ── */

const METRIC_FIELDS = ["uptime", "cpu", "mem_total", "mem_used", "swap_total", "swap_used", "disk_total",
  "disk_used", "net_rx", "net_tx", "total_rx", "total_tx", "month_rx", "month_tx", "tcp", "udp", "procs"]
const isNum = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0
function safeNodes(list) {
  if (!Array.isArray(list)) return []
  return list.filter((n) => n && typeof n === "object" && (typeof n.id === "number" || typeof n.id === "string"))
    .map((n) => {
      const m = n.metrics
      const ok = m && typeof m === "object" && METRIC_FIELDS.every((k) => isNum(m[k])) &&
        Array.isArray(m.load) && m.load.length === 3 && m.load.every(isNum)
      const name = typeof n.name === "string" && n.name ? n.name : `节点 ${n.id}`
      return { ...n, name, metrics: ok ? m : null, invalidMetrics: m != null && !ok }
    })
}

/* ── live stream: WebSocket every 2 s, gzip when possible, poll as fallback ── */

const GZIP = typeof DecompressionStream === "function" ? "?gzip" : ""
const frameText = (data) =>
  typeof data === "string" ? data : new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).text()

const syncInfo = { mode: "connecting", busy: false, refresh: null }
const syncLabels = { connecting: "连接中", live: "实时推送", polling: "定时轮询", retry: "重试中", paused: "已暂停", offline: "网络断开" }
function updateSync() {
  const bar = home?.sync
  if (!bar) return
  const { mode, busy } = syncInfo
  if (bar.el.dataset.mode !== mode) {
    bar.el.dataset.mode = mode
    setText(bar.status, syncLabels[mode])
  }
  if (bar.at !== state.updatedAt) {
    bar.at = state.updatedAt
    setText(bar.time, bar.at ? `最近同步 ${clock(bar.at)}` : "等待同步")
  }
  const disabled = busy || mode === "paused"
  if (bar.button.disabled !== disabled) bar.button.disabled = disabled
  if (bar.button.getAttribute("aria-busy") !== String(busy)) bar.button.setAttribute("aria-busy", String(busy))
}

function startStream({ onNodes, onError, onClosed }) {
  let socket = null, poll = null, retry = null, silent = null
  let pending = null, quickRetry = null, closeTimer = null
  let active = false, generation = 0, keepUntil = 0, canRetry = true
  const foreground = () => active && !document.hidden && !state.closed
  const stopRetry = () => {
    clearTimeout(quickRetry)
    quickRetry = null
    canRetry = false
  }

  const receive = (list) => onNodes(safeNodes(list))
  const status = (mode = syncInfo.mode) => {
    if (mode === syncInfo.mode && !!pending === syncInfo.busy) return
    syncInfo.mode = mode
    syncInfo.busy = !!pending
    updateSync()
  }
  const startPolling = () => {
    poll ??= setInterval(fetchOnce, 5000)
    status("polling")
  }

  const fetchOnce = async () => {
    if (pending || !foreground()) return
    const request = pending = new AbortController()
    status()
    try {
      const data = await api("/nodes", { signal: request.signal, timeout: 5000 })
      if (request !== pending) return
      if (!Array.isArray(data?.nodes)) throw new ApiError(0, "节点数据暂时不可用")
      stopRetry()
      if (keepUntil) watch(true)
      keepUntil = 0
      // An open socket alone does not mean that reports are arriving.
      if (syncInfo.mode !== "live") startPolling()
      receive(data.nodes)
    } catch (e) {
      if (request !== pending) return
      if (e.status === 401) { pause(); onClosed(); return }
      if (syncInfo.mode !== "live") {
        startPolling()
        status("retry")
        // One fast recovery when waking with a temporarily unavailable network.
        if (canRetry && temporaryFailure(e)) {
          canRetry = false
          quickRetry = setTimeout(fetchOnce, 800)
          return
        }
      }
      onError(e.message)
    } finally {
      if (request === pending) { pending = null; status() }
    }
  }
  const cancelRead = () => {
    pending?.abort()
    pending = null
  }

  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws${GZIP}`
  const watch = (retained = false) => {
    clearTimeout(silent)
    silent = setTimeout(() => {
      if (!foreground()) return
      // A suspended socket can look open even though the server dropped it.
      if (retained) { disconnect(); connect(); return }
      if (syncInfo.mode === "live") onError("实时数据中断，正在重新连接")
      restart()
    }, retained ? 3_500 : 10_000)
  }
  const connect = () => {
    if (!foreground() || socket) return
    let opened
    try { opened = new WebSocket(url) } catch { startPolling(); return }
    socket = opened
    watch()
    let decoded = Promise.resolve()
    opened.onmessage = (event) => {
      // Ignore background frames. A retained connection waits for a fresh,
      // authorized snapshot before it can update a resumed private page.
      if (!foreground() || keepUntil) return
      const epoch = generation
      decoded = decoded.then(async () => {
        if (generation !== epoch || opened !== socket) return
        const text = await frameText(event.data)
        if (!foreground() || generation !== epoch || opened !== socket || opened.readyState !== WebSocket.OPEN) return
        const nodes = JSON.parse(text).nodes
        if (!Array.isArray(nodes)) return
        // A delayed snapshot must not overwrite a newer live frame.
        cancelRead()
        stopRetry()
        watch()
        if (poll) { clearInterval(poll); poll = null }
        status("live")
        receive(nodes)
      }).catch((e) => console.warn("live frame dropped:", e))
    }
    opened.onerror = () => opened.close()
    opened.onclose = () => {
      if (opened !== socket) return
      socket = null
      clearTimeout(silent)
      keepUntil = 0
      if (!foreground()) return
      // a full hub answers the handshake with 503: keep polling, retry later
      startPolling()
      retry = setTimeout(connect, 5000)
    }
  }

  const disconnect = () => {
    keepUntil = 0
    if (socket) { socket.onclose = null; socket.onmessage = null; socket.close(); socket = null }
  }
  const pause = (brief = false) => {
    if (!active && brief) return
    active = false
    generation++
    cancelRead()
    stopRetry()
    clearInterval(poll)
    clearTimeout(retry)
    clearTimeout(silent)
    clearTimeout(closeTimer)
    poll = retry = silent = null
    if (brief && standalone() && syncInfo.mode === "live" && socket?.readyState === WebSocket.OPEN) {
      // An app switch or Control Center often lasts just a few seconds.
      keepUntil = Date.now() + 8_000
      closeTimer = setTimeout(disconnect, 8_000)
    } else disconnect()
    status(document.hidden ? "paused" : "connecting")
  }
  const resume = () => {
    if (active || document.hidden || state.closed) return
    active = canRetry = true
    clearTimeout(closeTimer)
    status("connecting")
    if (keepUntil > Date.now() && socket?.readyState === WebSocket.OPEN) {
      // Allow a slow snapshot to finish before timing the next live frame.
      watch()
    } else {
      disconnect()
      connect()
    }
    fetchOnce()
  }
  const restart = () => { pause(); resume() }
  document.addEventListener("visibilitychange", () => (document.hidden ? pause(true) : resume()))
  window.addEventListener("pagehide", () => pause())
  window.addEventListener("pageshow", e => { if (e.persisted) resume() })
  window.addEventListener("offline", () => { pause(); status("offline"); onError("网络已断开，恢复后将自动重连") })
  window.addEventListener("online", () => {
    // Visibility may have returned *before* connectivity. Retry an already
    // failed read, but let a pending one or a healthy stream finish normally.
    if (!active) resume()
    else if (foreground() && !pending && (quickRetry || syncInfo.mode === "retry" || (!socket && state.error))) restart()
  })
  // Keep a healthy socket open. A newer push also completes a manual refresh.
  syncInfo.refresh = () => active ? fetchOnce() : resume()
  resume()
  return restart
}

/* ════════════════════════ state & routing ════════════════════════ */

const state = {
  me: null,
  config: Object.fromEntries(FIELDS.map((f) => [f.key, f.default])),
  nodes: null,
  error: null,
  closed: false,
  // null = every node; otherwise { name } where "" is the ungrouped
  group: null,
  updatedAt: null,
  // set from the terminal's input line: sort key, search text, rows in the report
  sort: null,
  query: "",
  termLimit: null,
  // a country picked on the map
  country: null,
}

function parseRoute() {
  const m = /^\/node\/([^/]+)\/?$/.exec(location.pathname)
  if (m) {
    try { return { name: "node", id: decodeURIComponent(m[1]) } }
    catch { /* a truncated escaped URL opens the overview */ }
  }
  return { name: "home" }
}
// Coming back from a node page puts the card that was opened back where it sat
// on screen; the page above it may have changed height in the meantime.
let homeScroll = null
let homeAnchor = null
let cameFromHome = false
let pressedNode = null
if ("scrollRestoration" in history) history.scrollRestoration = "manual"
document.addEventListener("click", (e) => { pressedNode = e.target.closest?.(".card, .row") || null }, true)
document.addEventListener("keydown", (e) => { pressedNode = e.target.closest?.(".card, .row") || null }, true)

// Measure the untransformed row. A hover lift or press scale is temporary
// and must not accumulate in the saved scroll position on repeated visits.
function nodeTop(el) {
  const rect = el.getBoundingClientRect()
  const transform = getComputedStyle(el).transform
  if (transform === "none") return rect.top
  const m = new DOMMatrixReadOnly(transform)
  return rect.top - m.m42 + (rect.height - rect.height / m.m22) / 2
}

function go(path, tab) {
  if (location.pathname + location.search + location.hash === path) {
    if (home) document.getElementById(location.hash.slice(1) || "overview")?.scrollIntoView()
    return
  }
  if (home) {
    homeScroll = window.scrollY
    homeAnchor = pressedNode?.__nodeId != null ? {
      id: pressedNode.__nodeId, top: nodeTop(pressedNode), left: home.list.scrollLeft,
    } : null
    cameFromHome = true
  } else cameFromHome = false
  const url = new URL(path, location.href)
  // same page, different anchor: just scroll
  if (url.pathname === location.pathname && home) {
    history.pushState(null, "", path)
    document.getElementById(url.hash.slice(1))?.scrollIntoView({ behavior: "smooth" })
    return
  }
  // into a node page, the name that was pressed grows into the page's title
  const from = url.pathname.startsWith("/node/") ? pressedNode?.__nameEl : null
  swap(() => {
    history.pushState(tab ? { tab } : null, "", path)
    route()
    if (!path.includes("#")) window.scrollTo({ top: 0, behavior: "instant" })
  }, from)
}

/**
 * Changes page inside a view transition where the browser has them and the
 * visitor has not asked for less motion; elsewhere it just changes page.
 * `from` carries the shared name out of the old page, `into()` returns the
 * element that takes it in the new one.
 */
// True while a page is built inside a view transition. The transition is the
// entrance: parts that also faded in on their own showed up a beat after the
// rest, which read as a flicker.
let swapping = false
/** A class list, without its entrance animation when the page should arrive still. */
const entry = (cls, still = swapping) => (still ? cls.replace(/\s*\breveal(-\d)?\b/g, "").trim() : cls)
function swap(change, from, into) {
  if (!document.startViewTransition || !motionOK()) { change(); return }
  if (from) from.style.viewTransitionName = "node-title"
  let to = null
  const t = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = ""
    swapping = true
    try { change() } finally { swapping = false }
    to = into?.() || null
    if (to) to.style.viewTransitionName = "node-title"
  })
  // Back can interrupt a transition before its first frame. The browser
  // rejects ready in that case even though the route change succeeded.
  t.ready.catch(() => {})
  t.finished.catch(() => {}).then(() => { if (to) to.style.viewTransitionName = "" })
}
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[data-route]")
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  const tab = a.pathname.startsWith("/node/")
    ? (e.target.closest(".lanes:not(:empty)") ? "ping" : "metrics") : undefined
  go(a.getAttribute("href"), tab)
})
function restoreHome(scroll = homeScroll, anchor = homeAnchor) {
  // Rows off screen are sized by estimate until they are first drawn, which
  // moved the anchor a frame or two after landing on it -- a visible jolt where
  // the browser has no scroll anchoring (Safari). While `settle` is on, every
  // row is laid out for real, so one measurement is final.
  const list = home?.list
  const settle = list && list.children.length <= 400
  if (settle) list.classList.add("settle")
  if (anchor?.left && list?.classList.contains("nodes-table")) list.scrollLeft = anchor.left
  window.scrollTo({ top: scroll, behavior: "instant" })
  const item = anchor && (home?.cards.get(anchor.id) || home?.rows.get(anchor.id))
  if (item) window.scrollBy({ top: nodeTop(item.el) - anchor.top, behavior: "instant" })
  // sizes are remembered once drawn; then the rows can go back to being skipped
  if (settle) setTimeout(() => list.classList.remove("settle"), 600)
}
window.addEventListener("popstate", () => {
  const intoNode = parseRoute().name === "node"
  const backHome = !intoNode && homeScroll != null && !home
  // the list is being put back as it was: its rows do not make an entrance again
  quietHome = backHome
  swap(() => {
    route()
    if (backHome && home) restoreHome()
    else if (intoNode) window.scrollTo({ top: 0, behavior: "instant" })
  }, null, () => {
    // back on the list, the title shrinks into the name it came from
    if (!backHome || !homeAnchor) return null
    const item = home?.cards.get(homeAnchor.id) || home?.rows.get(homeAnchor.id)
    return item?.el.__nameEl
  })
})

/* ════════════════════════ group helpers ════════════════════════ */

const groupsOf = (nodes) => [...new Set(nodes.map((n) => n.group ?? "").filter(Boolean))]
function inGroup(nodes) {
  const g = state.group
  if (!g) return nodes
  return nodes.filter((n) => (n.group ?? "") === g.name)
}
const live = (n) => (n.online ? n.metrics : null)
// larger first, except name and expiry; a node with no figure goes last
const SORTS = {
  cpu: (n) => live(n)?.cpu,
  mem: (n) => (live(n) ? ratio(live(n).mem_used, live(n).mem_total) : null),
  disk: (n) => (live(n) ? ratio(live(n).disk_used, live(n).disk_total) : null),
  speed: (n) => (live(n) ? live(n).net_rx + live(n).net_tx : null),
  traffic: (n) => monthUsed(n),
  expiry: (n) => { const d = expiryDays(n); return d == null ? null : -d },
}
const matches = (n, q) => [n.name, cc(n), n.group, n.os, n.public_remark].some((v) => v && String(v).toLowerCase().includes(q))
function arrange(nodes) {
  let list = nodes
  const q = state.query
  if (state.country) list = list.filter((n) => cc(n) === state.country)
  if (q) list = list.filter((n) => matches(n, q))
  if (state.sort === "name") return [...list].sort((a, b) => String(a.name).localeCompare(String(b.name), "zh-Hans-CN", { numeric: true }))
  const key = SORTS[state.sort]
  if (!key) return list
  const val = (n) => { const v = key(n); return typeof v === "number" && Number.isFinite(v) ? v : -Infinity }
  // stable, so equal nodes keep the operator's order
  return [...list].sort((a, b) => val(b) - val(a))
}

function summarize(nodes) {
  let online = 0, reporting = 0, rx = 0, tx = 0
  let totalRx = null, totalTx = null, monthRx = null, monthTx = null, month = null
  for (const n of nodes) {
    if (n.online) online++
    if (n.online && n.metrics) {
      reporting++
      rx += n.metrics.net_rx
      tx += n.metrics.net_tx
    }
    // The hub retains both directions for offline nodes. Billed usage can
    // count only one direction, so never infer either counter from it.
    if (isNum(n.total_rx)) totalRx = (totalRx ?? 0) + n.total_rx
    if (isNum(n.total_tx)) totalTx = (totalTx ?? 0) + n.total_tx
    const down = n.month_rx ?? n.metrics?.month_rx
    const up = n.month_tx ?? n.metrics?.month_tx
    if (isNum(down)) monthRx = (monthRx ?? 0) + down
    if (isNum(up)) monthTx = (monthTx ?? 0) + up
    const used = monthUsed(n)
    if (used != null) month = (month ?? 0) + used
  }
  return { total: nodes.length, online, offline: nodes.length - online, reporting, rx, tx, totalRx, totalTx, monthRx, monthTx, month }
}

function homeSummary(r) {
  r.stats = {}
  const field = key => h("span", { ref: el => (r.stats[key] = el) })
  const item = (label, first, second) => h("div", { class: "summary-item" },
    h("div", { text: label }), h("div", { class: "summary-values" },
      field(first), h("i", { text: "|", "aria-hidden": true }), field(second)))
  return h("div", { class: "home-summary" },
    item("服务器", "online", "offline"),
    item("累计流量", "totalRx", "totalTx"),
    item("实时速度", "rx", "tx"),
    item("本期流量", "monthRx", "monthTx"))
}

function updateSummary(stats, sum) {
  const rx = sum.reporting ? rate(sum.rx) : "—"
  const tx = sum.reporting ? rate(sum.tx) : "—"
  setText(stats.online, `在线 ${state.nodes ? sum.online : "—"}`)
  setText(stats.offline, `离线 ${state.nodes ? sum.offline : "—"}`)
  setText(stats.totalRx, `↓ ${bytes(sum.totalRx)}`)
  setText(stats.totalTx, `↑ ${bytes(sum.totalTx)}`)
  setText(stats.rx, `↓ ${rx}`)
  setText(stats.tx, `↑ ${tx}`)
  setText(stats.monthRx, `↓ ${bytes(sum.monthRx)}`)
  setText(stats.monthTx, `↑ ${bytes(sum.monthTx)}`)
}

/* ════════════════════════ shell: header, banner, footer ════════════════════════ */

const ICONS = {
  views: () => s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": 1.6, "aria-hidden": true },
    ...[[3, 3], [14, 3], [3, 14], [14, 14]].map(([x, y]) =>
      s("rect", { x, y, width: 7, height: 7, rx: 1.7 }))),
  moon: () => s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round", class: "theme-moon", "aria-hidden": true },
    s("path", { d: "M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7Z" })),
  sun: () => s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", class: "theme-sun", "aria-hidden": true },
    s("circle", { cx: 12, cy: 12, r: 4 }),
    s("path", { d: "M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" })),
}

// The tab says when something is down: a count before the title, a red dot on the icon.
const ICON = document.querySelector('link[rel="icon"]')
const ICON_HREF = ICON?.getAttribute("href")
const ICON_DOWN = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0a0a0a"/><g fill="none" stroke="#fff" stroke-width="4"><path d="M22 16v32"/><path d="M29 31.5 44 16"/><path d="M33 35.5 46 48"/></g><circle cx="49" cy="15" r="13" fill="#e5484d" stroke="#fff" stroke-width="3"/></svg>')
let pageTitle = "", downCount = 0
function setTitle(text) { pageTitle = text; showTitle() }
function showTitle() {
  const t = downCount ? `(${downCount} 离线) ${pageTitle}` : pageTitle
  if (document.title !== t) document.title = t
}
function setDown(n) {
  if (n === downCount) return
  if (ICON && ICON_HREF === "/favicon.svg" && !n !== !downCount) ICON.setAttribute("href", n ? ICON_DOWN : ICON_HREF)
  downCount = n
  showTitle()
}

function toggleTheme(e) {
  const root = document.documentElement
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches
  const next = dark ? "light" : "dark"
  const apply = () => {
    root.dataset.theme = next
    // the phone's browser bar follows the visitor's choice too
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute("content", next === "dark" ? "#0a0a0a" : "#ffffff")
  }
  try { localStorage.setItem("kerf-theme", next) } catch { /* private mode */ }
  if (!document.startViewTransition || !motionOK()) { apply(); return }
  // The new theme opens as a circle from the button that was pressed (from the
  // corner it sits in when the command came from the terminal).
  const at = e?.currentTarget?.getBoundingClientRect?.()
  const x = at ? at.left + at.width / 2 : innerWidth - 32, y = at ? at.top + at.height / 2 : 32
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  root.classList.add("theme-swap")
  const t = document.startViewTransition(apply)
  t.ready.then(() => root.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
    { duration: 520, easing: "cubic-bezier(.3, .1, .2, 1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {})
  t.finished.catch(() => {}).then(() => root.classList.remove("theme-swap"))
}

// The header gives up some height while the page is read downwards and takes
// it back as soon as it is scrolled up. Its margin grows by what its height
// loses, so nothing below it moves.
let lastY = 0, slim = false, scrollTick = 0
addEventListener("scroll", () => {
  if (scrollTick) return
  scrollTick = requestAnimationFrame(() => {
    scrollTick = 0
    const y = scrollY, d = y - lastY
    const next = y < 48 ? false : d > 4 ? true : d < -4 ? false : slim
    if (Math.abs(d) > 4) lastY = y
    if (next === slim) return
    slim = next
    document.getElementById("top")?.classList.toggle("slim", slim)
  })
}, { passive: true })

const shell = {}
const views = FIELDS.find(field => field.key === "layout").options
const viewPaths = {
  cards: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  rings: "M12 3a9 9 0 1 0 9 9h-9zM15 3.5a9 9 0 0 1 5.5 5.5H15z",
  list: "M3 5h1M8 5h13M3 12h1M8 12h13M3 19h1M8 19h13",
  table: "M3 4h18v16H3zM3 9h18M3 15h18M10 9v11",
  map: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
}
const viewIcon = key => s("svg", { viewBox: "0 0 24 24", width: 17, height: 17,
  fill: "none", stroke: "currentColor", "stroke-width": 1.7, "stroke-linejoin": "round",
  "stroke-linecap": "round", "aria-hidden": true }, s("path", { d: viewPaths[key] }))
let viewChoice = null
try {
  const saved = localStorage.getItem("kerf-view")
  if (views.some(v => v.value === saved)) viewChoice = saved
} catch { /* private browsing */ }
const currentView = () => viewChoice || state.config.layout

function closeViews(focus = false) {
  shell.menu.hidden = true
  shell.shield.hidden = true
  shell.toggle.setAttribute("aria-expanded", "false")
  if (focus) shell.toggle.focus({ preventScroll: true })
}
function syncViews() {
  const view = views.find(v => v.value === currentView())
  shell.toggle.hidden = !home
  if (!home) return closeViews()
  shell.toggle.setAttribute("aria-label", `主题，当前为${view.label}`)
  for (const item of shell.menu.querySelectorAll("[data-view]")) {
    item.setAttribute("aria-pressed", String(item.dataset.view === view.value))
  }
  shell.follow.hidden = !viewChoice
}
function chooseView(value) {
  const r = home
  if (!r) return
  closeViews(true)
  const prev = currentView()
  viewChoice = value
  try {
    if (value) localStorage.setItem("kerf-view", value)
    else localStorage.removeItem("kerf-view")
  } catch { /* the in-memory selection still applies */ }
  syncViews()
  const section = document.getElementById("nodes")
  const sectionTop = section.getBoundingClientRect().top
  const atTop = sectionTop > 90
  if (prev !== currentView()) {
    // Keep the header, terminal, filters, statistics and stream mounted.
    const inResults = r.results.getBoundingClientRect().top < 50
    const old = r.list.getBoundingClientRect().top
    const near = old < 50 ? Array.from(r.list.children).find(el =>
      el.__nodeId != null && el.getBoundingClientRect().bottom > 80) : null
    const anchor = near && { id: near.__nodeId, top: Math.max(60, nodeTop(near)) }
    const scroll = scrollY
    mountResults(r)
    r.quiet = true
    updateHome()
    if (anchor && currentView() !== "map") restoreHome(scroll, anchor)
    else if (inResults) r.results.scrollIntoView({ behavior: "instant" })
    else if (!atTop) {
      // Moving the overview map changes the height above the summary. Account
      // for any scroll anchoring the browser has already done.
      // A fractional negative scrollBy can drift a pixel on every round trip.
      const shift = Math.round(section.getBoundingClientRect().top - sectionTop)
      if (shift) window.scrollBy({ top: shift, behavior: "instant" })
    }
  }
  if (atTop) section.scrollIntoView({ behavior: "instant" })
}
function buildViews() {
  shell.shield = h("div", { class: "view-shield", hidden: true, "aria-hidden": true, on: { click: () => closeViews() } })
  shell.toggle = h("button", { type: "button", class: "icon-btn", id: "view-toggle", hidden: true, title: "主题",
    "aria-expanded": "false", "aria-controls": "view-options", on: { click: (e) => {
      if (!shell.menu.hidden) return closeViews()
      shell.shield.hidden = false
      shell.menu.hidden = false
      shell.toggle.setAttribute("aria-expanded", "true")
      if (!e.detail) shell.menu.querySelector('[aria-pressed="true"]').focus({ preventScroll: true })
    } } }, ICONS.views())
  shell.follow = h("button", { type: "button", class: "view-default", text: "跟随站点设置", on: { click: () => chooseView(null) } })
  shell.menu = h("div", { id: "view-options", role: "group", "aria-label": "节点视图", hidden: true },
    views.map(v => h("button", { type: "button", "data-view": v.value,
      on: { click: () => chooseView(v.value) } }, viewIcon(v.value), v.label)), shell.follow)
  const away = e => {
    if (!shell.menu.hidden && e.target !== shell.shield && !shell.menu.contains(e.target) && !shell.toggle.contains(e.target)) closeViews()
  }
  document.addEventListener("pointerdown", away)
  document.addEventListener("focusin", away)
  document.addEventListener("keydown", e => {
    if (shell.menu.hidden) return
    if (e.key === "Escape") { e.preventDefault(); closeViews(true); return }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    e.preventDefault()
    const buttons = [...shell.menu.querySelectorAll("button:not([hidden])")]
    const i = buttons.indexOf(document.activeElement)
    buttons[(i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus()
  })
}
function buildShell() {
  const app = document.getElementById("app")
  const loading = app.querySelector(".loading")
  clear(app)
  shell.siteName = h("span", { text: "Monitor" })
  shell.admin = h("a", { class: "btn btn-primary btn-sm", href: "/admin/", text: "登录" })
  shell.banner = h("div", { class: "banner", role: "status", hidden: true })
  shell.main = h("main", { id: "main" }, loading)
  shell.footText = h("span", { class: "note", hidden: true })
  shell.footYear = h("span")
  buildViews()

  app.append(
    h("header", { class: "top", id: "top" },
      h("div", { class: "wrap" },
        h("a", { class: "brand", href: "/", "data-route": true, "aria-label": "首页" },
          h("img", { src: ICON_HREF || "/favicon.svg", alt: "", width: 28, height: 28 }), shell.siteName),
        h("div", { class: "right" }, shell.toggle,
          h("button", { class: "icon-btn", type: "button", "aria-label": "切换深浅色", title: "切换深浅色", on: { click: toggleTheme } },
            ICONS.moon(), ICONS.sun()), shell.admin), shell.menu)),
    shell.shield, shell.banner,
    shell.main,
    h("footer", { class: "foot" },
      h("div", { class: "wrap foot-in" }, shell.footText, h("span", { class: "copy" }, "© ", shell.footYear))))
}

function updateShell() {
  const name = state.me?.site_name || "Monitor"
  setText(shell.siteName, name)
  setText(shell.footYear, `${new Date().getFullYear()} ${name}`)
  setText(shell.admin, state.me?.authed ? "管理" : "登录")
  const ft = state.config.footer_text
  shell.footText.hidden = !ft
  setText(shell.footText, ft || "")
  shell.banner.hidden = !state.error
  if (state.error) {
    shell.banner.replaceChildren(h("span", { text: state.error }),
      h("button", { type: "button", class: "btn btn-ghost btn-sm", text: "重试", on: { click: () => shell.retry() } }))
  } else clear(shell.banner)
}

/* ════════════════════════ home ════════════════════════ */

let home = null      // refs while the home page is mounted
let quietHome = false

function renderHome() {
  clear(shell.main)
  const c = state.config
  const r = (home = { cards: new Map(), rows: new Map(), groupsKey: null, quiet: quietHome })
  const still = swapping || quietHome
  const restorePosition = quietHome
  quietHome = false
  syncViews()

  r.title = h("h1", { class: entry("display xl reveal", still) })
  r.chip = h("div", { class: entry("chip reveal reveal-3", still) })
  r.notice = c.notice
    ? h("div", { class: entry("notice reveal", still) }, h("span", { class: "tag", text: "公告" }), h("span", { class: "txt", text: c.notice }))
    : null

  r.overviewMap = c.show_map ? h("div", { class: entry("wrap reveal reveal-3", still) }) : null

  // terminal report
  r.termTitle = h("span")
  r.termCmdText = h("span")
  r.termCmd = h("div", { class: "cmd line" }, r.termCmdText)
  r.termHost = h("div", { class: "line" })
  r.termRows = h("div", { class: "term-rows" })
  const refreshIcon = s("svg", { viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke: "currentColor",
    "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true },
    s("path", { d: "M20 4v6h-6M20 10a8 8 0 1 0-2 7.5" }))
  r.sync = {
    status: h("span", { role: "status" }),
    time: h("span"),
    button: h("button", { type: "button", "aria-label": "刷新节点数据",
      on: { click: () => {
        if (motionOK()) refreshIcon.animate?.([{ transform: "rotate(0)" }, { transform: "rotate(1turn)" }],
          { duration: 520, easing: "ease-in-out" })
        syncInfo.refresh()
      } } }, "刷新", refreshIcon),
  }
  r.sync.el = h("div", { class: "kerf-sync" }, r.sync.status, r.sync.time, r.sync.button)
  r.termOut = h("div", { class: "term-out", role: "status", hidden: true })
  r.termIn = h("input", { type: "text", class: "term-input", "aria-label": "终端命令", placeholder: "help",
    autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "go", maxlength: 60 })
  r.say = (out) => {
    r.termOut.hidden = !out
    // one line is a comment; several are a listing, printed as they are
    setText(r.termOut, !out ? "" : out.includes("\n") ? out : `# ${out}`)
  }
  r.diffBox = h("div", { class: "panel narrow diff", hidden: true })
  r.charts = []
  let recall = termHistory.length
  r.termIn.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { r.termIn.blur(); return }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
    e.preventDefault()
    recall = Math.max(0, Math.min(termHistory.length, recall + (e.key === "ArrowUp" ? -1 : 1)))
    r.termIn.value = termHistory[recall] ?? ""
  })
  const prompt = c.terminal_input
    ? h("form", { class: "term-in", on: { submit: (e) => {
      e.preventDefault()
      const line = r.termIn.value.trim()
      if (line && termHistory[termHistory.length - 1] !== line) termHistory.push(line)
      recall = termHistory.length
      r.termIn.value = ""
      r.say(runCommand(line, r))
      updateHome()
    } } }, h("span", { class: "ps", "aria-hidden": true, text: "$" }), r.termIn)
    : null
  const term = c.show_terminal
    ? h("div", { class: entry("wrap reveal reveal-4", still) },
      h("div", { class: "term narrow", "aria-label": "实时报告" },
        h("div", { class: "term-bar", "aria-hidden": true }, h("i"), h("i"), h("i"), r.termTitle),
        r.termCmd, r.termHost, r.termRows, prompt, r.termOut, r.sync.el),
      r.diffBox)
    : h("div", { class: entry("wrap reveal reveal-4", still) }, h("div", { class: "narrow" }, r.sync.el))
  if (c.show_terminal) typeCommand(r)

  r.tabs = h("div", { class: "tabs", hidden: true })
  r.results = h("div", { id: "node-results" })
  mountResults(r, still)
  r.empty = h("div", { class: "empty", hidden: true, text: "这里还没有节点" })
  r.sectionLede = h("p", { class: "lede" })

  append(shell.main, [
    h("section", { class: "hero", id: "overview" },
      h("div", { class: "wrap stack" },
        r.notice,
        r.title,
        c.hero_subtitle ? h("p", { class: entry("lede reveal reveal-2", still), text: c.hero_subtitle }) : null,
        r.chip)),
    r.overviewMap,
    term,
    h("section", { class: "section", id: "nodes" },
      h("div", { class: "wrap" },
        h("div", { class: "section-head" }, h("h2", { class: "h2", text: "节点" }), r.sectionLede),
        r.tabs,
        homeSummary(r),
        r.results, r.empty))])

  updateHome()
  if (!restorePosition && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" })
}

function mountResults(r, still = false) {
  for (const group of [r.rows, r.cards]) {
    for (const item of group.values()) item.destroy()
    group.clear()
  }
  const mode = currentView()
  const rows = mode === "list" || mode === "map" || mode === "table"
  r.items = rows ? r.rows : r.cards
  r.make = ({ cards: makeCard, list: makeRow, rings: makeRing, table: makeTableRow, map: makeRow })[mode]
  r.skel = state.nodes ? null : Array.from({ length: 6 }, () => skeleton(rows))
  r.tableHead = mode === "table" ? makeTableHead() : null
  r.list = h("div", { class: mode === "table" ? "nodes-table" : rows ? "rows" : mode === "rings" ? "grid rings" : "grid" },
    r.tableHead, r.skel)
  if (r.tableHead) r.list.addEventListener("scroll", e => {
    e.currentTarget.classList.toggle("scrolled", e.currentTarget.scrollLeft > 1)
  }, { passive: true })
  r.results.dataset.layout = mode
  r.results.replaceChildren()
  // The overview and the map view share one interactive map and its markers.
  // Move it only when its destination changes, so other views keep their animation.
  const mapView = mode === "map"
  if (r.overviewMap) r.overviewMap.hidden = mapView
  if (mapView || r.overviewMap) r.map ??= buildMap(still)
  else r.map = null
  r.regions = null
  if (mapView) {
    r.regions = h("div", { class: "regions", role: "group", "aria-label": "按地区筛选" })
    r.results.append(h("div", { class: "node-map" }, r.map.el, r.regions))
    r.regionKey = null
  } else if (r.overviewMap && !r.overviewMap.firstChild) {
    r.overviewMap.append(r.map.el)
  }
  r.clearFilters = h("button", { class: "clear-filters", type: "button",
    on: { click: () => { state.country = null; state.query = ""; updateHome() } } })
  r.results.append(r.clearFilters, r.list)
}
function updateRegions(r, nodes) {
  const counts = new Map()
  for (const n of nodes) {
    const code = cc(n)
    if (code) counts.set(code, (counts.get(code) || 0) + 1)
  }
  if (state.country && !counts.has(state.country)) state.country = null
  r.map?.update(nodes)
  if (r.regions) {
    const key = JSON.stringify([...counts])
    if (key !== r.regionKey) {
      r.regionKey = key
      r.regions.replaceChildren(...[...counts].map(([code, count]) =>
        h("button", { type: "button", "data-region": code, on: { click: () => {
          state.country = state.country === code ? null : code
          updateHome()
        } } }, flag(code), state.config.country_style === "text" ? null : code, h("small", { text: String(count) }))))
    }
    for (const button of r.regions.children) button.setAttribute("aria-pressed", String(button.dataset.region === state.country))
    r.regions.hidden = !counts.size
  }
  r.clearFilters.hidden = !state.country && !state.query
  setText(r.clearFilters, [state.country, state.query].filter(Boolean).join(" · ") + "  × 清除筛选")
}
function updateHome() {
  const r = home
  if (!r) return
  const c = state.config
  const all = state.nodes ?? []
  const site = state.me?.site_name || "Monitor"
  setText(r.title, c.hero_title || site)

  // group tabs — rebuilt only when the set of groups changes
  const groups = groupsOf(all)
  const hasUngrouped = groups.length > 0 && all.some((n) => !(n.group ?? ""))
  if (state.group && !(state.group.name === "" ? hasUngrouped : groups.includes(state.group.name))) state.group = null
  const key = JSON.stringify([groups, hasUngrouped])
  if (key !== r.groupsKey) {
    r.groupsKey = key
    clear(r.tabs)
    r.tabs.hidden = groups.length === 0
    r.tabCount = new Map()
    r.alignGroups = r.strip = r.regroupScroll = null
    if (groups.length) {
      const tab = (label, sel) => {
        const count = h("span", { class: "count" })
        r.tabCount.set(sel === null ? null : sel.name, count)
        const pressed = sel === null ? state.group === null : state.group?.name === sel.name
        return h("button", { class: "tab", type: "button", "aria-pressed": pressed ? "true" : "false", "data-sel": sel === null ? "\u0000all" : sel.name,
          on: { click: () => { state.group = sel; r.regroup = true; updateHome() } } }, h("span", { text: label }), count)
      }
      r.pill = h("i", { class: "tab-pill", "aria-hidden": true })
      const strip = h("div", { class: "tabs-in", role: "group", "aria-label": "分组" }, r.pill,
        tab("全部", null),
        groups.map((g) => tab(g, { name: g })),
        hasUngrouped ? tab("未分组", { name: "" }) : null)
      r.tabs.append(strip)
      r.strip = strip
      const edges = () => {
        const max = strip.scrollWidth - strip.clientWidth
        strip.classList.toggle("fade-l", strip.scrollLeft > 2)
        strip.classList.toggle("fade-r", strip.scrollLeft < max - 2)
      }
      strip.addEventListener("scroll", edges, { passive: true })
      r.alignGroups = (recenter = false) => {
        if (!strip.isConnected) return
        const on = strip.querySelector('[aria-pressed="true"]')
        if (!on) return
        r.pill.style.width = `${on.offsetWidth}px`
        r.pill.style.transform = `translateX(${on.offsetLeft - 4}px)`
        if ((recenter || r.regroupScroll !== on.dataset.sel) && strip.scrollWidth > strip.clientWidth) {
          strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2,
            behavior: !recenter && r.regroupScroll && motionOK() ? "smooth" : "instant" })
        }
        r.regroupScroll = on.dataset.sel
        edges()
      }
    }
  }
  if (r.strip) {
    const want = state.group === null ? "\u0000all" : state.group.name
    for (const b of r.strip.querySelectorAll(".tab")) {
      const pressed = b.dataset.sel === want
      b.setAttribute("aria-pressed", pressed ? "true" : "false")
    }
    requestAnimationFrame(() => r.alignGroups?.())
  }
  if (r.tabCount) {
    for (const [name, el] of r.tabCount) {
      const n = name === null ? all.length : all.filter((x) => (x.group ?? "") === name).length
      setText(el, String(n))
    }
  }

  const nodes = inGroup(all)
  const sum = summarize(nodes)
  updateRegions(r, nodes)

  // hero chip: "12 在线 · 2 离线 — [flags]"; rebuilt only when it changes
  const countries = [...new Set(nodes.map(cc).filter(Boolean))]
  const room = innerWidth < 640 ? 5 : 8
  const chipKey = state.nodes ? JSON.stringify([sum.online, sum.offline, countries.slice(0, room), countries.length, state.config.country_style]) : "wait"
  if (chipKey !== r.chipKey) {
    r.chipKey = chipKey
    clear(r.chip)
    if (state.nodes) {
      append(r.chip, [
        h("b", { text: `${sum.online} 在线` }),
        sum.offline ? [h("span", { class: "sep", text: "·" }), h("b", { text: `${sum.offline} 离线` })] : null,
        countries.length ? [h("span", { class: "sep", text: "—" }),
          countryList(countries.slice(0, room)),
          countries.length > room ? h("span", { class: "more", text: `+${countries.length - room}` }) : null] : null])
    } else {
      r.chip.append(h("span", { text: "正在连接…" }))
    }
  }

  // section copy
  const found = state.query || state.country ? arrange(nodes).length : null
  setText(r.sectionLede, !state.nodes ? "正在连接…" : found != null ? `${[state.country, state.query && `grep ${state.query}`].filter(Boolean).join(" · ")} · ${found} / ${sum.total} 个节点`
    : state.group ? `${state.group.name || "未分组"} · ${sum.total} 个节点`
    : `${sum.total} 个节点${groups.length ? ` · ${groups.length} 个分组` : ""}`)

  updateSummary(r.stats, sum)
  updateSync()

  const shown = arrange(nodes)

  // terminal report
  if (c.show_terminal) updateTerminal(r, shown, sum, site)

  // node list (keyed, updated in place)
  const list = r.items
  const make = r.make
  const seen = new Set()
  const regroup = r.regroup
  r.regroup = false
  if (state.nodes && r.skel) { for (const el of r.skel) el.remove(); r.skel = null }
  let fresh = 0
  shown.forEach((n, i) => {
    seen.add(n.id)
    let item = list.get(n.id)
    if (!item) {
      item = make(n)
      list.set(n.id, item)
      if (!r.quiet) enter(item.el, fresh++)
      item.update(n)
      // an item scrolled into view catches up with the newest data
      item.el.__show = () => { if (item.pending) { const p = item.pending; item.pending = null; item.update(p) } }
    } else {
      if (regroup) enter(item.el, i)
      // off screen, the newest data waits: with hundreds of nodes, updating
      // only what can be seen is most of the work saved
      if (!seenObserver || onScreen.has(n.id)) { item.pending = null; item.update(n) } else item.pending = n
    }
    place(r.list, item.el, i + (r.tableHead ? 1 : 0))
  })
  for (const [id, item] of list) if (!seen.has(id)) { item.destroy?.(); item.el.remove(); list.delete(id) }
  if (state.nodes) r.quiet = false
  r.empty.hidden = !state.nodes || shown.length > 0
  setText(r.empty, (state.query || state.country) && nodes.length ? "没有匹配的节点" : "这里还没有节点")
}

/** A placeholder with the outline of a row or a card, shown while the nodes load. */
function skeleton(row) {
  const bar = (cls) => h("b", { class: `sk ${cls}` })
  return row
    ? h("div", { class: "row skel", "aria-hidden": true },
      h("div", { class: "who" }, bar("w-name"), bar("w-sub")), h("div", { class: "os" }), bar("w-lanes"), bar("w-net"), h("span", { class: "go" }))
    : h("div", { class: "card skel", "aria-hidden": true }, bar("w-name"), bar("w-price"), bar("w-btn"), bar("w-line"), bar("w-line"), bar("w-line"))
}

/* ── the terminal's input line ── */

const SORT_NAMES = ["cpu", "mem", "disk", "speed", "traffic", "expiry", "name"]
const termHistory = []
// "/" puts the cursor in the terminal, as it does in a pager or a search box
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || !home?.termIn?.isConnected) return
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable) return
  e.preventDefault()
  home.termIn.focus({ preventScroll: true })
  home.termIn.scrollIntoView({ block: "center", behavior: motionOK() ? "smooth" : "auto" })
})

const HELP = [
  ["sort cpu|mem|disk|speed|traffic|expiry|name", "排序"],
  ["grep 关键字", "筛选节点"],
  ["top 行数", "报告的行数"],
  ["ping 关键字", "看这些节点的延迟"],
  ["diff 节点A 节点B", "对比两台的延迟"],
  ["neofetch · theme · clear", ""],
].map(([c, d]) => (d ? `${c}  — ${d}` : c)).join("\n")

// plain ASCII: block characters fall back to a wider font on some phones and
// push the columns out of line
const LOGO = ["|   /", "|  / ", "| /  ", "| \\  ", "|  \\ ", "|   \\"]
function neofetch() {
  const all = state.nodes ?? []
  const sum = summarize(all)
  const info = [
    `${state.me?.authed ? "admin" : "guest"}@${location.host}`,
    `theme   ${manifest.name} ${manifest.version}`,
    `nodes   ${sum.total} (${sum.online} online)`,
    `regions ${new Set(all.map(cc).filter(Boolean)).size}`,
    `speed   ↓ ${rate(sum.rx)}  ↑ ${rate(sum.tx)}`,
    `month   ${bytes(sum.month)}`,
  ]
  return info.map((t, i) => `${LOGO[i]}   ${t}`).join("\n")
}

/** The terminal may explicitly request nodes outside the visible list. */
function pingReport(q, r, start = true) {
  const found = (state.nodes ?? []).filter((n) => matches(n, q))
  if (!found.length) return `ping: 没有匹配 ${q} 的节点`
  if (start) {
    r.pingQuery = q
    r.pingIds = new Set(found.slice(0, 8).filter(n => n.online).map(n => n.id))
    for (const id of r.pingIds) wantPing(id, true)
  }
  const lines = found.slice(0, 8).map((n) => {
    if (!n.online) return `${n.name}  offline`
    const cached = pingCache.get(n.id)
    if (cached?.loading || pingQueue.includes(n.id)) return `${n.name}  正在获取…`
    const rows = cached?.rows
    if (!rows || cached.failed) return `${n.name}  获取失败，请重试`
    if (!rows.length) return `${n.name}  没有延迟监控`
    return `${n.name}  ${rows.slice(0, 4).map((x) => `${probeShort(x.name)} ${x.last == null ? "超时" : `${Math.round(x.last)}ms`}`).join("  ")}`
  })
  if (found.length > 8) lines.push(`… 还有 ${found.length - 8} 个`)
  if (![...r.pingIds].some(id => pingCache.get(id)?.loading || pingQueue.includes(id))) r.pingIds = null
  return lines.length === 1 ? lines[0] : lines.join("\n")
}

/** Two nodes' latency on one chart, each as the mean of its lines. */
function diffNodes(arg, r) {
  const names = arg.split(/\s+(?:vs\.?\s+)?/i).filter(Boolean)
  if (names.length !== 2) return "diff: 需要两个节点名，例如 diff tokyo aws"
  const pick = names.map((q) => (state.nodes ?? []).find((n) => String(n.name).toLowerCase() === q.toLowerCase()) || (state.nodes ?? []).find((n) => matches(n, q.toLowerCase())))
  if (!pick[0] || !pick[1]) return `diff: 找不到 ${names[pick[0] ? 1 : 0]}`
  if (pick[0].id === pick[1].id) return "diff: 这是同一个节点"
  const hours = 6
  closeDiff(r)
  const controller = r.diffRequest = new AbortController()
  Promise.all(pick.map((n) => api(`/nodes/${encodeURIComponent(n.id)}/metrics?hours=${hours}&points=360&series=ping`, { signal: controller.signal })))
    .then((res) => {
      if (home !== r || controller.signal.aborted) return
      const series = res.map((d, i) => {
        // per timestamp, the mean of the lines that answered
        const at = new Map()
        for (const p of Array.isArray(d?.ping) ? d.ping : []) {
          if (!p || !isNum(p.ts) || typeof p.latency !== "number") continue
          const c = at.get(p.ts) || [0, 0]
          c[0] += p.latency; c[1]++
          at.set(p.ts, c)
        }
        const pts = [...at].sort((a, b) => a[0] - b[0]).map(([ts, [sum, n]]) => [ts * 1000, sum / n])
        return { name: pick[i].name, color: i ? "var(--term-red)" : "var(--accent)", pts,
          gap: medianStep(pts.map((p) => p[0] / 1000)) * 3 * 1000, avg: avg(pts.map((p) => p[1])) }
      })
      if (series.some((x) => !x.pts.length)) { r.say(`diff: ${series.find((x) => !x.pts.length).name} 没有延迟数据`); return }
      const c = chart({ label: "平均延迟", current: "", fmt: (v) => `${Math.round(v)} ms`, tipFmt: (v) => `${Math.round(v)} ms`, series })
      r.charts = [c]
      r.diffBox.replaceChildren(
        h("div", { class: "panel-head" },
          h("span", { class: "panel-title", text: "延迟对比" }),
          h("button", { type: "button", class: "diff-close", "aria-label": "关闭对比", text: "×", on: { click: () => closeDiff(r) } })),
        c.el,
        h("div", { class: "legend" }, series.map((x) => h("span", null, h("i", { style: { background: x.color } }), x.name, h("em", { text: `${Math.round(x.avg)} ms` })))),
        h("p", { class: "diff-note", text: `最近 ${hours} 小时，每台取各线路的平均值` }))
      r.diffBox.hidden = false
      const d = series[0].avg - series[1].avg
      r.say(Math.abs(d) < 1 ? "两台差不多" : `${series[d < 0 ? 0 : 1].name} 平均快 ${Math.round(Math.abs(d))} ms`)
    })
    .catch((e) => { if (home === r && !controller.signal.aborted) r.say(`diff: ${e.message}`) })
  return "正在对比…"
}
function closeDiff(r) {
  r.diffRequest?.abort()
  for (const chart of r.charts) chart.destroy()
  r.diffBox.hidden = true
  r.diffBox.replaceChildren()
  r.charts = []
}

/** Runs one line typed into the terminal; returns what it prints, if anything. */
function runCommand(line, r) {
  r.pingIds = null
  r.diffRequest?.abort()
  const [cmd = "", ...rest] = line.trim().split(/\s+/)
  const arg = rest.join(" ")
  switch (cmd.toLowerCase()) {
    case "": return ""
    case "help": case "?": case "man": return HELP
    case "neofetch": case "fastfetch": case "uname": return neofetch()
    case "ping": return arg ? pingReport(arg.toLowerCase(), r) : "ping: 后面跟节点名、国家或分组，例如 ping jp"
    case "diff": case "vs": return diffNodes(arg, r)
    case "sort": {
      const k = arg.toLowerCase().replace(/^--?/, "")
      if (!k || k === "default" || k === "none") { state.sort = null; return "已恢复默认顺序" }
      if (!SORT_NAMES.includes(k)) return `sort: 不认识 ${arg}，可用 ${SORT_NAMES.join(" ")}`
      state.sort = k
      return `节点已按 ${k} 排序`
    }
    case "grep": case "find": case "search":
      state.query = arg.toLowerCase().replace(/^["']|["']$/g, "")
      return state.query ? `只显示包含 ${state.query} 的节点` : "已取消筛选"
    case "top": case "head": {
      const n = Number(arg.replace(/^-n?\s*/, ""))
      if (!Number.isInteger(n) || n < 1 || n > 20) return "top: 行数在 1 到 20 之间"
      state.termLimit = n
      return ""
    }
    case "theme": toggleTheme(); return ""
    case "clear": case "reset": case "ls":
      state.sort = null; state.query = ""; state.termLimit = null; state.country = null
      closeDiff(r)
      return ""
    case "whoami": return state.me?.authed ? "admin" : "guest"
    case "date": return new Date().toLocaleString()
    case "sudo": return "guest is not in the sudoers file. This incident will be reported."
    case "exit": case "quit": return "这里没有出口，试试 help"
    default: return `command not found: ${cmd}，试试 help`
  }
}

const termCommand = () => {
  const limit = state.termLimit ?? (Math.round(state.config.terminal_rows) || 5)
  return `monitor top --sort ${state.sort || "speed"} --limit ${limit}${state.country ? ` --country ${state.country}` : ""}${state.query ? ` | grep ${state.query}` : ""}`
}

// The command is typed out once per visit, the first time the terminal shows.
let typedOnce = false
function typeCommand(r) {
  if (typedOnce || !motionOK()) { typedOnce = true; return }
  typedOnce = true
  const text = termCommand()
  const caret = h("i", { class: "caret", "aria-hidden": true })
  r.typing = true
  r.termCmdText.textContent = ""
  r.termCmd.append(caret)
  r.termCmd.setAttribute("aria-label", text)
  let i = 0
  const step = () => {
    if (home !== r) return
    r.termCmdText.textContent = text.slice(0, ++i)
    if (i < text.length) setTimeout(step, 22 + Math.random() * 38)
    else setTimeout(() => { r.typing = false; caret.remove(); r.termCmd.removeAttribute("aria-label") }, 900)
  }
  setTimeout(step, 520)
}

/* ── dot-matrix world map: land as one dotted path, a marker per country ── */

const MAP_AT = (() => {
  const at = new Map()
  for (const item of MAP.places.split(";")) {
    const [x, y] = item.slice(2).split(",").map(Number)
    at.set(item.slice(0, 2), [x, y])
  }
  return at
})()
function buildMap(still) {
  const { cols, rows, land } = MAP
  // every land cell is a zero-length stroke with round caps: one element, 900 dots
  let d = ""
  for (let i = 0; i < cols * rows; i++) {
    if ((parseInt(land[i >> 2], 16) >> (3 - (i & 3))) & 1) d += `M${(i % cols) + 0.5} ${Math.floor(i / cols) + 0.5}h0`
  }
  const marks = s("g")
  const svgEl = s("svg", { class: "map", viewBox: `0 0 ${cols} ${rows}`, role: "img" },
    s("path", { class: "land", d }), marks)
  let key = ""
  return {
    el: svgEl,
    update(nodes) {
      const by = new Map()
      for (const n of nodes) {
        const code = cc(n)
        if (!MAP_AT.has(code)) continue
        const c = by.get(code) || { on: 0, all: 0 }
        c.all++
        if (n.online) c.on++
        by.set(code, c)
      }
      const next = JSON.stringify([[...by], state.country])
      if (next === key) return
      const first = key === "" && !still
      key = next
      clear(marks)
      svgEl.setAttribute("aria-label", by.size ? `节点分布在 ${by.size} 个国家和地区` : "世界地图")
      let i = 0
      for (const [code, c] of by) {
        const [x, y] = MAP_AT.get(code)
        // on the grid, like the land around it
        const cx = Math.min(cols - 0.5, Math.floor(x) + 0.5), cy = Math.min(rows - 0.5, Math.max(0.5, Math.floor(y) + 0.5))
        const picked = state.country === code
        const pick = () => { state.country = picked ? null : code; updateHome() }
        const g = s("g", { class: `mark ${c.on ? "on" : "off"}${first ? " pop" : ""}${picked ? " sel" : ""}${state.country && !picked ? " dim" : ""}`,
          style: first ? `animation-delay:${400 + i++ * 70}ms` : null, role: "button", tabindex: 0, "aria-pressed": String(picked),
          on: { click: pick, keydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick() } } } },
          s("circle", { class: "hit", cx, cy, r: 2.4 }),
          s("circle", { class: "glow", cx, cy, r: picked ? 2.1 : 1.5 }), s("circle", { class: "pin", cx, cy, r: picked ? 0.8 : 0.62 }))
        g.append(s("title", null, `${code} · ${c.on} 在线${c.all > c.on ? ` · ${c.all - c.on} 离线` : ""} · 点击${picked ? "取消" : "只看这里"}`))
        marks.append(g)
      }
    },
  }
}

function updateTerminal(r, nodes, sum, site) {
  const limit = state.termLimit ?? (Math.round(state.config.terminal_rows) || 5)
  setText(r.termTitle, `monitor — ${site}`)
  if (!r.typing) setText(r.termCmdText, termCommand())
  setText(r.termHost, `HOST: ${location.host}  (${state.nodes ? `${sum.online} online · ${sum.total} nodes` : "connecting…"})`)
  const load = (n) => (n.online && n.metrics ? n.metrics.net_rx + n.metrics.net_tx : -1)
  // `nodes` arrives searched, and sorted when a sort was asked for
  const top = (state.sort ? nodes : [...nodes].sort((a, b) => load(b) - load(a))).slice(0, limit)
  if (!r.termCells || r.termCells.length !== top.length) {
    clear(r.termRows)
    r.termCells = top.map((_, i) => {
      const cell = (cls, label) => {
        const v = h("span")
        const el = h("span", { class: cls }, label ? h("span", { class: "lo", text: label }) : null, v)
        return { el, v }
      }
      const row = { name: h("span"), code: h("small"), cpu: cell("v", "cpu "), mem: cell("v wide", "mem "), rx: cell("v", "↓"), tx: cell("v wide", "↑") }
      row.link = h("a", { class: "nm", "data-route": true }, row.name, row.code)
      r.termRows.append(h("span", { class: "n", text: `${i + 1}.` }), row.link,
        row.cpu.el, row.mem.el, row.rx.el, row.tx.el)
      return row
    })
  }
  top.forEach((n, i) => {
    const m = n.online ? n.metrics : null
    const row = r.termCells[i]
    row.link.setAttribute("href", `/node/${encodeURIComponent(n.id)}`)
    setText(row.name, n.name)
    setText(row.code, cc(n))
    row.code.hidden = !cc(n)
    row.cpu.el.classList.toggle("off", !m)
    row.cpu.el.firstChild.hidden = !m
    setText(row.cpu.v, m ? pct(m.cpu) : n.online ? n.invalidMetrics ? "不可用" : "等待上报" : "离线")
    for (const [c, t] of [[row.mem, m ? pct(ratio(m.mem_used, m.mem_total), 0) : ""], [row.rx, m ? rateShort(m.net_rx) : ""], [row.tx, m ? rateShort(m.net_tx) : ""]]) {
      c.el.firstChild.hidden = !m
      setText(c.v, t)
    }
  })
}

/* ── one node as a pricing-style card ── */

function meterRow(label) {
  const bar = h("i")
  const v = h("span", { class: "v" })
  return { el: h("div", { class: "meter" }, h("span", { class: "k", text: label }), h("div", { class: "bar" }, bar), v), bar, v }
}
function setMeter(m, p, text) {
  const w = p == null ? 0 : Math.max(0, Math.min(100, p))
  m.bar.style.width = `${w}%`
  m.bar.classList.toggle("hot", w >= 90)
  setText(m.v, text ?? (p == null ? "—" : pct(p, 0)))
}

/* ── latency: the last hour of each probe, fetched only for nodes on screen,
   three requests at a time ── */

// The hub holds probe results in memory and files a minute's worth when the
// first frame of the next minute arrives, a second or two past the boundary;
// the history API serves only filed minutes. So a reading is stale once the
// clock passes :03 of a new minute, and fetching then gets the minute just
// filed. Should that minute still be missing, one retry follows 6 s later.
const PING_PHASE = 3_000
const minuteMark = (t) => Math.floor((t - PING_PHASE) / 60_000)
const pingStale = (c, now) => !c || minuteMark(now) > minuteMark(c.at) || (c.retryAt && now >= c.retryAt)
const pingCache = new Map()        // node id → { at, rows | null }
const pingWatch = new Map()        // node id → re-render callback
const pingQueue = []
let pingActive = 0
const onScreen = new Set()

function summarizePing(d) {
  const ping = Array.isArray(d?.ping) ? d.ping.filter((p) => p && isNum(p.ts)) : []
  if (!ping.length) return []
  const probes = d.probes && typeof d.probes === "object" ? d.probes : {}
  const loss = d.loss && typeof d.loss === "object" ? d.loss : null
  // in the order the operator arranged the probes
  return [...new Set(ping.map((p) => p.task_id))].map((id) => {
    const vals = ping.filter((p) => p.task_id === id).map((p) => (isNum(p.latency) ? p.latency : null))
    // A timeout in the latest bucket supersedes the previous good reading.
    const last = vals[vals.length - 1]
    return { id, name: String(probes[id] ?? `探测 ${id}`), vals, last, loss: loss ? Number(loss[id]) || 0 : null }
  })
}

function wantPing(id, requested = false) {
  const c = pingCache.get(id)
  if (!pingStale(c, Date.now()) && !(requested && c?.failed)) return
  if (pingQueue.includes(id) || c?.loading) return
  pingQueue.push(id)
  pumpPing()
}
document.addEventListener("visibilitychange", pumpPing)
function pumpPing() {
  while (!document.hidden && pingActive < 3 && pingQueue.length) {
    const id = pingQueue.shift()
    if (!onScreen.has(id) && !home?.pingIds?.has(id)) continue
    pingActive++
    const prev = pingCache.get(id)
    pingCache.set(id, { ...(prev || {}), loading: true, at: prev?.at ?? 0 })
    api(`/nodes/${encodeURIComponent(id)}/metrics?hours=1&points=60&series=ping`)
      .then((d) => {
        const now = Date.now()
        // newest minute in the answer against the minute that should be filed by now
        let newest = 0
        for (const p of Array.isArray(d?.ping) ? d.ping : []) if (isNum(p?.ts) && p.ts > newest) newest = p.ts
        const due = (Math.floor(now / 60_000) - 1) * 60
        const retried = prev?.retried === minuteMark(now)
        const retryAt = newest && newest < due && !retried ? now + 6_000 : 0
        pingCache.set(id, { at: now, rows: summarizePing(d), retryAt, retried: retryAt ? minuteMark(now) : prev?.retried })
      })
      // keep what was shown; the next minute tries again
      .catch(() => pingCache.set(id, { at: Date.now(), rows: prev?.rows ?? null, failed: true }))
      .finally(() => {
        pingActive--
        pingWatch.get(id)?.()
        if (home?.pingIds?.has(id)) home.say(pingReport(home.pingQuery, home, false))
        pumpPing()
      })
  }
}

const seenObserver = typeof IntersectionObserver === "function"
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.target.isConnected) continue
      const id = e.target.__nodeId
      if (e.isIntersecting) { onScreen.add(id); e.target.__show?.(); if (e.target.__wantsPing?.()) wantPing(id) }
      else onScreen.delete(id)
    }
  }, { rootMargin: "200px 0px" })
  : null

/**
 * A latency trend drawn small: averaged into at most 28 points, lightly
 * smoothed, a soft fade beneath, a dot on the latest reading. Each line is
 * scaled to its own range, never narrower than 10 ms, so a steady link stays
 * flat instead of being magnified into noise. Timeouts mark the baseline red.
 */
let sparkSeq = 0
function sparkline(vals, { w = 64, h = 18, motion = null } = {}) {
  const animated = motion && !calm.matches
  const svg = s("svg", { class: `spark${animated ? ` ${motion}` : ""}`, viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none", "aria-hidden": true })
  // Keep the same track height on WebKit even with no drawable line.
  const wrap = document.createElement("span")
  wrap.className = "spark-w"
  wrap.append(svg)
  // bucket
  const N = Math.min(28, vals.length)
  if (N < 2) return wrap
  const bucket = []
  for (let i = 0; i < N; i++) {
    const part = vals.slice(Math.floor((i * vals.length) / N), Math.floor(((i + 1) * vals.length) / N))
    const nums = part.filter((v) => v != null)
    bucket.push(nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null)
  }
  // light smoothing, gaps kept
  const sm = bucket.map((v, i) => {
    if (v == null) return null
    const near = [bucket[i - 1], v, v, bucket[i + 1]].filter((x) => x != null)
    return near.reduce((a, b) => a + b, 0) / near.length
  })
  const nums = sm.filter((v) => v != null)
  if (nums.length < 2) return wrap
  let lo = Math.min(...nums), hi = Math.max(...nums)
  if (hi - lo < 10) { const mid = (hi + lo) / 2; lo = mid - 5; hi = mid + 5 }
  const pad = 2
  const X = (i) => (i / (N - 1)) * w
  const Y = (v) => h - pad - ((v - lo) / (hi - lo)) * (h - pad * 2)
  const clampY = (y) => Math.max(0.5, Math.min(h - 0.5, y))

  // runs of points between gaps, each drawn as a Catmull-Rom curve
  const runs = []
  let run = []
  sm.forEach((v, i) => {
    if (v == null) { if (run.length) runs.push(run); run = []; return }
    run.push([X(i), Y(v)])
  })
  if (run.length) runs.push(run)
  const curve = (p) => {
    let d = `M${p[0][0].toFixed(2)},${p[0][1].toFixed(2)}`
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[i - 1] || p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] || p2
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, clampY(p1[1] + (p2[1] - p0[1]) / 6)]
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, clampY(p2[1] - (p3[1] - p1[1]) / 6)]
      d += `C${c1[0].toFixed(2)},${c1[1].toFixed(2)} ${c2[0].toFixed(2)},${c2[1].toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`
    }
    return d
  }
  const id = `kf${++sparkSeq}`
  svg.append(s("defs", null, s("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 },
    s("stop", { offset: "0", "stop-color": "currentColor", "stop-opacity": ".14" }),
    s("stop", { offset: "1", "stop-color": "currentColor", "stop-opacity": "0" }))))
  for (const p of runs) {
    if (p.length < 2) continue
    const line = curve(p)
    svg.append(s("path", { class: "fill", d: `${line}L${p[p.length - 1][0].toFixed(2)},${h}L${p[0][0].toFixed(2)},${h}Z`, fill: `url(#${id})` }))
    svg.append(s("path", { class: "line", d: line }))
  }
  bucket.forEach((v, i) => {
    if (v == null) svg.append(s("path", { class: "miss", d: `M${X(i).toFixed(2)},${h - 3}V${h}` }))
  })
  const last = vals[vals.length - 1] == null ? null : sm[N - 1]
  if (animated) setTimeout(() => svg.classList.remove(motion), 1800)
  // The ring around the latest reading is an HTML element over the line, scaled
  // and faded: the compositor animates that without repainting the chart.
  // (`h` is the height here, so the elements are made by hand)
  if (last != null) {
    svg.append(s("path", { class: "dot", d: `M${X(N - 1).toFixed(2)},${Y(last).toFixed(2)}l0,0` }))
    const ring = document.createElement("i")
    ring.className = "halo"
    ring.style.top = `${((Y(last) / h) * 100).toFixed(1)}%`
    wrap.append(ring)
  }
  return wrap
}

/** The spec checklist under a card, shown when the operator turns it on. */
function feats(n) {
  const out = []
  const m = n.online ? n.metrics : null
  const memTotal = n.mem_total || m?.mem_total
  const diskTotal = n.disk_total || m?.disk_total
  if (n.cpu_cores > 0) out.push([`${n.cpu_cores} vCPU`, n.cpu_name ? ` (${cpuName(n.cpu_name)})` : ""])
  if (memTotal > 0) out.push([`${size(memTotal)} 内存`, diskTotal > 0 ? ` · ${size(diskTotal)} 磁盘` : ""])
  if (m) out.push([`↓ ${rate(m.net_rx)}`, `  ↑ ${rate(m.net_tx)}`])
  const used = monthUsed(n)
  if (n.traffic_limit > 0) out.push([`本期 ${trafficBytes(n, used)}`, ` / ${trafficBytes(n, n.traffic_limit).replace(/\.0+ /, " ")}`])
  else if (used > 0) out.push([`本期 ${trafficBytes(n, used)}`, " / ∞"])
  const os = [osName(n.os), n.arch, n.virt].filter(Boolean)
  if (os.length) out.push([os[0], os.length > 1 ? ` · ${os.slice(1).join(" · ")}` : ""])
  if (m) out.push([`运行 ${uptime(m.uptime)}`, ` · 负载 ${m.load.map((x) => x.toFixed(2)).join(" ")}`])
  const t = expiryText(expiryDays(n))
  if (t) out.push([t, ""])
  return out
}

// The ring view shares the card's data, links, probe cache and visibility settings.
function makeRing(node) { return makeCard(node, true) }

function ringMeter(label) {
  const circle = (cls) => s("circle", { class: cls, cx: 50, cy: 50, r: 44, pathLength: 100 })
  const arc = circle("arc")
  const v = h("span", { class: "v" })
  const el = h("div", { class: "ring-meter" },
    h("span", { class: "k", text: label }),
    s("svg", { viewBox: "0 0 100 100", "aria-hidden": true }, circle("track"), arc), v)
  return { el, arc, v }
}
function setRingMeter(m, p) {
  const fill = p == null ? 0 : Math.min(100, Math.max(0, p))
  m.arc.style.strokeDashoffset = String(100 - fill)
  m.arc.classList.toggle("hot", fill >= 90)
  setText(m.v, pct(p, 0))
}

function makeCard(node, rings = false) {
  const ref = {}
  ref.dot = h("i", { class: "dot" })
  ref.name = h("span", { class: "node-name" })
  ref.desc = h("p", { class: "card-desc" })
  ref.cc = h("span", { class: "card-cc" })
  ref.num = h("span", { class: "num" })
  ref.unit = h("span", { class: "unit" })
  ref.note = h("div", { class: "card-note", hidden: true })
  const meter = rings ? ringMeter : meterRow
  const paint = rings ? setRingMeter : setMeter
  ref.cpu = meter("CPU")
  ref.mem = meter("内存")
  ref.disk = meter("磁盘")
  ref.traffic = meterRow("流量")
  ref.meters = h("div", { class: "meters" }, ref.cpu.el, ref.mem.el, ref.disk.el, ref.traffic.el)
  ref.lat = h("div", { class: "lat", hidden: true })
  ref.feats = h("ul", { class: "feats", hidden: true })
  ref.link = h("a", { class: "btn btn-primary btn-block", href: `/node/${encodeURIComponent(node.id)}`, "data-route": true, text: "查看详情" })
  const el = h("article", { class: "card", tabindex: 0, role: "link", "aria-label": node.name },
    h("div", { class: "card-head" },
      h("div", { class: "t" }, h("div", { class: "card-name" }, ref.dot, ref.name), ref.desc),
      ref.cc),
    h("div", { class: "price" }, h("div", { class: "big", ref: (x) => (ref.big = x) }, ref.num, ref.unit), ref.note),
    ref.link, ref.meters, ref.lat, ref.feats)
  el.addEventListener("click", (e) => {
    if (e.target.closest("a") || getSelection()?.toString()) return
    go(`/node/${encodeURIComponent(node.id)}`, e.target.closest(".lat") ? "ping" : "metrics")
  })
  el.addEventListener("keydown", (e) => {
    if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(ref.link.getAttribute("href"), "metrics") }
  })

  let cur = node
  const wants = () => state.config.show_latency && cur.online
  el.__nodeId = node.id
  el.__nameEl = ref.name
  el.__wantsPing = wants
  seenObserver?.observe(el)
  if (!seenObserver) onScreen.add(node.id)

  let lastRows
  let featsKey = ""
  const drawLat = () => {
    const rows = wants() ? pingCache.get(cur.id)?.rows : null
    // A fresh probe fetch replaces the cached rows. Live metrics don't.
    if (rows === lastRows) return
    const drawn = !!lastRows?.length
    lastRows = rows
    ref.lat.hidden = !rows || rows.length === 0
    clear(ref.lat)
    if (!rows) return
    const MAX = 3
    for (const r of rows.slice(0, MAX)) {
      const lossCls = r.loss == null ? "loss" : r.loss >= 5 ? "loss bad" : r.loss >= 1 ? "loss warn" : "loss"
      ref.lat.append(h("div", { class: "lat-row" },
        h("span", { class: "nm", text: r.name }),
        sparkline(r.vals, { w: 160, h: 18, motion: drawn ? "shift" : "draw" }),
        h("span", { class: r.last == null ? "ms bad" : "ms", text: r.last == null ? "超时" : `${Math.round(r.last)} ms` }),
        h("span", { class: lossCls, title: "最近 1 小时丢包率",
          text: r.loss == null ? "" : lossText(r.loss) })))
    }
    if (rows.length > MAX) ref.lat.append(h("div", { class: "lat-more", text: `另有 ${rows.length - MAX} 条线路，在详情里查看` }))
  }
  pingWatch.set(node.id, drawLat)

  return {
    el,
    destroy() { seenObserver?.unobserve(el); onScreen.delete(node.id); pingWatch.delete(node.id) },
    update(n) {
      cur = n
      const c = state.config
      const m = n.online ? n.metrics : null
      ref.dot.className = `dot ${n.online ? (m ? "on" : "wait") : "off"}`
      setText(ref.name, n.name)
      el.setAttribute("aria-label", n.name)
      const desc = n.public_remark || ""
      ref.desc.hidden = !desc
      setText(ref.desc, desc)
      setFlag(ref.cc, cc(n))
      el.classList.toggle("is-off", !n.online)

      // the big figure is the price; without one the meters below say it all
      const priced = c.show_price && n.price > 0
      ref.big.hidden = !priced
      if (priced) {
        setText(ref.num, money(n.price, n.currency || "CNY"))
        setText(ref.unit, per(n.billing_cycle))
      }

      // one short status line under the price: offline time, a near or past expiry
      clear(ref.note)
      const notes = []
      if (!n.online) {
        const ago = sinceSeen(n)
        notes.push(["bad", ago == null ? "从未上报" : `离线 ${uptime(ago)}`])
      } else if (!m) notes.push(["warn", n.invalidMetrics ? "指标暂不可用" : "已连接，等待首次上报"])
      const d = c.show_expiry ? expiryDays(n) : null
      if (d != null && d <= 7) notes.push([d < 0 ? "bad" : "warn", expiryText(d)])
      notes.forEach(([cls, t], i) => append(ref.note, [i ? h("span", { class: "sep", text: " · " }) : null, h("span", { class: cls, text: t })]))
      ref.note.hidden = notes.length === 0
      ref.big.parentElement.hidden = !priced && notes.length === 0

      for (const r of [ref.cpu, ref.mem, ref.disk]) r.el.hidden = !m
      if (m) {
        paint(ref.cpu, m.cpu)
        paint(ref.mem, ratio(m.mem_used, m.mem_total))
        paint(ref.disk, ratio(m.disk_used, m.disk_total))
      }
      const used = monthUsed(n)
      ref.traffic.el.hidden = !(n.traffic_limit > 0)
      if (n.traffic_limit > 0) setMeter(ref.traffic, used == null ? null : (used / n.traffic_limit) * 100)
      ref.meters.hidden = !m && !(n.traffic_limit > 0)

      if (wants() && onScreen.has(n.id)) wantPing(n.id)
      drawLat()

      ref.feats.hidden = !c.show_specs
      if (c.show_specs) {
        const items = feats(n)
        const key = JSON.stringify(items)
        if (key !== featsKey) {
          featsKey = key
          clear(ref.feats)
          for (const [a, b] of items) ref.feats.append(h("li", null, h("span", null, a, b ? h("span", { class: "dim", text: b }) : null)))
        }
      }
    },
  }
}

/* ── one node as a list row: name and load on the left, up to three probes in
   the middle (name, last hour's line, latest ms), ↓ ↑ stacked on the right ── */

/** A window's loss: 0%, 0.5%, 3%, 12% — one decimal only below ten. */
function lossText(l) {
  if (l == null) return "—"
  if (l === 0) return "0%"
  if (l < 0.1) return "<0.1%"
  return `${l < 10 ? Math.round(l * 10) / 10 : Math.round(l)}%`
}

/** A probe's name cut to fit a column: the carrier when it names one, else its start. */
function probeShort(name) {
  const carrier = /电信|联通|移动|广电|教育网|CT|CU|CM/i.exec(name)
  if (carrier) {
    const version = /v([46])(?!\d)/i.exec(name)
    return carrier[0].toUpperCase() + (version ? "V" + version[1] : "")
  }
  return [...name].slice(0, /[\u4e00-\u9fff]/.test(name) ? 2 : 4).join("")
}

// The table keeps the list's identity, probes and live rates. Shared tracks
// let the heading and all rows scroll together without measuring the cells.
const tableMeters = ["CPU", "内存", "流量", "磁盘"]
function tableTracks() {
  const c = state.config
  return ["var(--node-col)", "138px", "repeat(4, 74px)", "100px",
    c.show_price && "104px", c.show_latency && "var(--probe-col)"].filter(Boolean).join(" ")
}
function makeTableHead() {
  const c = state.config
  const labels = ["节点", "系统", ...tableMeters, "网速", c.show_price && "价格", c.show_latency && "延迟"]
  return h("div", { class: "table-head", style: { gridTemplateColumns: tableTracks() } },
    labels.filter(Boolean).map((text) => h("span", { text })))
}
function makeTableRow(node) { return makeRow(node, true) }

function makeRow(node, table = false) {
  const ref = {}
  let cur = node
  ref.dot = h("i", { class: "dot" })
  ref.name = h("span", { class: "node-name" })
  ref.cc = h("span", { class: "cc" })
  // the system's icon, where the row has no column for it: after the flag when
  // the name leaves room, otherwise at the end of the second line
  ref.osn = h("span", { class: "osn" })
  ref.oss = h("span", { class: "oss" })
  ref.subt = h("span", { class: "subt" })
  ref.sub = h("div", { class: "sub" }, ref.subt, ref.oss)
  ref.lat = h("div", { class: "lanes" })
  ref.rx = h("span")
  ref.tx = h("span")
  ref.net = h("div", { class: "net" }, ref.rx, ref.tx)
  ref.os = h("div", { class: "os" })      // shown where the row is wide enough
  const who = h("div", { class: "who" }, h("div", { class: "nm" }, ref.dot, ref.name, ref.cc, table ? null : ref.osn), ref.sub)
  const el = h("a", { class: table ? "row table-row" : "row", href: `/node/${encodeURIComponent(node.id)}`, "data-route": true }, who)
  if (table) {
    el.style.gridTemplateColumns = tableTracks()
    ref.cells = tableMeters.map(meterRow)
    el.append(ref.os, ...ref.cells.map((cell) => cell.el), ref.net)
    if (state.config.show_price) {
      ref.price = h("span", { class: "table-price" })
      el.append(ref.price)
    }
    if (state.config.show_latency) el.append(ref.lat)
  } else {
    el.append(ref.os, ref.lat, ref.net, h("span", { class: "go", "aria-hidden": true, text: "→" }))
  }

  const wants = () => state.config.show_latency && cur.online
  ref.osn.__row = el
  if (!table) osRoom?.observe(ref.osn)
  el.__nodeId = node.id
  el.__nameEl = ref.name
  el.__wantsPing = wants
  seenObserver?.observe(el)
  if (!seenObserver) onScreen.add(node.id)
  let lastRows
  const lanes = new Map()
  const drawLat = () => {
    const current = wants() ? pingCache.get(cur.id)?.rows : null
    if (current === lastRows) return
    lastRows = current
    const rows = current?.slice(0, 3)
    if (!rows || !rows.length) { clear(ref.lat); lanes.clear(); return }
    const ids = rows.map((r) => r.id)
    for (const id of [...lanes.keys()]) if (!ids.includes(id)) { lanes.get(id).el.remove(); lanes.delete(id) }
    rows.forEach((r) => {
      let lane = lanes.get(r.id)
      if (!lane) {
        lane = { k: h("span", { class: "k" }), ms: h("b"), loss: h("i"), sparkAt: h("span", { class: "sp" }) }
        lane.v = h("span", { class: "v" }, lane.ms, lane.loss)
        lane.el = h("div", { class: "lane" }, lane.k, lane.sparkAt, lane.v)
        lanes.set(r.id, lane)
      }
      place(ref.lat, lane.el, rows.indexOf(r))
      const sig = JSON.stringify(r.vals)
      if (sig !== lane.sig) {
        lane.sparkAt.replaceChildren(sparkline(r.vals, { w: 160, h: 14, motion: lane.sig ? "shift" : "draw" }))
        lane.sig = sig
      }
      setText(lane.k, probeShort(r.name))
      lane.el.title = `${r.name} ${r.last == null ? "超时" : Math.round(r.last) + " ms"} · 最近 1 小时丢包 ${lossText(r.loss)}`
      lane.v.className = r.last == null || r.loss >= 5 ? "v bad" : r.loss >= 1 ? "v warn" : "v"
      setNum(lane.ms, r.last == null ? "超时" : String(Math.round(r.last)))
      setText(lane.loss, r.loss == null ? "" : `·${lossText(r.loss)}`)
    })
  }
  pingWatch.set(node.id, drawLat)

  let subKey = "", osKey = null
  return {
    el,
    destroy() { seenObserver?.unobserve(el); osRoom?.unobserve(ref.osn); onScreen.delete(node.id); pingWatch.delete(node.id) },
    update(n) {
      cur = n
      el.classList.toggle("is-off", !n.online)
      const ok = `${n.os}|${n.arch}|${n.virt}`
      if (ok !== osKey) {
        osKey = ok
        const name = osName(n.os).replace(/\s+LTS$/, "")
        const more = [n.arch, n.virt && n.virt !== "none" ? n.virt : null].filter(Boolean).join(" · ")
        ref.os.replaceChildren(...(name ? [osIcon(n.os),
          h("div", { class: "os-t" }, h("span", { text: name }), more ? h("small", { text: more }) : null)] : []))
        ref.os.title = [osName(n.os), n.kernel].filter(Boolean).join(" · ")
        const icon = osIcon(n.os)
        ref.osn.replaceChildren(...(icon ? [icon] : []))
        ref.oss.replaceChildren(...(icon ? [osIcon(n.os)] : []))
        ref.osn.title = ref.os.title
      }
      const m = n.online ? n.metrics : null
      ref.dot.className = `dot ${n.online ? (m ? "on" : "wait") : "off"}`
      setText(ref.name, n.name)
      setFlag(ref.cc, cc(n))

      // second line: load when reporting, otherwise why it is not
      const parts = []
      if (table) {
        ref.name.title = n.name
        const used = monthUsed(n)
        const values = m ? [m.cpu, ratio(m.mem_used, m.mem_total), used == null ? null : ratio(used, n.traffic_limit),
          ratio(m.disk_used, m.disk_total)] : []
        ref.cells.forEach((cell, i) => setMeter(cell, values[i] ?? null))
        if (ref.price) setText(ref.price, n.price > 0 ? money(n.price, n.currency || "CNY") + per(n.billing_cycle) : "—")
      } else if (m) {
        parts.push(["", `CPU ${pct(m.cpu, 0)}`], ["", `内存 ${pct(ratio(m.mem_used, m.mem_total), 0)}`])
        // share of the period's traffic allowance, for nodes that have one
        if (n.traffic_limit > 0) {
          const used = monthUsed(n)
          const t = used == null ? null : (used / n.traffic_limit) * 100
          parts.push([t >= 95 ? "bad" : t >= 80 ? "warn" : "", `流量 ${pct(t, 0)}`])
        }
        parts.push(["wide", `磁盘 ${pct(ratio(m.disk_used, m.disk_total), 0)}`])
      }
      if (!m) {
        const ago = sinceSeen(n)
        parts.push([n.online ? "warn" : "bad", n.online ? n.invalidMetrics ? "指标暂不可用" : "已连接，等待首次上报" : ago == null ? "从未上报" : `离线 ${uptime(ago)}`])
      }
      const d = state.config.show_expiry ? expiryDays(n) : null
      if (d != null && d <= 7) parts.push([d < 0 ? "bad expiry" : "warn expiry", expiryText(d)])
      if (n.public_remark) parts.push(["remark", n.public_remark])
      const key = JSON.stringify(parts)
      if (key !== subKey) {
        subKey = key
        clear(ref.subt)
        if (table) {
          ref.sub.hidden = !parts.length
          ref.sub.title = parts.map(([, t]) => t).join(" · ")
        }
        parts.forEach(([cls, t], i) => {
          const sep = cls === "wide" || cls === "remark" ? cls : cls.endsWith(" expiry") ? "expiry-sep" : ""
          if (i) ref.subt.append(h("span", { class: `sep ${sep}`, text: " · " }))
          ref.subt.append(h("span", { class: cls || null, text: t }))
        })
      }

      el.classList.toggle("offline", !n.online)
      ref.net.style.visibility = m || table ? "" : "hidden"    // keeps its column, so the arrow stays put
      if (m) {
        setText(ref.rx, `↓ ${rateShort(m.net_rx)}`)
        setText(ref.tx, `↑ ${rateShort(m.net_tx)}`)
      } else if (table) {
        setText(ref.rx, "—")
        setText(ref.tx, "")
      }
      if (wants() && onScreen.has(n.id)) wantPing(n.id)
      drawLat()
    },
  }
}

/* ════════════════════════ node page ════════════════════════ */

let detail = null

const WINDOWS = [1, 3, 6, 12, 24, 168, 360, 720, 2160]
function windows(historyDays) {
  const whole = Math.max(1, Math.round(historyDays)) * 24
  const hours = [...WINDOWS.filter((x) => x * 1.25 <= whole), whole]
  return [...new Set(hours)]
}
// short, so eight of them fit one row on a phone; the full wording is the button's title
const windowLabel = (x) => (x < 24 ? `${x}时` : `${Math.round(x / 24)}天`)
const windowTitle = (x) => (x < 24 ? `最近 ${x} 小时` : `最近 ${Math.round(x / 24)} 天`)

const PALETTE = [
  { color: "var(--accent)" },
  { color: "var(--term-red)" },
  { color: "var(--ok)" },
  { color: "var(--warn)" },
  { color: "#3b82f6" },
  { color: "#a855f7" },
  { color: "var(--mute)" },
  { color: "var(--ink)", dash: "4 3" },
  { color: "var(--term-red)", dash: "4 3" },
  { color: "var(--ok)", dash: "4 3" },
]

// Scroll just the range picker, never the page or an ancestor panel.
function revealRange(strip) {
  if (!strip?.isConnected || strip.scrollWidth <= strip.clientWidth) return
  const active = strip.querySelector('[aria-pressed="true"]')
  if (!active) return
  const box = strip.getBoundingClientRect(), item = active.getBoundingClientRect()
  if (item.left < box.left + 2) strip.scrollLeft += item.left - box.left - 3
  else if (item.right > box.right - 2) strip.scrollLeft += item.right - box.right + 3
}

function renderNode(id) {
  clear(shell.main)
  const r = (detail = { id, tab: "metrics", hours: 6, data: null, timer: null, charts: [], built: !!state.nodes })
  r.lifetime = new AbortController()
  const node = state.nodes?.find((n) => String(n.id) === String(id))

  r.title = h("h1", { class: entry("display reveal") })
  r.lede = h("p", { class: entry("lede reveal reveal-2") })
  r.chip = h("div", { class: entry("chip reveal reveal-3") })
  r.stats = {}
  r.statSub = {}
  const stat = (key, label) => h("div", { class: "stat" },
    h("div", { class: "val", ref: (el) => (r.stats[key] = el) }),
    h("div", { class: "lbl", ref: (el) => (r.statSub[key] = el), text: label }))
  r.tabSeg = h("div", { class: "seg", role: "group", "aria-label": "图表" })
  r.rangeSeg = h("div", { class: "seg", role: "group", "aria-label": "时间范围" })
  r.chartBox = h("div")
  r.historyNote = h("div", { role: "status", hidden: true },
    h("small", { class: "mute", text: "刷新失败，显示上次数据" }),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "重试", on: { click: () => loadHistory() } }))
  r.spec = h("dl", { class: "spec" })
  // Takes its full height at once, as placeholders, so the charts below do not
  // jump down when the month of history arrives.
  r.uptime = h("div", { class: "panel uptime" },
    h("div", { class: "uptime-head" }, h("span", { class: "panel-title", text: "在线率" }), h("span", { class: "uptime-val" }, h("b", { class: "sk", text: "100%" }))),
    h("div", { class: "beats", "aria-hidden": true }, Array.from({ length: 30 }, () => h("i", { class: "none sk" }))),
    h("div", { class: "uptime-ends" }, h("span", { text: "\u00a0" })))

  shell.main.append(
    h("div", { class: "wrap crumb" }, h("a", { href: "/#nodes", text: "← 全部节点", on: { click: (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      // back to where the visitor was on the list, when that is where they came from
      if (cameFromHome) history.back(); else go("/#nodes")
    } } }),
      h("button", { type: "button", class: "share-btn", text: "分享", hidden: !node, on: { click: () => shareNode(r) } })),
    h("section", { class: node || !state.nodes ? "node-hero" : "node-hero gone" },
      h("div", { class: "wrap stack" }, r.title, r.lede, r.chip)),
    h("div", { class: "wrap" },
      h("div", { class: "stats", style: { marginBottom: "16px" } },
        stat("cpu", "CPU"), stat("mem", "内存"), stat("disk", "磁盘"), stat("net", "网速")),
      r.uptime,
      h("div", { class: "panel" },
        h("div", { class: "panel-head" }, r.tabSeg, r.rangeSeg),
        r.chartBox, r.historyNote),
      h("div", { class: "panel" },
        h("div", { class: "panel-head" }, h("span", { class: "panel-title", text: "节点信息" })),
        r.spec)),
    h("div", { class: "page-end" }))

  // chart tabs
  for (const [key, label] of [["metrics", "资源"], ["ping", "延迟"]]) {
    r.tabSeg.append(h("button", { type: "button", "data-k": key, text: label,
      on: { click: () => { r.tab = key; remember(); syncSeg(); loadHistory() } } }))
  }
  const hours = windows(state.me?.history_days ?? 7)
  r.hours = hours.includes(6) ? 6 : hours[0]
  try {
    const saved = JSON.parse(localStorage.getItem("kerf-chart") || "{}")
    if (saved.tab === "metrics" || saved.tab === "ping") r.tab = saved.tab
    if (hours.includes(saved.hours)) r.hours = saved.hours
  } catch { /* storage unavailable */ }
  if (history.state?.tab === "metrics" || history.state?.tab === "ping") r.tab = history.state.tab
  const remember = () => {
    history.replaceState({ ...history.state, tab: r.tab }, "")
    try { localStorage.setItem("kerf-chart", JSON.stringify({ tab: r.tab, hours: r.hours })) } catch { /* ignore */ }
  }
  for (const x of hours) {
    r.rangeSeg.append(h("button", { type: "button", "data-k": String(x), text: windowLabel(x), title: windowTitle(x), "aria-label": windowTitle(x),
      on: { click: () => { r.hours = x; remember(); syncSeg(); loadHistory() } } }))
  }
  function syncSeg() {
    for (const b of r.tabSeg.children) b.setAttribute("aria-pressed", String(b.dataset.k === r.tab))
    for (const b of r.rangeSeg.children) b.setAttribute("aria-pressed", String(Number(b.dataset.k) === r.hours))
    requestAnimationFrame(() => revealRange(r.rangeSeg))
  }
  syncSeg()

  if (!state.nodes) {
    setText(r.title, "正在连接…")
    return
  }
  if (!node) {
    setTitle("找不到这个节点 · " + (state.me?.site_name || "Monitor"))
    setText(r.title, "找不到这个节点")
    setText(r.lede, "它可能已被删除，或者没有公开。")
    r.chip.hidden = true
    r.uptime.parentElement.hidden = true
    return
  }
  updateNode()
  document.addEventListener("visibilitychange", scheduleHistory, { signal: r.lifetime.signal })
  window.addEventListener("pageshow", scheduleHistory, { signal: r.lifetime.signal })
  loadHistory()
  loadUptime()
}

function updateNode() {
  const r = detail
  if (!r) return
  const n = state.nodes?.find((x) => String(x.id) === String(r.id))
  if (!n) return
  r.node = n
  const m = n.online ? n.metrics : null
  setText(r.title, n.name)
  setTitle([n.name, state.me?.site_name || "Monitor"].join(" · "))
  r.lede.hidden = !n.public_remark
  setText(r.lede, n.public_remark || "")

  const ago = sinceSeen(n)
  const status = n.online ? (m ? "● 在线" : n.invalidMetrics ? "● 指标暂不可用" : "● 等待上报") : `● 离线${ago == null ? "" : ` ${uptime(ago)}`}`
  const code = cc(n)
  const bits = [osName(n.os), n.arch, n.virt].filter(Boolean)
  const chipKey = JSON.stringify([status, code, bits, state.config.country_style])
  if (chipKey !== r.chipKey) {
  r.chipKey = chipKey
  clear(r.chip)
  if (code) bits.unshift(code)
  append(r.chip, [
    h("b", { text: status, style: { color: n.online ? (m ? "var(--ok)" : "var(--warn)") : "var(--bad)" } }),
    bits.length ? [h("span", { class: "sep", text: "—" }), bits.map((b, i) => [i ? h("span", { class: "sep", text: "·" }) : null,
      i === 0 && code ? (state.config.country_style === "color" || state.config.country_style === "grey"
        ? h("span", { class: "flags" }, flag(code), h("span", { text: code })) : h("span", { text: code })) : h("span", { text: b })])] : null])
  }

  const val = (k, main, small) => { clear(r.stats[k]); append(r.stats[k], [main, small ? h("small", { text: small }) : null]) }
  if (m) {
    val("cpu", pct(m.cpu), `${n.cpu_cores || ""} 核`.trim())
    val("mem", pct(ratio(m.mem_used, m.mem_total), 0), bytes(m.mem_used))
    val("disk", pct(ratio(m.disk_used, m.disk_total), 0), bytes(m.disk_used))
    // rates, not shares of a capacity: one quiet line, both directions alike
    clear(r.stats.net)
    r.stats.net.append(h("span", { class: "rates" }, h("span", null, h("i", { text: "↓" }), rateShort(m.net_rx)), h("span", null, h("i", { text: "↑" }), rateShort(m.net_tx))))
  } else for (const k of ["cpu", "mem", "disk", "net"]) val(k, "—")

  // spec sheet
  const rows = []
  const add = (k, v, mono) => { if (v != null && v !== "") rows.push([k, v, mono]) }
  add("系统", osName(n.os))
  add("内核", n.kernel, true)
  add("架构 / 虚拟化", [n.arch, n.virt].filter(Boolean).join(" · "))
  add("CPU", [n.cpu_cores ? `${n.cpu_cores} 核` : "", cpuName(n.cpu_name)].filter(Boolean).join(" · "))
  const mt = n.mem_total || m?.mem_total, st = n.swap_total || m?.swap_total, dt = n.disk_total || m?.disk_total
  add("内存", m ? `${bytes(m.mem_used)} / ${bytes(mt)}` : mt ? bytes(mt) : "")
  add("Swap", st > 0 ? (m ? `${bytes(m.swap_used)} / ${bytes(st)}` : bytes(st)) : "")
  add("磁盘", m ? `${bytes(m.disk_used)} / ${bytes(dt)}` : dt ? bytes(dt) : "")
  if (m) {
    add("运行时间", uptime(m.uptime))
    add("负载", m.load.map((x) => x.toFixed(2)).join("  "), true)
    add("TCP / UDP / 进程", `${m.tcp} / ${m.udp} / ${m.procs}`, true)
  }
  const used = monthUsed(n)
  add("本期流量", n.traffic_limit > 0 ? `${trafficBytes(n, used)} / ${trafficBytes(n, n.traffic_limit)}` : trafficBytes(n, used))
  add("累计流量", `↓ ${trafficBytes(n, n.total_rx)}  ↑ ${trafficBytes(n, n.total_tx)}`)
  if (n.price > 0) add("价格", `${money(n.price, n.currency || "CNY")} ${per(n.billing_cycle)}`)
  const ex = expiryText(expiryDays(n))
  if (ex) add("到期", `${ex}${n.expires_at ? ` · ${String(n.expires_at).slice(0, 10)}` : ""}`)
  if (n.group) add("分组", n.group)
  add("agent", n.agent_version, true)
  // The hub sends hostname, addresses and the private note only to a signed-in
  // operator, but this page is the public one and gets screenshotted and shared
  // while signed in; they stay in the panel.
  const key = JSON.stringify(rows)
  if (key !== r.specKey) {
    r.specKey = key
    clear(r.spec)
    for (const [k, v, mono] of rows) r.spec.append(h("div", null, h("dt", { text: k }), h("dd", { class: mono ? "mono" : null, text: v })))
  }
}

function clearChartBox(r) {
  for (const c of r.charts) c.destroy()
  r.charts = []
  clear(r.chartBox)
}

function clearDetailCharts(r) {
  clearTimeout(r.timer)
  r.lifetime.abort()
  r.historyRequest?.abort()
  clearChartBox(r)
}

// Returning to a visible page and the minute timer share the same deadline.
function scheduleHistory() {
  const r = detail
  if (!r || r.lifetime.signal.aborted || r.historyRequest || !r.refreshAt) return
  clearTimeout(r.timer)
  if (document.hidden) return
  const wait = r.refreshAt - Date.now()
  if (wait > 0) r.timer = setTimeout(scheduleHistory, Math.min(wait, 60_000))
  else loadHistory(true)
}

async function loadHistory(quiet) {
  const r = detail
  if (!r || r.lifetime.signal.aborted || (quiet && r.historyRequest)) return
  clearTimeout(r.timer)
  const want = `${r.tab}:${r.hours}`
  // A quick 6h → 1h → 6h can otherwise let the first 6h reply win.
  r.historyRequest?.abort()
  const request = (r.historyRequest = new AbortController())
  const current = () => detail === r && r.historyRequest === request && !request.signal.aborted
  if (!quiet) r.historyNote.hidden = true
  if (r.dataKey !== want && !quiet) {
    r.dataKey = null
    r.data = null
    clearChartBox(r)
    r.chartBox.append(h("div", { class: "chart-empty mono", text: "加载中…" }))
  }
  const width = Math.max(320, r.chartBox.clientWidth || 600)
  const points = Math.max(60, Math.min(1440, Math.round(width * Math.min(2, devicePixelRatio || 1))))
  try {
    const data = await api(`/nodes/${encodeURIComponent(r.id)}/metrics?hours=${r.hours}&points=${points}&series=${r.tab}`, { signal: request.signal })
    if (!current()) return
    r.historyNote.hidden = true
    r.data = data || {}
    // lines are drawn in when the visitor asked for them, not on the minute's refresh
    chartIntro = !quiet
    try { drawHistory() } finally { chartIntro = false }
    r.dataKey = want
  } catch (e) {
    if (!current()) return
    if (r.dataKey === want) {
      r.historyNote.hidden = false
      return
    }
    clearChartBox(r)
    r.chartBox.append(h("div", { class: "chart-empty" },
      h("div", null, h("div", { text: e.message }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", style: { marginTop: "12px" }, text: "重试", on: { click: () => loadHistory() } }))))
  } finally {
    if (current()) {
      r.historyRequest = null
      r.refreshAt = Date.now() + 60_000
      scheduleHistory()
    }
  }
}

function drawHistory() {
  const r = detail
  const d = r.data
  clearChartBox(r)
  if (r.tab === "ping") return drawPing(d)

  const rows = Array.isArray(d.metrics) ? d.metrics.filter((p) => p && isNum(p.ts)) : []
  if (!rows.length) {
    r.chartBox.append(h("div", { class: "chart-empty", text: "这段时间没有数据" }))
    return
  }
  const step = isNum(d.step) && d.step > 0 ? d.step : medianStep(rows.map((p) => p.ts))
  const gap = step * 1.5 * 1000
  const n = r.node || {}
  const memTotal = n.mem_total || n.metrics?.mem_total
  const diskTotal = n.disk_total || n.metrics?.disk_total
  const t = (p) => p.ts * 1000
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null)

  const grid = h("div", { class: "charts two" })
  r.chartBox.append(grid)
  const add = (opts) => { const c = chart(opts); grid.append(c.el); r.charts.push(c) }

  add({ label: "CPU", gap, max: 100, fmt: (v) => `${v.toFixed(0)}%`, tipFmt: (v) => pct(v),
    series: [{ name: "CPU", ...PALETTE[0], area: true, pts: rows.map((p) => [t(p), num(p.cpu)]) },
      ...(rows.some((p) => isNum(p.cpu_max)) ? [{ name: "峰值", color: "var(--mute)", dash: "2 3", pts: rows.map((p) => [t(p), num(p.cpu_max)]) }] : [])] })
  add({ label: "内存", gap, max: memTotal ? 100 : undefined,
    fmt: memTotal ? (v) => `${v.toFixed(0)}%` : (v) => bytes(v, 0),
    tipFmt: memTotal ? (v) => `${pct(v)} · ${bytes((v / 100) * memTotal)}` : (v) => bytes(v),
    series: [{ name: "内存", ...PALETTE[0], area: true,
      pts: rows.map((p) => [t(p), num(p.mem_used) == null ? null : memTotal ? (p.mem_used / memTotal) * 100 : p.mem_used]) }] })
  const lastNum = (key) => { for (let i = rows.length - 1; i >= 0; i--) if (isNum(rows[i][key])) return rows[i][key]; return null }
  const rxNow = lastNum("net_rx"), txNow = lastNum("net_tx")
  add({ label: "网络", gap, fmt: (v) => rateShort(v), tipFmt: (v) => rate(v),
    current: rxNow == null ? "" : `↓ ${rateShort(rxNow)}  ↑ ${rateShort(txNow ?? 0)}`,
    series: [
      { name: "↓ 下行", ...PALETTE[0], pts: rows.map((p) => [t(p), num(p.net_rx)]), peak: rows.map((p) => num(p.net_rx_max)) },
      { name: "↑ 上行", color: "var(--term-red)", pts: rows.map((p) => [t(p), num(p.net_tx)]), peak: rows.map((p) => num(p.net_tx_max)) }] })
  add({ label: "磁盘", gap, max: diskTotal ? 100 : undefined,
    fmt: diskTotal ? (v) => `${v.toFixed(0)}%` : (v) => bytes(v, 0),
    tipFmt: diskTotal ? (v) => `${pct(v)} · ${bytes((v / 100) * diskTotal)}` : (v) => bytes(v),
    series: [{ name: "磁盘", ...PALETTE[0], area: true,
      pts: rows.map((p) => [t(p), num(p.disk_used) == null ? null : diskTotal ? (p.disk_used / diskTotal) * 100 : p.disk_used]) }] })
}

/* ── share: the node's state as a picture ── */

async function shareNode(r) {
  const n = r.node
  if (!n || r.sharing) return
  r.sharing = true
  try {
    // latency over the range picked on the page, the lines hidden there left
    // out: what the latency chart shows now, or fetched for that range
    const hours = r.hours
    let d = r.dataKey === `ping:${hours}` ? r.data : null
    if (!d) d = await api(`/nodes/${encodeURIComponent(n.id)}/metrics?hours=${hours}&points=240&series=ping`, { signal: r.lifetime.signal }).catch(() => null)
    if (detail !== r) return
    const all = summarizePing(d).map((x, i) => ({ ...x, color: PALETTE[i % PALETTE.length].color }))
    const lines = all.some((x) => !hiddenProbes.has(x.id)) ? all.filter((x) => !hiddenProbes.has(x.id)) : all
    await Promise.all(['300 44px "Kerf"', '500 14px "Space Grotesk"', '14px "JetBrains Mono"'].map((f) => document.fonts.load(f, n.name).catch(() => {})))
    if (detail !== r) return
    const canvas = drawShareCard(r, n, lines.slice(0, 6), windowTitle(hours))
    const blob = await new Promise((done) => canvas.toBlob(done, "image/png"))
    if (!blob || detail !== r) return
    showShare(blob, n)
  } finally { r.sharing = false }
}

function drawShareCard(r, n, lines, range) {
  const css = getComputedStyle(document.documentElement)
  const v = (name) => css.getPropertyValue(name).trim()
  const C = { bg: v("--canvas"), ink: v("--ink"), body: v("--body"), mute: v("--mute"), line: v("--hairline"), track: v("--track"),
    ok: v("--ok"), warn: v("--warn"), bad: v("--bad"), accent: v("--accent") || v("--ink") }
  const SANS = '"Space Grotesk", system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
  const MONO = '"JetBrains Mono", ui-monospace, "PingFang SC", monospace'
  const W = 540, P = 36, m = n.online ? n.metrics : null
  const H = 250 + 96 + (r.up ? 92 : 0) + (lines.length ? 34 + lines.length * 30 : 0) + 52
  const scale = 2
  const cv = document.createElement("canvas")
  cv.width = W * scale; cv.height = H * scale
  const g = cv.getContext("2d")
  g.scale(scale, scale)
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H)
  g.textBaseline = "alphabetic"
  const text = (t, x, y, font, color, align = "left") => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(t, x, y) }
  // a string cut to a width, with an ellipsis
  const fit = (t, font, max) => { g.font = font; if (g.measureText(t).width <= max) return t; let s = t; while (s.length > 1 && g.measureText(s + "…").width > max) s = s.slice(0, -1); return s + "…" }
  const rule = (y) => { g.fillStyle = C.line; g.fillRect(P, y, W - P * 2, 1) }

  const site = state.me?.site_name || "Monitor"
  text(fit(site, `600 15px ${SANS}`, 300), P, 50, `600 15px ${SANS}`, C.ink)
  text(new Date().toLocaleString("zh-CN", { hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }), W - P, 50, `12px ${MONO}`, C.mute, "right")

  const nameFont = `300 44px "Kerf", ${SANS}`
  text(fit(String(n.name), nameFont, W - P * 2), P, 128, nameFont, C.ink)
  const ago = sinceSeen(n)
  const status = n.online ? (m ? "在线" : "等待上报") : `离线${ago == null ? "" : ` ${uptime(ago)}`}`
  const sc = n.online ? (m ? C.ok : C.warn) : C.bad
  g.fillStyle = sc; g.beginPath(); g.arc(P + 4, 160, 4, 0, 7); g.fill()
  text(status, P + 16, 165, `500 14px ${SANS}`, sc)
  const sw = g.measureText(status).width
  const bits = [cc(n), osName(n.os), n.arch, n.virt].filter(Boolean).join(" · ")
  text(fit(bits, `13px ${MONO}`, W - P * 2 - sw - 34), P + 16 + sw + 14, 165, `13px ${MONO}`, C.mute)
  if (n.public_remark) text(fit(String(n.public_remark), `14px ${SANS}`, W - P * 2), P, 196, `14px ${SANS}`, C.body)

  // four figures
  let y = 250
  rule(y - 26)
  const used = monthUsed(n)
  const cells = [
    ["CPU", m ? pct(m.cpu) : "—"],
    ["内存", m ? pct(ratio(m.mem_used, m.mem_total), 0) : "—"],
    ["磁盘", m ? pct(ratio(m.disk_used, m.disk_total), 0) : "—"],
    ["本期流量", used == null ? "—" : n.traffic_limit > 0 ? pct((used / n.traffic_limit) * 100, 0) : trafficBytes(n, used)],
  ]
  const cw = (W - P * 2) / 4
  cells.forEach(([k, val], i) => {
    text(val, P + cw * i, y + 22, `600 22px ${SANS}`, C.ink)
    text(k, P + cw * i, y + 44, `12px ${SANS}`, C.mute)
  })
  y += 96

  if (r.up) {
    rule(y - 26)
    text("在线率", P, y + 6, `500 14px ${SANS}`, C.ink)
    text(`${r.up.text} · 近 ${r.up.days} 天`, W - P, y + 6, `13px ${MONO}`, C[r.up.level], "right")
    const bw = (W - P * 2 + 3) / r.up.bars.length
    r.up.bars.forEach((b, i) => { g.fillStyle = b === "none" ? C.track : C[b]; g.beginPath(); g.roundRect(P + bw * i, y + 22, bw - 3, 22, 4); g.fill() })
    y += 92
  }

  if (lines.length) {
    rule(y - 26)
    text(`延迟 · ${range}`, P, y + 6, `500 14px ${SANS}`, C.ink)
    // every line ends at one place, a gap before the longest figures
    g.font = `13px ${MONO}`
    const widest = Math.max(...lines.map((x) => g.measureText(`${x.vals.some((q) => q != null) ? "000 ms" : "超时"}${x.loss > 0 ? ` · 丢 ${lossText(x.loss)}` : ""}`).width))
    const lineEnd = W - P - Math.max(100, widest + 28)
    y += 34
    lines.forEach((x, i) => {
      const ly = y + i * 30
      text(fit(x.name, `13px ${SANS}`, 110), P, ly + 4, `13px ${SANS}`, C.body)
      const got = x.vals.filter((q) => q != null)
      // a long range is averaged down to what the line has room for
      const step = Math.max(1, Math.ceil(got.length / 120))
      const vals = []
      for (let k = 0; k < got.length; k += step) vals.push(avg(got.slice(k, k + step)))
      // the range's average, as the legend on the page gives it
      const mean = got.length ? avg(got) : null
      const loss = x.loss > 0 ? ` · 丢 ${lossText(x.loss)}` : ""
      const label = `${mean == null ? "超时" : `${Math.round(mean)} ms`}${loss}`
      g.font = `13px ${MONO}`
      if (vals.length > 1) {
        const lo = Math.min(...vals), hi = Math.max(lo + 10, ...vals)
        const x0 = P + 124, x1 = lineEnd
        const col = x.color.startsWith("var(") ? v(x.color.slice(4, -1)) || C.accent : x.color
        g.strokeStyle = col; g.lineWidth = 1.4; g.lineJoin = "round"; g.beginPath()
        vals.forEach((q, k) => { const px = x0 + (k / (vals.length - 1)) * (x1 - x0), py = ly + 8 - ((q - lo) / (hi - lo)) * 14; k ? g.lineTo(px, py) : g.moveTo(px, py) })
        g.stroke()
      }
      text(label, W - P, ly + 4, `13px ${MONO}`, mean == null ? C.bad : C.ink, "right")
    })
    y += lines.length * 30
  }

  rule(H - 52)
  text(`${manifest.name} theme`, W - P, H - 22, `12px ${MONO}`, C.mute, "right")
  return cv
}

function showShare(blob, n) {
  const url = URL.createObjectURL(blob)
  const name = `${String(n.name).replace(/[^\w\u4e00-\u9fff.-]+/g, "_")}.png`
  const file = typeof File === "function" ? new File([blob], name, { type: "image/png" }) : null
  const canShare = !!file && !!navigator.canShare?.({ files: [file] })
  const close = () => { sheet.remove(); URL.revokeObjectURL(url); document.removeEventListener("keydown", onKey) }
  const onKey = (e) => { if (e.key === "Escape") close() }
  const sheet = h("div", { class: "share", role: "dialog", "aria-modal": "true", "aria-label": "分享图片", on: { click: (e) => { if (e.target === sheet) close() } } },
    h("div", { class: "share-box" },
      h("img", { src: url, alt: `${n.name} 的状态图片` }),
      // A download link puts the file in Files on a phone. The system share
      // sheet has "save image", which puts it in Photos, so where there is one
      // it is the way to save.
      h("div", { class: "share-acts" },
        canShare
          ? h("button", { type: "button", class: "btn btn-ghost", text: "保存", on: { click: () => navigator.share({ files: [file] }).catch(() => {}) } })
          : h("a", { class: "btn btn-ghost", href: url, download: name, text: "下载图片" }),
        h("button", { type: "button", class: "btn btn-ghost", text: "关闭", on: { click: close } })),
      canShare ? h("p", { class: "share-hint", text: "选「存储图像」存到相册" }) : null))
  document.addEventListener("keydown", onKey)
  document.body.append(sheet)
}

/* ── availability: a bar a day, from the minutes each hour of history holds ── */

async function loadUptime() {
  const r = detail
  const days = Math.max(1, Math.min(30, Math.round(state.me?.history_days ?? 7)))
  let d
  // nothing to show keeps the panel, and its height, with a line saying so
  const none = () => {
    r.uptime.querySelector(".uptime-val").replaceChildren(h("small", { text: "暂无记录" }))
    for (const i of r.uptime.querySelectorAll(".beats i")) i.classList.remove("sk")
  }
  try {
    d = await api(`/nodes/${encodeURIComponent(r.id)}/metrics?hours=${days * 24}&points=${days * 24}&series=metrics`, { signal: r.lifetime.signal })
  } catch { if (detail === r) none(); return }
  if (detail !== r) return
  const rows = Array.isArray(d?.metrics) ? d.metrics.filter((p) => p && isNum(p.ts)) : []
  if (!rows.length) return none()
  const step = isNum(d.step) && d.step > 0 ? d.step : medianStep(rows.map((p) => p.ts))
  const now = Date.now()
  const start = now - days * 86_400_000
  const dayStart = (ms) => { const x = new Date(ms); x.setHours(0, 0, 0, 0); return x.getTime() }
  // minutes reported, per local day; a hub too old to say counts each row as whole
  const up = new Map()
  for (const p of rows) {
    const k = dayStart(p.ts * 1000)
    up.set(k, (up.get(k) || 0) + (isNum(p.minutes) ? p.minutes : step / 60))
  }
  const first = dayStart(rows[0].ts * 1000)
  const bars = []
  let sumUp = 0, sumAll = 0
  for (let k = dayStart(start); k <= now; k = dayStart(k + 26 * 3_600_000)) {
    const next = dayStart(k + 26 * 3_600_000)       // 26 h: lands in the next day whatever the clocks did
    // before the node's first report there is nothing to hold against it, and
    // its first day counts from that report
    if (k < first) { bars.push({ k, pct: null }); continue }
    const all = (Math.min(next, now) - Math.max(k, start, k === first ? rows[0].ts * 1000 : 0)) / 60_000
    if (all < 1) continue
    const got = Math.min(all, up.get(k) || 0)
    sumUp += got
    sumAll += all
    bars.push({ k, pct: (got / all) * 100 })
  }
  if (!sumAll) return none()
  const total = (sumUp / sumAll) * 100
  const show = (v) => (v >= 99.995 ? "100%" : `${v.toFixed(v >= 99 ? 2 : 1)}%`)
  const date = (k) => { const x = new Date(k); return `${x.getMonth() + 1}月${x.getDate()}日` }
  r.up = { days: Math.min(days, bars.filter((b) => b.pct != null).length), text: show(total), level: total >= 99 ? "ok" : total >= 90 ? "warn" : "bad", bars: bars.map((b) => (b.pct == null ? "none" : b.pct >= 99 ? "ok" : b.pct >= 90 ? "warn" : "bad")) }
  clear(r.uptime)
  r.uptime.append(
    h("div", { class: "uptime-head" },
      h("span", { class: "panel-title", text: "在线率" }),
      h("span", { class: "uptime-val" }, h("b", { class: total >= 99 ? "ok" : total >= 90 ? "warn" : "bad", text: show(total) }), h("small", { text: `近 ${Math.min(days, bars.filter((b) => b.pct != null).length)} 天` }))),
    h("div", { class: "beats", role: "img", "aria-label": `近 ${days} 天在线率 ${show(total)}` },
      bars.map((b) => h("i", {
        // a few lost minutes a day are the hub restarting, not the node: amber
        // starts at a quarter of an hour, red at an outage of hours
        class: b.pct == null ? "none" : b.pct >= 99 ? "ok" : b.pct >= 90 ? "warn" : "bad",
        title: `${date(b.k)} · ${b.pct == null ? "没有记录" : show(b.pct)}`,
      }))),
    h("div", { class: "uptime-ends" }, h("span", { text: date(bars[0].k) }), h("span", { text: "今天" })))
}

/* ── latency heartbeat: a row of pills per line -- answered, partly lost, lost ── */

function beatStrip(series) {
  const all = series.flatMap((x) => x.pts)
  if (!all.length) return null
  let t0 = Infinity, t1 = -Infinity
  for (const [t] of all) { if (t < t0) t0 = t; if (t > t1) t1 = t }
  const cells = innerWidth < 640 ? 30 : 60
  const span = Math.max(1, t1 - t0)
  const label = (i) => timeLabel(t0 + ((i + 0.5) / cells) * span, span)
  return h("div", { class: "beat-rows" },
    series.map((x) => {
      const sum = new Array(cells).fill(0), got = new Array(cells).fill(0), lost = new Array(cells).fill(0)
      for (const [t, v] of x.pts) {
        const i = Math.min(cells - 1, Math.floor(((t - t0) / span) * cells))
        if (v == null) lost[i]++; else { sum[i] += v; got[i]++ }
      }
      return [h("span", { class: "beat-name", text: x.name, title: x.name }),
        h("div", { class: "beats", "aria-hidden": true }, got.map((n, i) => h("i", {
          class: !n && !lost[i] ? "none" : !lost[i] ? "ok" : lost[i] >= n ? "bad" : "warn",
          title: `${label(i)} · ${n ? `${Math.round(sum[i] / n)} ms` : ""}${lost[i] ? `${n ? " · " : ""}超时 ${lost[i]} 次` : ""}${!n && !lost[i] ? "没有记录" : ""}`,
        })))]
    }),
    h("span"), h("div", { class: "beat-key" }, h("span", { text: timeLabel(t0, span) }),
      h("span", { text: "绿 正常 · 黄 有超时 · 红 不通" }), h("span", { text: timeLabel(t1, span) })))
}

// probe ids whose line the visitor has switched off on the latency chart
const hiddenProbes = new Set()

function drawPing(d) {
  const r = detail
  const ping = Array.isArray(d.ping) ? d.ping.filter((p) => p && isNum(p.ts)) : []
  if (!ping.length) {
    r.chartBox.append(h("div", { class: "chart-empty", text: "这个节点没有延迟监控，或这段时间没有数据" }))
    return
  }
  // one line per probe, in the order the operator arranged them
  const ids = [...new Set(ping.map((p) => p.task_id))]
  const probes = d.probes && typeof d.probes === "object" ? d.probes : {}
  const loss = d.loss && typeof d.loss === "object" ? d.loss : {}
  const series = ids.map((id, i) => {
    const pts = ping.filter((p) => p.task_id === id).map((p) => [p.ts * 1000, typeof p.latency === "number" ? p.latency : null])
    return { id, name: String(probes[id] ?? `探测 ${id}`), ...PALETTE[i % PALETTE.length], pts,
      gap: medianStep(pts.map((p) => p[0] / 1000)) * 3 * 1000, loss: Number(loss[id]) || 0,
      avg: avg(pts.map((p) => p[1])) }
  })
  // Click a line's name to hide it; the scale then fits what is left. The
  // choice is kept while the page is open, across ranges and refreshes.
  const box = h("div")
  r.chartBox.append(box)
  let shown = null
  const render = () => {
    if (shown) {
      shown.destroy()
      r.charts.splice(r.charts.indexOf(shown), 1)
    }
    if (series.every((x) => hiddenProbes.has(x.id))) hiddenProbes.clear()
    const visible = series.filter((x) => !hiddenProbes.has(x.id))
    shown = chart({ label: "延迟", tall: true, current: "", fmt: (v) => `${Math.round(v)} ms`, tipFmt: (v) => `${Math.round(v)} ms`, series: visible })
    r.charts.push(shown)
    box.replaceChildren(shown.el, h("div", { class: "legend", role: "group", "aria-label": "显示的线路" },
      series.map((x) => {
        const off = hiddenProbes.has(x.id)
        return h("button", { type: "button", class: off ? "off" : null, "aria-pressed": String(!off),
          title: off ? "点击显示" : series.length > 1 ? "点击隐藏" : null,
          on: { click: () => { off ? hiddenProbes.delete(x.id) : hiddenProbes.add(x.id); render() } } },
          h("i", { style: { background: x.color, opacity: x.dash ? ".6" : "1" } }),
          x.name,
          h("em", { text: `${x.avg == null ? "—" : Math.round(x.avg) + " ms"}${x.loss > 0 ? ` · 丢 ${lossText(x.loss)}` : ""}` }))
      })))
    const beats = beatStrip(visible)
    if (beats) box.append(beats)
  }
  render()
}

function medianStep(ts) {
  const d = []
  for (let i = 1; i < ts.length; i++) if (ts[i] > ts[i - 1]) d.push(ts[i] - ts[i - 1])
  if (!d.length) return 60
  d.sort((a, b) => a - b)
  return d[Math.floor(d.length / 2)]
}
function avg(vs) {
  let s = 0, n = 0
  for (const v of vs) if (typeof v === "number") { s += v; n++ }
  return n ? s / n : null
}
function niceMax(v) {
  if (!(v > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  for (const k of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p
  return 10 * p
}
function niceBytesMax(v) {
  if (!(v > 0)) return 1024
  const i = Math.floor(Math.log(v) / Math.log(1024))
  const u = 1024 ** i
  return niceMax(v / u) * u
}

function timeLabel(ms, span) {
  const d = new Date(ms)
  const pad = (x) => String(x).padStart(2, "0")
  return span > 2 * 86400_000 ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * A small SVG line chart. series: [{ name, color, dash?, area?, pts: [[ms, v|null]], gap? }]
 * Lines break across nulls and across gaps wider than `gap` ms.
 */
let chartIntro = false
const chartSeen = typeof IntersectionObserver === "function"
  ? new IntersectionObserver((list) => {
    for (const e of list) {
      if (!e.isIntersecting) continue
      const el = e.target
      chartSeen.unobserve(el)
      el.classList.replace("pending", "draw")
      setTimeout(() => el.classList.remove("draw"), 1300)   // a later redraw (resize) is not an entrance
    }
  }, { threshold: 0.35 })
  : null
function chart({ label, series, max, fmt, tipFmt, gap, tall, current }) {
  const svgEl = s("svg", { role: "img", "aria-label": label })
  // The lines wait, undrawn, until the chart is on screen: on a phone the
  // charts start below the fold, and drawn at once they had finished before
  // anyone scrolled down to them.
  if (chartIntro && motionOK() && chartSeen) {
    svgEl.classList.add("pending")
    chartSeen.observe(svgEl)
  }
  const tip = h("div", { class: "tip", hidden: true })
  const cur = h("span", { class: "v" })
  const el = h("div", { class: `chart${tall ? " tall" : ""}` },
    h("div", { class: "chart-label" }, h("span", { class: "k", text: label }), cur), svgEl, tip)

  let xs0 = Infinity, xs1 = -Infinity, vmax = 0
  for (const sr of series) for (const [x, v] of sr.pts) {
    if (x < xs0) xs0 = x
    if (x > xs1) xs1 = x
    if (v != null && v > vmax) vmax = v
  }
  const isBytes = fmt && fmt(1024 * 1024).includes("M")
  const top = max ?? (isBytes ? niceBytesMax(vmax * 1.1) : niceMax(vmax * 1.1))
  const lastOf = (sr) => { for (let i = sr.pts.length - 1; i >= 0; i--) if (sr.pts[i][1] != null) return sr.pts[i][1]; return null }
  const first = series[0] && lastOf(series[0])
  setText(cur, current !== undefined ? current : first != null ? (tipFmt || fmt)(first) : "")

  let geom = null
  function draw() {
    // Touch tooltips are pinned to the old chart width until dismissed.
    if (!tip.hidden) hide()
    const W = Math.max(200, el.clientWidth || svgEl.clientWidth || 600)
    const H = svgEl.clientHeight || (tall ? 220 : 140)
    const padL = 0, padR = W < 480 ? 44 : 52, padT = 6, padB = 18
    const iw = W - padL - padR, ih = H - padT - padB
    const span = Math.max(1, xs1 - xs0)
    const X = (x) => padL + ((x - xs0) / span) * iw
    const Y = (v) => padT + ih - (Math.min(v, top) / top) * ih
    geom = { X, Y, W, H, padL, padR, padT, padB, iw, ih, span }
    clear(svgEl)
    svgEl.setAttribute("viewBox", `0 0 ${W} ${H}`)
    // grid + y labels
    for (const f of [0, 0.5, 1]) {
      const y = Math.round(padT + ih - f * ih) + 0.5
      svgEl.append(s("line", { class: "grid-line", x1: padL, x2: padL + iw, y1: y, y2: y }))
      svgEl.append(s("text", { class: "axis", x: W, y: y + 3, "text-anchor": "end", text: fmt(top * f) }))
    }
    // x labels
    if (Number.isFinite(xs0) && Number.isFinite(xs1)) {
      for (const f of [0, 1 / 3, 2 / 3, 1]) {
        const x = xs0 + f * span
        svgEl.append(s("text", { class: "axis", x: X(x), y: H - 2, "text-anchor": f === 0 ? "start" : f === 1 ? "end" : "middle", text: timeLabel(x, span) }))
      }
    }
    for (const sr of series) {
      const g = sr.gap ?? gap ?? Infinity
      let d = "", area = "", prev = null, runStart = null
      const close = () => { if (runStart != null && prev) area += `L${prev[0]},${padT + ih}L${runStart},${padT + ih}Z` }
      for (const [x, v] of sr.pts) {
        if (v == null || (prev && x - prev.t > g)) { close(); prev = null; runStart = null; if (v == null) continue }
        const px = X(x).toFixed(1), py = Y(v).toFixed(1)
        if (!prev) { d += `M${px},${py}`; area += `M${px},${padT + ih}L${px},${py}`; runStart = px }
        else { d += `L${px},${py}`; area += `L${px},${py}` }
        prev = [px, py]; prev.t = x
      }
      close()
      if (sr.area && area) svgEl.append(s("path", { class: "area", d: area, style: { fill: `color-mix(in srgb, ${sr.color} 7%, transparent)` } }))
      if (d) svgEl.append(s("path", { class: "series", d, "stroke-dasharray": sr.dash, style: { stroke: sr.color } }))
    }
    geom.hover = s("line", { class: "hover-line", y1: padT, y2: padT + ih, x1: 0, x2: 0, visibility: "hidden" })
    svgEl.append(geom.hover)
  }

  function nearest(sr, x) {
    const p = sr.pts
    let lo = 0, hi = p.length - 1
    if (hi < 0) return null
    while (lo < hi) { const mid = (lo + hi) >> 1; if (p[mid][0] < x) lo = mid + 1; else hi = mid }
    let best = lo
    if (lo > 0 && Math.abs(p[lo - 1][0] - x) < Math.abs(p[lo][0] - x)) best = lo - 1
    return best
  }
  const onPoint = (e) => {
    if (!geom || !Number.isFinite(xs0)) return
    const rect = svgEl.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * geom.W
    const x = xs0 + ((px - geom.padL) / geom.iw) * geom.span
    const idx0 = nearest(series[0], x)
    const tx = idx0 == null ? x : series[0].pts[idx0][0]
    geom.hover.setAttribute("x1", geom.X(tx)); geom.hover.setAttribute("x2", geom.X(tx)); geom.hover.setAttribute("visibility", "visible")
    clear(tip)
    tip.append(h("div", { class: "t", text: new Date(tx).toLocaleString("zh-CN", { hour12: false }) }))
    for (const sr of series) {
      const i = nearest(sr, tx)
      if (i == null) continue
      const [px2, v] = sr.pts[i]
      if (Math.abs(px2 - tx) > (sr.gap ?? gap ?? Infinity)) continue
      const peak = sr.peak?.[i]
      tip.append(h("div", null, h("i", { style: { background: sr.color } }), `${sr.name}  `,
        v == null ? "超时" : (tipFmt || fmt)(v), peak != null && v != null && peak > v ? h("span", { class: "mute", text: ` · 峰 ${(tipFmt || fmt)(peak)}` }) : null))
    }
    tip.hidden = false
    const left = (geom.X(tx) / geom.W) * rect.width
    const room = Math.max(0, rect.width - tip.offsetWidth)
    // A finger covers what is right of where it touches, so on a touch screen
    // the box goes to the far side of the chart from the finger.
    tip.style.left = `${e.pointerType === "touch" || e.pointerType === "pen"
      ? (left > rect.width / 2 ? 0 : room)
      : Math.min(Math.max(0, left + 12), room)}px`
    touching = e.pointerType === "touch" || e.pointerType === "pen"
  }
  let touching = false
  const hide = () => {
    touching = false
    tip.hidden = true
    if (geom) geom.hover.setAttribute("visibility", "hidden")
  }
  svgEl.addEventListener("pointermove", onPoint)
  svgEl.addEventListener("pointerdown", onPoint)
  // With a mouse the box follows the pointer and goes when it leaves. With a
  // finger it stays after the finger lifts, so it can be read, until the next
  // tap somewhere else.
  svgEl.addEventListener("pointerleave", () => { if (!touching) hide() })
  svgEl.addEventListener("pointercancel", hide)
  const dismissOutside = (target) => { if (touching && !svgEl.contains(target)) hide() }
  const frame = requestAnimationFrame(draw)
  const destroy = () => {
    cancelAnimationFrame(frame)
    chartSeen?.unobserve(svgEl)
  }
  return { el, draw, dismissOutside, destroy }
}

// Keep one listener for the currently mounted charts, including the home comparison.
document.addEventListener("pointerdown", (e) => {
  for (const c of (detail || home)?.charts ?? []) c.dismissOutside(e.target)
}, { passive: true, capture: true })

let resizeTimer = null, layoutWidth = innerWidth
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    if (layoutWidth !== innerWidth) {
      layoutWidth = innerWidth
      home?.alignGroups?.(true)
      revealRange(detail?.rangeSeg)
    }
    ;(detail || home)?.charts?.forEach(c => c.draw())
  }, 120)
})

/* ════════════════════════ top level ════════════════════════ */

function renderClosed() {
  clear(shell.main)
  home = null
  shell.main.append(h("section", { class: "closing wrap", style: { padding: "160px 0" } },
    h("h1", { class: "display" }, "需要登录后查看。"),
    h("p", { class: "lede", text: "站长关闭了公开状态页。" }),
    h("a", { class: "btn btn-primary", href: "/admin/", text: "登录" })))
}

function releaseHome() {
  if (!home) return
  for (const collection of [home.rows, home.cards]) {
    for (const item of collection.values()) item.destroy()
  }
  closeDiff(home)
  home = null
}

function route() {
  if (!state.me) return
  if (detail) clearDetailCharts(detail)
  detail = null
  releaseHome()
  syncViews()
  if (state.closed) return renderClosed()
  const rt = parseRoute()
  if (rt.name === "node") renderNode(rt.id)
  else {
    setTitle(state.me?.site_name || "Monitor")
    renderHome()
  }
}

function onNodes(nodes) {
  state.nodes = nodes
  state.updatedAt = new Date()
  state.error = null
  const wasClosed = state.closed
  state.closed = false
  setDown(nodes.filter((n) => !n.online).length)
  updateShell()
  if (wasClosed) return route()
  if (home) updateHome()
  else if (detail) {
    // A direct visit may precede the first frame. Also handle a node
    // disappearing or returning while its detail page is open.
    if (!detail.built || !!detail.node !== nodes.some(n => String(n.id) === String(detail.id))) { route(); return }
    updateNode()
  }
}

function applyConfig(config) {
  state.config = config
  document.documentElement.dataset.accent = config.accent || "mono"
  updateShell()
}

function main() {
  buildShell()
  const loading = shell.main.firstChild
  const startup = new AbortController()
  const options = { signal: startup.signal }
  let attempt = null, retryTimer = null
  const suspend = () => {
    clearTimeout(retryTimer)
    attempt?.abort()
    attempt = null
    discardFirstReads()
  }
  const begin = async (retry = true) => {
    if (attempt || document.hidden || startup.signal.aborted) return
    clearTimeout(retryTimer)
    if (shell.main.firstChild !== loading) shell.main.replaceChildren(loading)
    const request = attempt = new AbortController()
    const settings = loadConfig(request.signal)
    let me
    try {
      me = await api("/me", { signal: request.signal, timeout: 5000 })
      if (typeof me?.public_page !== "boolean" && me?.authed !== true) throw new Error()
    } catch (error) {
      if (attempt !== request) return
      suspend()
      if (retry && navigator.onLine && temporaryFailure(error)) {
        retryTimer = setTimeout(() => begin(false), 800)
      }
      shell.main.replaceChildren(h("section", { class: "closing wrap", role: "status" },
        h("p", { text: "暂时无法连接监控服务" }),
        h("button", { type: "button", class: "btn btn-primary", text: "重新连接", on: { click: () => begin() } })))
      return
    }
    if (attempt !== request) return
    startup.abort()
    if (!me.public_page && !me.authed) { suspend(); location.replace("/admin/"); return }
    await showDashboard(me, settings)
  }
  // The initial permission check itself may be interrupted by an app switch.
  document.addEventListener("visibilitychange", () => document.hidden ? suspend() : begin(), options)
  window.addEventListener("pagehide", suspend, options)
  window.addEventListener("pageshow", e => { if (e.persisted) begin() }, options)
  window.addEventListener("online", () => begin(), options)
  begin()
}

async function showDashboard(me, settings) {
  state.me = me
  shell.retry = startStream({
    onNodes,
    onError: (msg) => { state.error = msg; updateShell() },
    onClosed: () => {
      state.closed = true
      state.nodes = null
      state.error = null
      setDown(0)
      updateShell()
      route()
    },
  })
  // In a browser tab, give the saved layout its usual head start to avoid
  // flashing a temporary list. An installed app can show the list earlier.
  const grace = standalone() ? 60 : 120
  const config = await Promise.race([settings, new Promise(resolve => setTimeout(resolve, grace))])
  applyConfig(config ?? { ...state.config, layout: "list", show_terminal: false,
    show_map: false, show_price: false, show_latency: false, hero_subtitle: "" })
  route()
  if (config) return
  const saved = await settings
  applyConfig(saved)
  if (detail) { updateNode(); return }
  if (!home) return
  const scroll = scrollY
  const first = scroll > 0 && [...home.rows.values()].find(item => item.el.getBoundingClientRect().bottom > 60)
  const anchor = first ? { id: first.el.__nodeId, top: nodeTop(first.el) } : null
  quietHome = true
  route()
  if (scroll > 0) restoreHome(scroll, anchor)
}

main()
