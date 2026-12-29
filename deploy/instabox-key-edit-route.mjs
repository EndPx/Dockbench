import { readFile, writeFile } from 'node:fs/promises'

const [, , input, output] = process.argv
if (!input || !output || input === output) {
  throw new Error('Pass the current InstaBox router and a separate candidate output path.')
}

const source = await readFile(input, 'utf8')
const previous = String.raw`/^\/api\/ai\/keys\/[a-f0-9]{48}\/revoke$/`
const candidate = String.raw`/^\/api\/ai\/keys\/[a-f0-9]{48}\/(?:revoke|edit)$/`
if (source.split(previous).length !== 3) {
  throw new Error('Expected one API key method check and one AI upstream check.')
}

await writeFile(output, source.replaceAll(previous, candidate), { flag: 'wx', mode: 0o600 })
