import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const [api, workdir, wasm, mode] = process.argv.slice(2)
if (!api || !workdir || !wasm) {
  throw new Error('Usage: node stellar-demo-local.mjs <Dockbench binary> <work directory> <channel wasm> [--prepare|--serve|--open|--infer|--close]')
}

const directory = resolve(workdir)
const turn = process.env.DOCKBENCH_STELLAR_CHAT_TURN
if (turn && (mode !== '--infer' || !/^[a-f0-9]{64}$/.test(turn))) throw new Error('Invalid chat turn')
const journalDirectory = turn ? join(directory, 'turns', turn) : directory
const env = {
  ...process.env,
  DOCKBENCH_STELLAR_PRIVATE_KEY: randomBytes(32).toString('hex'),
  DOCKBENCH_STELLAR_WORKDIR: directory,
  DOCKBENCH_STELLAR_LEDGER: join(journalDirectory, 'dockbench-ledger.json'),
  DOCKBENCH_CHANNEL_WASM: resolve(wasm),
  AI_API_BASE_URL: 'http://127.0.0.1:18181/v1',
  AI_API_KEY: 'local-provider',
  AI_MODEL: 'qwen2.5-0.5b-instruct',
}
if (env.DOCKBENCH_STELLAR_HOSTING_METER !== "1" && (env.DOCKBENCH_STELLAR_PRIVY_PAYER_FILE || env.DOCKBENCH_STELLAR_MULTI_OWNER_PILOT === "1")) {
  const { DOCKBENCH_STELLAR_AI_BASE_URL: base, DOCKBENCH_STELLAR_AI_KEY: key,
    DOCKBENCH_STELLAR_AI_MODEL: model } = env
  if (!base || !key || !model) throw new Error('Privy pilot requires a live inference provider')
  Object.assign(env, { AI_API_BASE_URL: base, AI_API_KEY: key, AI_MODEL: model })
}
const options = { env, stdio: 'inherit', windowsHide: true }
const go = spawn(resolve(api), ['stellar-demo'], options)
let demo
let timedOut = false
const timeout = ['--open', '--infer', '--close', '--claim', '--wallet'].includes(mode) ? setTimeout(() => {
  timedOut = true
  demo?.kill()
  go.kill()
}, ['--open', '--claim'].includes(mode) ? 120_000 : 58_000) : null
try {
  let ready = false
  for (let attempt = 0; attempt < 20 && go.exitCode === null; attempt++) {
    try {
      const response = await fetch(`http://${env.DOCKBENCH_STELLAR_JOURNAL_ADDR ?? '127.0.0.1:18182'}/stellar-demo`, { method: 'POST' })
      if (response.status === 401) {
        ready = true
        break
      }
    } catch {
      await delay(200)
    }
  }
  if (!ready) throw new Error('Dockbench journal did not start')
  const runner = fileURLToPath(new URL('./stellar-demo.mjs', import.meta.url))
  demo = spawn(process.execPath, mode ? [runner, mode] : [runner], options)
  process.exitCode = await new Promise((done, reject) => {
    demo.once('error', reject)
    demo.once('exit', (code) => done(code ?? 1))
  })
  if (timedOut) throw new Error('Testnet action exceeded its time limit; reconcile the saved transaction state')
} finally {
  if (timeout) clearTimeout(timeout)
  go.kill()
}
