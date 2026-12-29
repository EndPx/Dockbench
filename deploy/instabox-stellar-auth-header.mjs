import { spawnSync } from 'node:child_process'
import { constants } from 'node:fs'
import { copyFile, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'

const sourcePath = '/etc/dockbench-identity/dbx-edge/dbx_origin_file'
const current = await readFile(sourcePath, 'utf8')
const previousHeaders = "'idempotency-key','dockbench-payment','sec-fetch-site'"
const nextHeaders = "'idempotency-key','dockbench-payment','dockbench-privy-token','sec-fetch-site'"

if (current.includes(nextHeaders)) {
  console.log('Stellar authorization header is already forwarded.')
  process.exit(0)
}
if (current.split(previousHeaders).length !== 2) {
  throw new Error('The origin header allowlist does not match the expected release configuration.')
}

const meta = await stat(sourcePath)
const staged = sourcePath + '.stellar-header-' + process.pid + '.mjs'
const backup = sourcePath + '.before-stellar-header'
try {
  await writeFile(staged, current.replace(previousHeaders, nextHeaders), { mode: meta.mode & 0o777, flag: 'wx' })
  if (spawnSync(process.execPath, ['--check', staged], { stdio: 'ignore' }).status !== 0) {
    throw new Error('Origin syntax check failed.')
  }
  await copyFile(sourcePath, backup, constants.COPYFILE_EXCL)
  await rename(staged, sourcePath)
  console.log('Stellar authorization header was added to the origin allowlist.')
} finally {
  await rm(staged, { force: true })
}
